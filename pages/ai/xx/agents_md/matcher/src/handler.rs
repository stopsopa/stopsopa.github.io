/*
 * One request ("data" of the line received on the socket) -> json of the answer. Full spec: MATCHER.md "Requests".
 *
 *   {"cmd":"tags"}                                   -> {"tags":[...],"errors":[...]}
 *   {"cmd":"match","file":"/abs/AGENTS.md"}          -> {"md_file":"...","list":[...],"tags":[...],"errors":[...]}
 *   {"cmd":"compare","old":"a\nb","new":"a\nc"}      -> {"similarity":50,"new_in_old":50,"old_in_new":50,"tags":[...],"errors":[...]}
 *   {"cmd":"projects"}                               -> {"threshold":77,"projects":[...],"tags":[...],"errors":[...]} (projects.rs)
 *   {"cmd":"project","name":"github.com:a__b.git"}   -> {"threshold":77,"project":{...},"tags":[...],"errors":[...]}
 *   {"cmd":"snippets"}                               -> {"snippets":[{"snippet","in_sync","md_files"}],"tags":[...],"errors":[...]}
 *   {"cmd":"projects_search","query":{"name":"app"}} -> {"list":[...],"tags":[...],"errors":[...]} (projects_search.rs)
 *   {"cmd":"search","query":{"tags":["css"]}}        -> {"list":[...],"tags":[...],"errors":[...]}
 *   {"cmd":"dirs","query":"no"}                     -> {"list":["fild/no/directory/",...],"tags":[...],"errors":[...]}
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

use crate::config;
use crate::crud::{self, fail, Failure};
use crate::dirs;
use crate::json::{self, Json, Kind};
use crate::matching;
use crate::projects_search;
use crate::search;
use crate::snippet::Snippet;
use crate::state::State;

const COMMANDS: &str = "match, compare, projects, project, projects_search, snippets, search, dirs, tags, get, create, update, delete, sync, stop";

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
 * {"cmd":"match","file":"/abs/AGENTS.md","min_similarity":50,"min_section_coverage":50,"snippets":["css.md"]}
 * Only "file" is required. Without "snippets": all valid snippets, sorted by path.
 * With "snippets": only these, in the given order (invalid ones are skipped - they are in "errors").
 * Without "min_section_coverage": the one from config.json (config.rs), read again on every request.
 * All problems of the request are collected and returned together.
 */
fn match_md(state: &State, data: &Json) -> Result<String, Failure> {
    // config.json broken after the start of the process: 500 with the reason
    let config = config::load().map_err(|message| fail(500, &message))?;

    let mut problems: Vec<String> = Vec::new();

    let min_similarity = percent(data, "min_similarity", 50, &mut problems);
    let min_section_coverage = percent(data, "min_section_coverage", config.min_section_coverage, &mut problems);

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
        matching::run(&selected, &md_content, min_similarity, min_section_coverage)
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
 * {"cmd":"projects"} - every project of AGENTS_MD_PROJECTS_DIR (kept in memory, projects.rs): is every md file in
 * sync with its "snippets" list. md files are read from the disk on every request (they are not watched).
 * 500 when AGENTS_MD_PROJECTS_DIR was not set on start or similarity_threshold_percentage is not in config.json.
 */
fn projects_status(state: &State) -> Result<String, Failure> {
    let threshold = projects_threshold(state)?;

    Ok(format!(
        "\"threshold\":{},\"projects\":[{}]",
        threshold,
        state.projects.status(&state.snippets(), threshold, None)
    ))
}

// both cmd "projects" and "project" need AGENTS_MD_PROJECTS_DIR and similarity_threshold_percentage of config.json
fn projects_threshold(state: &State) -> Result<usize, Failure> {
    if state.projects.dir.is_none() {
        return Err(fail(500, "env var AGENTS_MD_PROJECTS_DIR was not set when the matcher process started"));
    }

    let config = config::load().map_err(|message| fail(500, &message))?;

    config
        .similarity_threshold_percentage
        .ok_or_else(|| fail(500, "'similarity_threshold_percentage' is missing in config.json (integer 0-100 is required by cmd projects)"))
}

/**
 * {"cmd":"project","name":"github.com:a__b.git"} - the same as "projects", only one project: {"project":{...}}.
 * Its json file is read again first (not waiting for the watcher): right after a save the answer is current.
 * 400 no name, 404 no such project.
 */
fn project_status(state: &mut State, data: &Json) -> Result<String, Failure> {
    let threshold = projects_threshold(state)?;

    let name = match data.get("name").and_then(|v| v.as_str()).map(|s| s.trim()) {
        Some(name) if !name.is_empty() && !name.contains('/') => name.to_string(),
        _ => return Err(fail(400, "'name' is required (name of the project, json file without .json)")),
    };

    state.projects.refresh(&name);

    if !state.projects.has(&name) {
        return Err(fail(404, &format!("project not found: {}", name)));
    }

    Ok(format!(
        "\"threshold\":{},\"project\":{}",
        threshold,
        state.projects.status(&state.snippets(), threshold, Some(&name))
    ))
}

/**
 * {"cmd":"snippets"} - every valid snippet of the library: is it exactly the same (similarity 100) in every md
 * file of every project which lists it in "snippets" (projects.rs snippets_status(), MATCHER.md "Snippets in sync").
 * 500 when AGENTS_MD_PROJECTS_DIR was not set on start.
 */
fn snippets_status(state: &State) -> Result<String, Failure> {
    if state.projects.dir.is_none() {
        return Err(fail(500, "env var AGENTS_MD_PROJECTS_DIR was not set when the matcher process started"));
    }

    Ok(format!("\"snippets\":[{}]", state.projects.snippets_status(&state.snippets())))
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
        Some(query) => Ok(format!("\"list\":[{}]", search::run(&state.snippets(), &query))),
        None => Err(fail(400, &problems.join("; "))),
    }
}

/**
 * {"cmd":"projects_search","query":{"name":"play app","snippets":"grug","priority":["snippets"]}} - ranks projects
 * kept in memory (projects.rs) against a fuzzy query, nothing is read from the disk (projects_search.rs,
 * MATCHER.md "Search of projects"). No "query" is the same as {}: all projects.
 * 400 wrong query, 500 when AGENTS_MD_PROJECTS_DIR was not set on start.
 */
fn search_projects(state: &State, data: &Json) -> Result<String, Failure> {
    if state.projects.dir.is_none() {
        return Err(fail(500, "env var AGENTS_MD_PROJECTS_DIR was not set when the matcher process started"));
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
        Some("projects") => projects_status(state),
        Some("project") => project_status(state, data),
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
