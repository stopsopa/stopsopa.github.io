/*
 * One request ("data" of the line received on the socket) -> json of the answer. Full spec: MATCHER.md "Requests".
 *
 *   {"cmd":"tags"}                                   -> {"tags":[...],"errors":[...]}
 *   {"cmd":"match","file":"/abs/AGENTS.md"}          -> {"md_file":"...","list":[...],"tags":[...],"errors":[...]}
 *   {"cmd":"compare","old":"a\nb","new":"a\nc"}      -> {"similarity":50,"new_in_old":50,"old_in_new":50,"tags":[...],"errors":[...]}
 *   {"cmd":"update_from_snippet","snippet":"css/a.md","project":"github.com:a__b.git","md_file":"AGENTS.md",
 *    "old":"/abs/old.md","new":"/abs/new.md","dryrun":true}   -> {"dryrun":true,"threshold":77,"result":"replaced",...} (propagate.rs)
 *   {"cmd":"projects"}                               -> {"threshold":77,"projects":[...],"tags":[...],"errors":[...]} (projects.rs)
 *   {"cmd":"project","name":"github.com:a__b.git"}   -> {"threshold":77,"project":{...},"tags":[...],"errors":[...]}
 *   {"cmd":"project_delete","name":"github.com:a__b.git","dryrun":true} -> {"name":..,"dryrun":true,"deleted":false,"remaining":[...],...}
 *   {"cmd":"project_restore","name":"github.com:a__b.git"}              -> {"name":..,"restored":true,"tags":[...],"errors":[...]}
 *   {"cmd":"snippets"}                               -> {"snippets":[{"snippet","in_sync","md_files"}],"tags":[...],"errors":[...]}
 *   {"cmd":"projects_search","query":{"name":"app"}} -> {"list":[...],"tags":[...],"errors":[...]} (projects_search.rs)
 *   {"cmd":"search","query":{"tags":["css"]}}        -> {"list":[...],"tags":[...],"errors":[...]}
 *   {"cmd":"dirs","query":"no"}                     -> {"list":["fild/no/directory/",...],"tags":[...],"errors":[...]}
 *   {"cmd":"add_snippet","snippet":"css/a.md","targets":[{"project","md_file"}]} -> {"md_files":[...],...} (add_snippet.rs)
 *   {"cmd":"remove_snippet","snippet":"css/a.md","targets":[{"project","md_file"}]} -> {"md_files":[...],...} (remove_snippet.rs)
 *   {"cmd":"get" | "create" | "update" | "delete"}   -> see crud.rs
 *   {"cmd":"sync"}                                   -> the whole directory is read again (+ json files of projects)
 *   {"cmd":"stop"}                                   -> the process stops after this response
 *
 * EVERY answer ends with:
 *   "tags"   - distinct, sorted tags of all valid snippets, as they are AFTER the request was executed
 *   "errors" - messages of all invalid snippets of the directory (they are skipped by match / search / tags)
 *
 * Request which can't be executed (wrong parameter, file not found ...) is an answer too, not an error of the
 * protocol: {"error":"message","status":404,"tags":[...],"errors":[...]} (status = http status for express).
 */

use std::fs;

use crate::add_snippet;
use crate::config;
use crate::crud::{self, fail, Failure};
use crate::dirs;
use crate::json::{self, Json, Kind};
use crate::matching;
use crate::projects_search;
use crate::propagate;
use crate::remove_snippet;
use crate::search;
use crate::snippet::Snippet;
use crate::state::State;

const COMMANDS: &str = "match, compare, update_from_snippet, add_snippet, remove_snippet, projects, project, project_delete, project_restore, projects_search, snippets, search, dirs, tags, get, create, update, delete, sync, stop";

// optional integer 0-100 of cmd "match", `default` when not given
fn percent(data: &Json, key: &str, default: usize, problems: &mut Vec<String>) -> usize {
    match data.get(key) {
        None | Some(Json::Null) => default,
        // 50 and 50.0 are both fine
        Some(Json::Number(n)) if n.as_f64().is_some_and(|n| n.fract() == 0.0 && (0.0..=100.0).contains(&n)) => {
            n.as_f64().unwrap_or(0.0) as usize
        }
        Some(_) => {
            problems.push(format!("'{}' needs an integer 0-100", key));

            default
        }
    }
}

// md file of cmd "match" -> its content, or a message for the list of problems
fn read_md(file: &str) -> Result<String, String> {
    match fs::metadata(file) {
        Err(_) => return Err(format!("md file doesn't exist: {}", file)),
        Ok(metadata) if !metadata.is_file() => return Err(format!("md file is not a file: {}", file)),
        Ok(_) => {}
    }

    match fs::read_to_string(file) {
        Ok(content) if content.trim().is_empty() => Err(format!("md file is empty: {}", file)),
        Ok(content) => Ok(content),
        Err(e) => Err(format!("md file can't be read: {} ({})", file, e)),
    }
}

/**
 * {"cmd":"match","file":"/abs/AGENTS.md","min_similarity":50,"snippets":["css.md"]}
 * Only "file" is required. Without "snippets": all valid snippets, sorted by path.
 * With "snippets": only these, in the given order (invalid ones are skipped - they are in "errors").
 * All problems of the request are collected and returned together.
 */
fn match_md(state: &State, data: &Json) -> Result<String, Failure> {
    let mut problems: Vec<String> = Vec::new();

    let min_similarity = percent(data, "min_similarity", 50, &mut problems);

    let file = data.get("file").and_then(|v| v.as_str()).unwrap_or("");

    let mut md_content = String::new();

    if file.trim().is_empty() {
        problems.push("'file' is required (path to the md file)".to_string());
    } else {
        match read_md(file) {
            Ok(content) => md_content = content,
            Err(message) => problems.push(message),
        }
    }

    let mut selected: Vec<&Snippet> = Vec::new();

    match data.get("snippets") {
        None | Some(Json::Null) => selected = state.snippets(),
        Some(Json::Array(items)) => {
            for item in items {
                match item.as_str().map(|s| s.trim()) {
                    Some(rel) => match state.get(rel) {
                        Some(Ok(snippet)) => selected.push(snippet),
                        Some(Err(_)) => {}
                        None => problems.push(format!("snippet doesn't exist: {}", rel)),
                    },
                    None => problems.push(format!(
                        "'snippets' has to be an array of strings, it has {} inside",
                        item.kind()
                    )),
                }
            }
        }
        Some(other) => problems.push(format!("'snippets' has to be an array of strings, got {}", other.kind())),
    }

    if !problems.is_empty() {
        return Err(fail(400, &problems.join("; ")));
    }

    Ok(format!(
        "\"md_file\":{},\"list\":[{}]",
        json::string(file),
        matching::run(&selected, &md_content, min_similarity, &mut state.line_costs())
    ))
}

/**
 * {"cmd":"compare","old":"text before","new":"text after"} - how much a text changed, by the algorithm of cmd
 * "match" (matching::compare()). Both are required strings (can be empty). Nothing is read from the disk and
 * the library of snippets is not involved.
 */
fn compare_texts(data: &Json) -> Result<String, Failure> {
    let mut problems: Vec<String> = Vec::new();

    let mut text = |key: &str| -> String {
        match data.get(key) {
            Some(Json::String(value)) => value.clone(),
            Some(other) => {
                problems.push(format!("'{}' has to be a string, got {}", key, other.kind()));

                String::new()
            }
            None => {
                problems.push(format!("'{}' is required (string)", key));

                String::new()
            }
        }
    };

    let old = text("old");
    let new = text("new");

    if !problems.is_empty() {
        return Err(fail(400, &problems.join("; ")));
    }

    let (similarity, new_in_old, old_in_new) = matching::compare(&old, &new);

    Ok(format!(
        "\"similarity\":{},\"new_in_old\":{},\"old_in_new\":{}",
        similarity, new_in_old, old_in_new
    ))
}

/**
 * {"cmd":"update_from_snippet","snippet":"css/nesting.md","project":"github.com:a__b.git","md_file":"AGENTS.md",
 *  "old":"/abs/reports/2026-12-13_10-15-02_css__nesting/old.md","new":"/abs/.../new.md","dryrun":true}
 *
 * One md file of one project: the body of a snippet from the file "old" is replaced there with the body from the
 * file "new" (propagate::update_md_file(), ../../CHANGE_SNIPPET_CONTENT.md). Called by update.sh of a report
 * through cli/matcher.sh, which makes "old" / "new" absolute.
 *
 *   snippet, project, md_file - as the json file of the project names them, all required
 *   old, new                  - absolute paths of files with the bodies (no metadata section), required
 *   dryrun                    - optional boolean: true = only checks, nothing is written
 *   remove                    - optional boolean: true = the snippet was deleted (report of cmd "delete" with
 *                               "propagate"): the body from "old" is removed from the md file, "new" is not
 *                               given. Results: "replaced" = removed, "already" = it is not there
 *
 * Wrong parameters, files which can't be read: 400, all problems together. Everything else is an answer:
 *   "dryrun":false,"threshold":77,"project":..,"md_file_abs":..,"result":"replaced" | "already" | "not_found" |
 *   "not_in_sync" | "error","similarity":..,"start":..,"end":..,"diff":..,"missing":[..],...,"error":..
 * The json file of the project is read again first (not waiting for the watcher).
 * Diff of a real replace is kept in "diffs" next to the file "old" (directory of the report).
 */
fn update_from_snippet(state: &mut State, data: &Json) -> Result<String, Failure> {
    let mut problems: Vec<String> = Vec::new();

    let mut text = |key: &str, what: &str| -> String {
        match data.get(key) {
            Some(Json::String(value)) if !value.trim().is_empty() => value.trim().to_string(),
            Some(Json::String(_)) | None | Some(Json::Null) => {
                problems.push(format!("'{}' is required ({})", key, what));

                String::new()
            }
            Some(other) => {
                problems.push(format!("'{}' has to be a string, got {}", key, other.kind()));

                String::new()
            }
        }
    };

    let snippet = text("snippet", "path of the snippet in the library");
    let project = text("project", "name of the project");
    let md_file = text("md_file", "md file of the project, as in its md_files");
    let old_file = text("old", "file with the body to look for");

    // optional boolean of the request
    let flag = |key: &str| -> Result<bool, String> {
        match data.get(key) {
            None | Some(Json::Null) => Ok(false),
            Some(Json::Bool(value)) => Ok(*value),
            Some(other) => Err(format!("'{}' has to be a boolean, got {}", key, other.kind())),
        }
    };

    let remove = flag("remove");

    // remove mode: there is no new body
    let new_file = match remove {
        Ok(true) => String::new(),
        _ => text("new", "file with the body to put instead"),
    };

    let dryrun = flag("dryrun");

    let mut flags = [remove, dryrun].into_iter().map(|value| match value {
        Ok(value) => value,
        Err(message) => {
            problems.push(message);

            false
        }
    });

    let remove = flags.next().unwrap_or(false);
    let dryrun = flags.next().unwrap_or(false);

    drop(flags);

    // file with a body -> its lines, without empty ones around
    let mut body = |key: &str, file: &str| -> Vec<String> {
        if file.is_empty() {
            return Vec::new();
        }

        if !std::path::Path::new(file).is_absolute() {
            problems.push(format!("'{}' has to be an absolute path, got >{}<", key, file));

            return Vec::new();
        }

        match fs::read_to_string(file) {
            Ok(content) => {
                let lines = matching::body_lines(&content);

                if lines.is_empty() {
                    problems.push(format!("'{}' - file is empty: {}", key, file));
                }

                lines
            }
            Err(e) => {
                problems.push(format!("'{}' - file can't be read: {} ({})", key, file, e));

                Vec::new()
            }
        }
    };

    let old = body("old", &old_file);
    let new = if remove { Vec::new() } else { body("new", &new_file) };

    if !problems.is_empty() {
        return Err(fail(400, &problems.join("; ")));
    }

    let threshold = propagate::threshold()?;

    state.projects.refresh(&project);

    // "diffs" of the report: next to old.md
    let diffs_dir = std::path::Path::new(&old_file).parent().map(|dir| dir.join("diffs"));

    let outcome = propagate::update_md_file(
        &state.projects,
        &state.snippets(),
        &propagate::Request {
            project: &project,
            md_file: &md_file,
            snippet: &snippet,
            old: &old,
            new: &new,
            threshold,
            remove,
            dryrun,
            diffs_dir: diffs_dir.as_deref(),
        },
    );

    Ok(format!(
        "\"dryrun\":{},\"remove\":{},\"threshold\":{},{}",
        dryrun,
        remove,
        threshold,
        outcome.fields()
    ))
}

/**
 * {"cmd":"projects"} - every project of AGENTS_MD_STORAGE/projects (kept in memory, projects.rs): is every md file in
 * sync with its "snippets" list. md files are read from the disk on every request (they are not watched).
 * 500 when AGENTS_MD_STORAGE/projects was not set on start or similarity_threshold_percentage is not in config.json.
 *
 * {"cmd":"projects","exclude_missing":true} - the same without projects whose directory doesn't exist (repository
 * not cloned on this machine, "cloned":false in the full answer). Only the answer is filtered: all projects stay
 * in memory.
 */
fn projects_status(state: &State, data: &Json) -> Result<String, Failure> {
    let threshold = projects_threshold(state)?;

    // {"cmd":"projects","exclude_missing":true}: without projects whose directory doesn't exist (not cloned here)
    let exclude_missing = match data.get("exclude_missing") {
        None | Some(Json::Null) => false,
        Some(Json::Bool(value)) => *value,
        Some(other) => return Err(fail(400, &format!("'exclude_missing' has to be a boolean, got {}", other.kind()))),
    };

    Ok(format!(
        "\"threshold\":{},\"projects\":[{}]",
        threshold,
        state
            .projects
            .status(&state.snippets(), threshold, None, exclude_missing, &mut state.line_costs())
    ))
}

// both cmd "projects" and "project" need AGENTS_MD_STORAGE/projects and similarity_threshold_percentage of config.json
fn projects_threshold(state: &State) -> Result<usize, Failure> {
    if state.projects.dir.is_none() {
        return Err(fail(500, "env var AGENTS_MD_STORAGE was not set when the matcher process started"));
    }

    let config = config::load().map_err(|message| fail(500, &message))?;

    config
        .similarity_threshold_percentage
        .ok_or_else(|| fail(500, "'similarity_threshold_percentage' is missing in config.json (integer 0-100 is required by cmd projects)"))
}

// "name" of cmd "project", "project_delete", "project_restore". No "/": it can't leave AGENTS_MD_STORAGE/projects
fn project_name(data: &Json) -> Result<String, Failure> {
    match data.get("name").and_then(|v| v.as_str()).map(|s| s.trim()) {
        Some(name) if !name.is_empty() && !name.contains('/') => Ok(name.to_string()),
        _ => Err(fail(400, "'name' is required (name of the project, json file without .json)")),
    }
}

/**
 * {"cmd":"project_delete","name":"github.com:a__b.git","dryrun":true} - "delete" of a project: its json file gets
 * "deleted": true and the project disappears from memory (projects.rs "DELETED PROJECTS"). The file itself with the
 * lists of snippets stays, md files are not touched.
 *
 *   dryrun - optional boolean: true = nothing is written, only "remaining" is answered
 *
 *   "name":..,"dryrun":true,"deleted":false,"remaining":[{"md_file":"AGENTS.md","snippets":["css/a.md"]}]
 *
 * "remaining": md files which still have text of any snippet of the library. Not empty: the real run is refused
 * with 409 - the text has to be removed first (the UI does it one by one, ../../ui/UI.md "Delete mode").
 * Already deleted: answered as deleted, nothing is written (the same request can be delivered twice).
 * 400 no name, 404 no such json file, 422 invalid json file.
 */
fn project_delete(state: &mut State, data: &Json) -> Result<String, Failure> {
    let threshold = projects_threshold(state)?;

    let name = project_name(data)?;

    let dryrun = match data.get("dryrun") {
        None | Some(Json::Null) => false,
        Some(Json::Bool(value)) => *value,
        Some(other) => return Err(fail(400, &format!("'dryrun' has to be a boolean, got {}", other.kind()))),
    };

    let mut project = state.projects.read(&name)?;

    let mut remaining: Vec<(String, Vec<String>)> = Vec::new();

    if !project.deleted {
        remaining = state
            .projects
            .remaining(&project, &state.snippets(), threshold, &mut state.line_costs())
            .map_err(|message| fail(500, &message))?;

        if !dryrun {
            if !remaining.is_empty() {
                let list: Vec<String> =
                    remaining.iter().map(|(md_file, found)| format!("{}: {}", md_file, found.join(", "))).collect();

                return Err(fail(
                    409,
                    &format!("project can't be deleted, text of snippets is still in its md files - {}", list.join("; ")),
                ));
            }

            project.deleted = true;

            state.projects.write(&name, &project)?;

            crate::log(&format!("project >{}< marked as deleted", name));
        }
    }

    let items: Vec<String> = remaining
        .iter()
        .map(|(md_file, found)| {
            format!("{{\"md_file\":{},\"snippets\":{}}}", json::string(md_file), json::string_list(found))
        })
        .collect();

    Ok(format!(
        "\"name\":{},\"dryrun\":{},\"deleted\":{},\"remaining\":[{}]",
        json::string(&name),
        dryrun,
        project.deleted,
        items.join(",")
    ))
}

/**
 * {"cmd":"project_restore","name":"github.com:a__b.git","project_dir":"dir/of/repo"} - a deleted project is back:
 * "deleted" is taken off its json file and it is in memory again, with the lists of snippets it had.
 *
 *   project_dir - optional string: where the repository is now (it could be cloned somewhere else since then),
 *                 replaces the one of the json file. Not given: kept
 *
 * "restored": false - the project is not deleted, nothing is changed.
 * 400 wrong parameters, 404 no such json file, 422 invalid json file.
 */
fn project_restore(state: &mut State, data: &Json) -> Result<String, Failure> {
    let name = project_name(data)?;

    let project_dir = match data.get("project_dir") {
        None | Some(Json::Null) => None,
        Some(Json::String(value)) if !value.trim().is_empty() => Some(value.trim().to_string()),
        Some(_) => return Err(fail(400, "'project_dir' has to be a not empty string when given")),
    };

    let mut project = state.projects.read(&name)?;

    let restored = project.deleted;

    if restored {
        project.deleted = false;

        if let Some(project_dir) = project_dir {
            project.project_dir = project_dir;
        }

        state.projects.write(&name, &project)?;

        crate::log(&format!("project >{}< restored", name));
    }

    Ok(format!("\"name\":{},\"restored\":{}", json::string(&name), restored))
}

/**
 * {"cmd":"project","name":"github.com:a__b.git"} - the same as "projects", only one project: {"project":{...}}.
 * Its json file is read again first (not waiting for the watcher): right after a save the answer is current.
 * 400 no name, 404 no such project.
 */
fn project_status(state: &mut State, data: &Json) -> Result<String, Failure> {
    let threshold = projects_threshold(state)?;

    let name = project_name(data)?;

    state.projects.refresh(&name);

    if !state.projects.has(&name) {
        return Err(fail(404, &format!("project not found: {}", name)));
    }

    Ok(format!(
        "\"threshold\":{},\"project\":{}",
        threshold,
        state
            .projects
            .status(&state.snippets(), threshold, Some(&name), false, &mut state.line_costs())
    ))
}

/**
 * {"cmd":"snippets"} - every valid snippet of the library: is it exactly the same (similarity 100) in every md
 * file of every project which lists it in "snippets" (projects.rs snippets_status(), MATCHER.md "Snippets in sync").
 * 500 when AGENTS_MD_STORAGE/projects was not set on start.
 */
fn snippets_status(state: &State) -> Result<String, Failure> {
    if state.projects.dir.is_none() {
        return Err(fail(500, "env var AGENTS_MD_STORAGE was not set when the matcher process started"));
    }

    Ok(format!(
        "\"snippets\":[{}]",
        state.projects.snippets_status(&state.snippets(), &mut state.line_costs())
    ))
}

// {"cmd":"search","query":{...}} - no "query" is the same as {}: all snippets
fn search_snippets(state: &State, data: &Json) -> Result<String, Failure> {
    let empty = Json::Object(Default::default());

    let query = match data.get("query") {
        None | Some(Json::Null) => &empty,
        Some(query) => query,
    };

    let mut problems: Vec<String> = Vec::new();

    match search::parse_query(query, &mut problems) {
        Some(query) => Ok(format!("\"list\":[{}]", search::run(&state.snippets(), &query, &state.projects.snippet_usage()))),
        None => Err(fail(400, &problems.join("; "))),
    }
}

/**
 * {"cmd":"projects_search","query":{"name":"play app","snippets":"grug","priority":["snippets"]}} - ranks projects
 * kept in memory (projects.rs) against a fuzzy query, nothing is read from the disk (projects_search.rs,
 * MATCHER.md "Search of projects"). No "query" is the same as {}: all projects.
 * 400 wrong query, 500 when AGENTS_MD_STORAGE/projects was not set on start.
 */
fn search_projects(state: &State, data: &Json) -> Result<String, Failure> {
    if state.projects.dir.is_none() {
        return Err(fail(500, "env var AGENTS_MD_STORAGE was not set when the matcher process started"));
    }

    let empty = Json::Object(Default::default());

    let query = match data.get("query") {
        None | Some(Json::Null) => &empty,
        Some(query) => query,
    };

    let mut problems: Vec<String> = Vec::new();

    match projects_search::parse_query(query, &mut problems) {
        Some(query) => Ok(format!("\"list\":[{}]", projects_search::run(state.projects.all(), &query))),
        None => Err(fail(400, &problems.join("; "))),
    }
}

// {"cmd":"dirs","query":"no"} - no "query" is the same as "": all directories
fn search_dirs(state: &State, data: &Json) -> Result<String, Failure> {
    let query = match data.get("query") {
        None | Some(Json::Null) => "",
        Some(Json::String(query)) => query.as_str(),
        Some(other) => return Err(fail(400, &format!("'query' has to be a string, got {}", other.kind()))),
    };

    Ok(format!("\"list\":[{}]", dirs::run(&state.snippets(), query)))
}

// Ok = fields of the answer ("key":value,"key":value - can be empty), Err = why it can't be executed
fn dispatch(state: &mut State, data: &Json) -> Result<String, Failure> {
    if !matches!(data, Json::Object(_)) {
        return Err(fail(
            400,
            &format!("request has to be a json object with 'cmd', got {}", data.kind()),
        ));
    }

    match data.get("cmd").and_then(|v| v.as_str()) {
        Some("match") => match_md(state, data),
        Some("compare") => compare_texts(data),
        Some("update_from_snippet") => update_from_snippet(state, data),
        Some("add_snippet") => add_snippet::run(state, data),
        Some("remove_snippet") => remove_snippet::run(state, data),
        Some("projects") => projects_status(state, data),
        Some("project") => project_status(state, data),
        Some("project_delete") => project_delete(state, data),
        Some("project_restore") => project_restore(state, data),
        Some("projects_search") => search_projects(state, data),
        Some("snippets") => snippets_status(state),
        Some("search") => search_snippets(state, data),
        Some("dirs") => search_dirs(state, data),
        Some("tags") => Ok(String::new()),
        Some("get") => crud::get(state, data),
        Some("create") => crud::create(state, data),
        Some("update") => crud::update(state, data),
        Some("delete") => crud::delete(state, data),
        Some("sync") => {
            // directories left empty by something else than matcher go first (crud.rs sweep_empty_dirs())
            let removed = crud::sweep_empty_dirs(&state.dir);

            if removed > 0 {
                crate::log(&format!("sync: {} empty directories removed from the snippets dir", removed));
            }

            state.sync_all();
            state.projects.sync_all();

            Ok(String::new())
        }
        Some("stop") => {
            state.stop_requested = true;

            Ok(String::new())
        }
        Some(other) => Err(fail(400, &format!("unknown cmd '{}' (allowed: {})", other, COMMANDS))),
        None => Err(fail(400, &format!("'cmd' is required (allowed: {})", COMMANDS))),
    }
}

// "tags":[...],"errors":[...] of the current state
fn tail(state: &State) -> String {
    format!(
        "\"tags\":{},\"errors\":{}",
        json::string_list(&state.tags()),
        json::string_list(&state.errors())
    )
}

// request -> json object of the answer ("data" of the response line)
pub fn handle(state: &mut State, data: &Json) -> String {
    let result = dispatch(state, data);

    // after dispatch: create / update / delete / sync already changed the state
    let tail = tail(state);

    match result {
        Ok(fields) if fields.is_empty() => format!("{{{}}}", tail),
        Ok(fields) => format!("{{{},{}}}", fields, tail),
        Err(failure) => format!(
            "{{\"error\":{},\"status\":{},{}}}",
            json::string(&failure.message),
            failure.status,
            tail
        ),
    }
}

// event sent to subscribers when the state changed (by a request or by the watcher)
pub fn changed_event(state: &State) -> String {
    format!("{{\"event\":\"changed\",{}}}", tail(state))
}
