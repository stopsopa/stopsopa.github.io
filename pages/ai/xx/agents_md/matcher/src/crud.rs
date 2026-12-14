/*
 * cmd "get", "create", "update", "delete": the only place which writes to AGENTS_MD_MATCHER_DIR/snippets.
 * Full spec: MATCHER.md "Requests".
 * cmd "update" can also update md files of projects which list the snippet ("propagate", see update() below
 * and propagate.rs).
 *
 * Every function: validate -> change the file(s) on the disk -> bring the state in sync with
 * state.refresh_file() (the same method the watcher uses) -> return json of the answer.
 * So the response (and its "tags" / "errors", added by handler.rs) already shows the new state.
 *
 * "file" is a path relative to the snippets dir, like "directory/another/file.md".
 * No empty directories are left in the snippets dir: delete and move remove the directories they emptied, up to
 * (never including) the snippets dir - remove_empty_dirs(). A create / move which failed removes the directories
 * it has made. Directories emptied by somebody else: sweep_empty_dirs() on start and on cmd "sync", and the
 * watcher (watcher.rs) for a file removed outside of matcher.
 *
 * Nothing outside of that directory can be read / written / deleted. Protection against going up in directories:
 *   1. whitelist of characters (no "\", "%", NUL, spaces, ...), has to end with .md
 *   2. no absolute path, no empty / "." / ".." segment
 *   3. real path (symlinks resolved) has to stay inside of the snippets dir
 *      (for not existing file: real path of the closest existing parent directory)
 *
 * Errors are returned as Failure { status, message } - status is the http status the express endpoint responds with.
 */

use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};

use crate::clock;
use crate::journal;
use crate::json::{self, Json};
use crate::log;
use crate::matching;
use crate::propagate;
use crate::snippet;
use crate::state::State;

// error of a request, see handler.rs for how it is sent
pub struct Failure {
    pub status: u16,
    pub message: String,
}

pub fn fail(status: u16, message: &str) -> Failure {
    Failure {
        status,
        message: message.to_string(),
    }
}

/**
 * Validates the form of "file" (steps 1-2 from the top comment), nothing is checked on the disk.
 * `name` is the name of the parameter for messages ("file" or "new_file").
 */
fn validate_file(input: Option<&Json>, name: &str) -> Result<String, Failure> {
    let file = match input.and_then(|v| v.as_str()) {
        Some(file) if !file.is_empty() => file,
        _ => return Err(fail(400, &format!("'{}' is required", name))),
    };

    if !file.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '-' | '.' | '/')) {
        return Err(fail(400, &format!("'{}' contains not allowed characters", name)));
    }

    if !file.ends_with(".md") {
        return Err(fail(400, &format!("'{}' has to end with .md", name)));
    }

    if file.starts_with('/') {
        return Err(fail(400, &format!("'{}' has to be relative to snippets directory", name)));
    }

    if file.split('/').any(|segment| segment.is_empty() || segment == "." || segment == "..") {
        return Err(fail(400, &format!("'{}' can't contain empty, '.' or '..' segments", name)));
    }

    Ok(file.to_string())
}

// path of an existing snippet: has to be a file, its real path has to stay inside of the snippets dir
fn resolve_existing(dir: &Path, rel: &str, name: &str) -> Result<PathBuf, Failure> {
    let path = dir.join(rel);

    let real = fs::canonicalize(&path).map_err(|_| fail(404, "snippet not found"))?;

    if real == dir || !real.starts_with(dir) {
        return Err(fail(400, &format!("'{}' points outside of snippets directory", name)));
    }

    if !real.is_file() {
        return Err(fail(404, "snippet not found"));
    }

    Ok(path)
}

/**
 * Path of a snippet which is going to be created. Nothing is created here. Checks:
 *   - nothing exists under that path yet (409)
 *   - the closest existing parent is a directory and its real path stays inside of the snippets dir
 *     (so missing directories can be safely created)
 */
fn resolve_new(dir: &Path, rel: &str, name: &str) -> Result<PathBuf, Failure> {
    let path = dir.join(rel);

    if fs::symlink_metadata(&path).is_ok() {
        return Err(fail(409, "snippet already exists"));
    }

    let outside = || fail(400, &format!("'{}' points outside of snippets directory", name));

    // ends on the snippets dir at the latest - it exists
    let mut parent = path.parent().ok_or_else(outside)?.to_path_buf();

    while fs::symlink_metadata(&parent).is_err() {
        parent = parent.parent().ok_or_else(outside)?.to_path_buf();
    }

    // Err: broken symlink
    let real = fs::canonicalize(&parent).map_err(|_| outside())?;

    if !real.starts_with(dir) {
        return Err(outside());
    }

    if !real.is_dir() {
        return Err(fail(
            400,
            &format!("'{}' - one of parent segments exists and is not a directory", name),
        ));
    }

    Ok(path)
}

struct Payload {
    description: String,
    // None when not sent (update keeps tags of the file), empty = no tags
    tags: Option<Vec<String>>,
    body: String,
}

/**
 * Validates { meta: { description, tags }, body } of create / update.
 * From meta only description (mandatory, one line) and tags (optional array of strings) are taken.
 */
fn validate_payload(data: &Json) -> Result<Payload, Failure> {
    let meta = data.get("meta");

    let description = match meta.and_then(|m| m.get("description")).and_then(|v| v.as_str()) {
        Some(description) if !description.trim().is_empty() => description.trim().to_string(),
        _ => return Err(fail(400, "'meta.description' is required")),
    };

    if description.contains('\n') || description.contains('\r') {
        return Err(fail(400, "'meta.description' can't contain new line"));
    }

    let tags = match meta.and_then(|m| m.get("tags")) {
        None | Some(Json::Null) => None,
        Some(Json::Array(items)) => {
            let mut raw: Vec<String> = Vec::new();

            for item in items {
                match item.as_str() {
                    Some(tag) => raw.push(tag.to_string()),
                    None => return Err(fail(400, "'meta.tags' has to be an array of strings")),
                }
            }

            // "," separates tags in the file, new line would break the metadata section
            if raw.iter().any(|tag| tag.contains(',') || tag.contains('\n') || tag.contains('\r')) {
                return Err(fail(400, "'meta.tags' - tag can't contain ',' or new line"));
            }

            Some(snippet::normalise_tags(&raw))
        }
        Some(_) => return Err(fail(400, "'meta.tags' has to be an array of strings")),
    };

    let body = match data.get("body").and_then(|v| v.as_str()) {
        Some(body) if !body.trim().is_empty() => body.to_string(),
        _ => return Err(fail(400, "'body' is required")),
    };

    Ok(Payload { description, tags, body })
}

// "created" of the request (tests need a fixed one) or the current local time
fn created(data: &Json) -> String {
    match data.get("created").and_then(|v| v.as_str()) {
        Some(value) if !value.trim().is_empty() && !value.contains('\n') && !value.contains('\r') => value.trim().to_string(),
        _ => clock::now(),
    }
}

// io error of a write -> 500 with the path
fn io_failure(what: &str, rel: &str, e: std::io::Error) -> Failure {
    fail(500, &format!("{}: {} ({})", what, rel, e))
}

/**
 * Removes directory `start` and its parents as long as they are empty, never the snippets dir itself.
 * Reverse of what create does (create_dir_all) - used after a snippet was deleted or moved somewhere else.
 */
pub fn remove_empty_dirs(dir: &Path, start: &Path) {
    let mut current = start.to_path_buf();

    // remove_dir fails on not empty directory - that stops the cleanup
    while current != dir && current.starts_with(dir) && fs::remove_dir(&current).is_ok() {
        current = match current.parent() {
            Some(parent) => parent.to_path_buf(),
            None => break,
        };
    }
}

/**
 * Removes EVERY empty directory under the snippets dir (any depth, a directory which only has empty directories
 * inside goes too), never the snippets dir itself. Returns how many were removed.
 *
 * remove_empty_dirs() above cleans only the path of the snippet a command has just deleted / moved. This one is
 * for what it can't see: directories left empty by something else than matcher (files removed by hand, by git,
 * before that cleaning existed). Called when the process starts and by cmd "sync".
 *
 *   let removed = crud::sweep_empty_dirs(&state.dir);
 *
 * Not touched: directories whose name starts with "." (.git ...) with everything inside, and anything which is
 * not really empty (a .DS_Store is a file). Symlinks are not followed.
 */
pub fn sweep_empty_dirs(dir: &Path) -> usize {
    // returns (number of removed directories, is `current` empty now)
    fn walk(current: &Path, depth: usize) -> (usize, bool) {
        let entries = match fs::read_dir(current) {
            Ok(entries) => entries,
            // can't be read: left alone, and its parent is not empty then
            Err(_) => return (0, false),
        };

        let mut removed = 0;

        let mut empty = true;

        for entry in entries.flatten() {
            let path = entry.path();

            let hidden = entry.file_name().to_string_lossy().starts_with('.');

            // symlink_metadata: a symlink to a directory is an entry of this directory, not a directory to enter
            let is_dir = fs::symlink_metadata(&path).map(|m| m.is_dir()).unwrap_or(false);

            // 32: the same protection against a tree which is too deep as in state.rs
            if !is_dir || hidden || depth >= 32 {
                empty = false;

                continue;
            }

            let (count, child_empty) = walk(&path, depth + 1);

            removed += count;

            if child_empty && fs::remove_dir(&path).is_ok() {
                removed += 1;
            } else {
                empty = false;
            }
        }

        (removed, empty)
    }

    walk(dir, 0).0
}

/**
 * The form all crud commands answer with, read from the state (so it is what match / search will see):
 *   "meta":{"description":..,"created":..,"tags":[..],"relative_path":".."},"body":".."
 */
fn snippet_json(state: &State, rel: &str) -> Result<String, Failure> {
    match state.get(rel) {
        Some(Ok(snippet)) => Ok(format!(
            "\"meta\":{{\"description\":{},\"created\":{},\"tags\":{},\"relative_path\":{}}},\"body\":{}",
            json::optional_string(&snippet.meta.description),
            json::optional_string(&snippet.meta.created),
            json::string_list(&snippet.meta.tags),
            json::string(rel),
            json::string(&snippet.body.join("\n")),
        )),
        // file is there but it is not a valid snippet (written by hand)
        Some(Err(message)) => Err(fail(422, message)),
        None => Err(fail(404, "snippet not found")),
    }
}

// {"cmd":"get","file":"a/b.md"}
pub fn get(state: &mut State, data: &Json) -> Result<String, Failure> {
    let rel = validate_file(data.get("file"), "file")?;

    resolve_existing(&state.dir, &rel, "file")?;

    // the answer has to be what is on the disk right now, also when the watcher didn't report the change yet
    state.refresh_file(&rel);

    snippet_json(state, &rel)
}

/**
 * {"cmd":"create","file":"a/b.md","meta":{"description":"...","tags":["css"]},"body":"..."}
 * Missing directories are created. "created" of the metadata is generated here.
 */
pub fn create(state: &mut State, data: &Json) -> Result<String, Failure> {
    let rel = validate_file(data.get("file"), "file")?;

    let path = resolve_new(&state.dir, &rel, "file")?;

    let payload = validate_payload(data)?;

    let mut entries: Vec<(String, String)> = vec![
        ("description".to_string(), payload.description),
        ("created".to_string(), created(data)),
    ];

    // one line "tags: a, b", no tags = no line
    let tags = payload.tags.unwrap_or_default();

    if !tags.is_empty() {
        entries.push(("tags".to_string(), tags.join(", ")));
    }

    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| io_failure("can't create directory of the snippet", &rel, e))?;
    }

    // create_new: fail when the file appeared in the meantime
    let created = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&path)
        .map_err(|e| {
            if e.kind() == std::io::ErrorKind::AlreadyExists {
                fail(409, "snippet already exists")
            } else {
                io_failure("can't create snippet", &rel, e)
            }
        })
        .and_then(|mut file| {
            file.write_all(snippet::encode(&entries, &payload.body).as_bytes())
                .map_err(|e| io_failure("can't write snippet", &rel, e))
        });

    // the snippet was not created: directories made for it a moment ago don't stay behind empty
    if let Err(failure) = created {
        if let Some(parent) = path.parent() {
            remove_empty_dirs(&state.dir, parent);
        }

        return Err(failure);
    }

    state.refresh_file(&rel);

    snippet_json(state, &rel)
}

/**
 * {"cmd":"update","file":"a/b.md","new_file":"c/d.md","meta":{"description":"...","tags":[]},"body":"..."}
 *
 *   - "created" and other metadata keys of the existing file are kept ("created" is generated when it had none)
 *   - meta.tags: not sent = tags of the file are kept, array = replaces them ([] removes the line)
 *   - "descripton" typo key is replaced by "description", "tag" by "tags"
 *   - new_file (optional, different than file) = move: can't exist yet (409 - nothing is changed then),
 *     the snippet is written there, then the old file is removed together with directories left empty.
 *     Then the path is replaced in "snippets" of every project which lists the snippet: in memory and in the json
 *     files of AGENTS_MD_MATCHER_DIR/projects (state.projects.rename_snippet(), projects.rs). The answer of a move has
 *     one more key: "projects":[{"name":"github.com:a__b.git","error":null}] - projects which listed it
 *
 * "propagate" (optional) - a changed body goes also to every md file of every project which lists the snippet
 * (propagate.rs, ../../CHANGE_SNIPPET_CONTENT.md):
 *
 *   not sent / null / false - as above: only the snippet is saved
 *   "dryrun"                - NOTHING is written (not the snippet, not md files, no report, no journal). Answer:
 *                             what would happen with every md file - "dryrun":true,"threshold":77,"report":null,"body_changed":..,
 *                             "rename":null | {"from","to","projects":[..]},"md_files":[..],"errors":[]
 *   true                    - snippet saved (and moved), md files updated, report written to
 *                             [AGENTS_MD_MATCHER_DIR]/reports/[time]_[snippet]/ (update.sh, old.md, new.md, diffs/).
 *                             Answer: the snippet as above + "dryrun":false,"threshold":77,"report":"/abs/.../update.sh" | null,
 *                             "md_files":[..],"errors":[..] (general problems: report / journal can't be written).
 *                             Delivered twice it is executed once (journal.rs).
 *
 * Body not changed, or no md file lists the snippet: "md_files":[], "report":null - nothing but the snippet is touched.
 */
pub fn update(state: &mut State, data: &Json) -> Result<String, Failure> {
    let rel = validate_file(data.get("file"), "file")?;

    match data.get("propagate") {
        None | Some(Json::Null) | Some(Json::Bool(false)) => {
            resolve_existing(&state.dir, &rel, "file")?;

            let payload = validate_payload(data)?;

            let saved = save(state, &rel, data, payload, false)?;

            saved_json(state, &saved)
        }
        Some(Json::String(mode)) if mode == "dryrun" => update_dryrun(state, &rel, data),
        Some(Json::Bool(true)) => update_propagate(state, &rel, data),
        Some(_) => Err(fail(400, "'propagate' has to be true or \"dryrun\"")),
    }
}

// result of save(): where the snippet is now + what happened with projects when it was moved
struct Saved {
    rel: String,
    // true: the snippet was moved (the answer gets "projects")
    moved: bool,
    // json objects {"name":..,"error":..} of projects which listed the old path
    projects: Vec<String>,
}

// "new_file" of cmd "update": None = no move (not sent / empty / the same path)
fn new_file(data: &Json, rel: &str) -> Result<Option<String>, Failure> {
    match data.get("new_file") {
        None | Some(Json::Null) => Ok(None),
        Some(Json::String(value)) if value.is_empty() || *value == rel => Ok(None),
        other => Ok(Some(validate_file(other, "new_file")?)),
    }
}

// the answer of cmd "update": the snippet, + "projects" after a move
fn saved_json(state: &State, saved: &Saved) -> Result<String, Failure> {
    let snippet = snippet_json(state, &saved.rel)?;

    if saved.moved {
        Ok(format!("{},\"projects\":[{}]", snippet, saved.projects.join(",")))
    } else {
        Ok(snippet)
    }
}

/**
 * Writes the snippet (cmd "update"): in place, or to "new_file" + removes the old file + renames it in projects.
 * The caller has already validated "file" and the payload.
 *
 * `resume`: the same save is executed again after a crash of the process (journal.rs). The only difference:
 * when the old file is gone and "new_file" is there, the move was already done - nothing is written.
 */
fn save(state: &mut State, rel: &str, data: &Json, payload: Payload, resume: bool) -> Result<Saved, Failure> {
    let new_rel = new_file(data, rel)?;

    let path = state.dir.join(rel);

    if resume {
        if let Some(new_rel) = &new_rel {
            if !path.exists() && state.dir.join(new_rel).is_file() {
                state.refresh_file(rel);
                state.refresh_file(new_rel);

                // projects which still list the old path (the crash was before or in the middle of the rename)
                let projects = renamed_json(state.projects.rename_snippet(rel, new_rel));

                return Ok(Saved {
                    rel: new_rel.clone(),
                    moved: true,
                    projects,
                });
            }
        }
    }

    state.refresh_file(rel);

    // file which is not a valid snippet has nothing to keep - it is just overwritten with a valid one
    let (mut entries, old_tags) = match state.get(rel) {
        Some(Ok(existing)) => (existing.meta.entries.clone(), existing.meta.tags.clone()),
        _ => (Vec::new(), Vec::new()),
    };

    entries.retain(|(key, _)| !matches!(key.as_str(), "descripton" | "tag" | "tags"));

    // existing key keeps its place in the file
    match entries.iter().position(|(key, _)| key == "description") {
        Some(index) => entries[index].1 = payload.description,
        None => entries.push(("description".to_string(), payload.description)),
    }

    if !entries.iter().any(|(key, _)| key == "created") {
        entries.push(("created".to_string(), created(data)));
    }

    let tags = payload.tags.unwrap_or(old_tags);

    if !tags.is_empty() {
        entries.push(("tags".to_string(), tags.join(", ")));
    }

    let content = snippet::encode(&entries, &payload.body);

    let new_rel = match new_rel {
        Some(new_rel) => new_rel,
        None => {
            fs::write(&path, content).map_err(|e| io_failure("can't write snippet", rel, e))?;

            state.refresh_file(rel);

            return Ok(Saved {
                rel: rel.to_string(),
                moved: false,
                projects: Vec::new(),
            });
        }
    };

    // validated before anything is written: collision of names (409) leaves the old snippet untouched
    let new_path = resolve_new(&state.dir, &new_rel, "new_file")?;

    if let Some(parent) = new_path.parent() {
        fs::create_dir_all(parent).map_err(|e| io_failure("can't create directory of the snippet", &new_rel, e))?;
    }

    // new place first, the old file is removed only when that worked
    let written = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&new_path)
        .map_err(|e| {
            if e.kind() == std::io::ErrorKind::AlreadyExists {
                fail(409, "snippet already exists")
            } else {
                io_failure("can't create snippet", &new_rel, e)
            }
        })
        .and_then(|mut file| {
            file.write_all(content.as_bytes())
                .map_err(|e| io_failure("can't write snippet", &new_rel, e))
        });

    // the move failed: directories made for the new place a moment ago don't stay behind empty
    if let Err(failure) = written {
        if let Some(parent) = new_path.parent() {
            remove_empty_dirs(&state.dir, parent);
        }

        return Err(failure);
    }

    state.refresh_file(&new_rel);

    fs::remove_file(&path).map_err(|e| io_failure("can't remove old snippet", rel, e))?;

    if let Some(parent) = path.parent() {
        remove_empty_dirs(&state.dir, parent);
    }

    state.refresh_file(rel);

    // the old path is gone: every project which lists it gets the new one (memory + json file)
    let projects = renamed_json(state.projects.rename_snippet(rel, &new_rel));

    Ok(Saved {
        rel: new_rel,
        moved: true,
        projects,
    })
}

// result of projects.rename_snippet() -> json objects of "projects" of the answer
fn renamed_json(done: Vec<(String, Option<String>)>) -> Vec<String> {
    done.iter()
        .map(|(name, error)| format!("{{\"name\":{},\"error\":{}}}", json::string(name), json::optional_string(error)))
        .collect()
}

// lines of the body of a valid snippet in memory, empty when there is no such (valid) snippet
fn body_of(state: &State, rel: &str) -> Vec<String> {
    match state.get(rel) {
        Some(Ok(snippet)) => snippet.body.clone(),
        _ => Vec::new(),
    }
}

// some md file was not updated: update.sh of the report has work to do
fn unfinished(outcomes: &[propagate::Outcome]) -> bool {
    outcomes.iter().any(|outcome| !outcome.ok())
}

/**
 * Is the report kept. Every md file was updated (all projects were here and fine): nothing is left for update.sh,
 * so the whole directory of the report (old.md, new.md, diffs/) is removed and the answer has "report": null.
 * The directory exists during the run on purpose: no md file is replaced without the trace of it being written.
 */
fn keep_report(dir: &Path, outcomes: &[propagate::Outcome]) -> bool {
    if unfinished(outcomes) {
        return true;
    }

    if let Err(e) = fs::remove_dir_all(dir) {
        log(&format!("error: finished report can't be removed: {} ({})", dir.display(), e));
    }

    false
}

// "md_files":[..] of the answers with "propagate"
fn outcomes_json(outcomes: &[propagate::Outcome]) -> String {
    outcomes.iter().map(|o| o.json()).collect::<Vec<String>>().join(",")
}

/**
 * cmd "update" with "propagate": "dryrun" - everything the real run would check, nothing is written:
 * not the snippet, not md files, no report, no journal. Safe to call any number of times.
 */
fn update_dryrun(state: &mut State, rel: &str, data: &Json) -> Result<String, Failure> {
    resolve_existing(&state.dir, rel, "file")?;

    let payload = validate_payload(data)?;

    let new_rel = new_file(data, rel)?;

    // the same refusal (409) the real run would give
    if let Some(new_rel) = &new_rel {
        resolve_new(&state.dir, new_rel, "new_file")?;
    }

    let threshold = propagate::threshold()?;

    state.refresh_file(rel);

    let old = body_of(state, rel);

    let new = matching::body_lines(&payload.body);

    let body_changed = !old.is_empty() && old != new;

    let mut outcomes: Vec<propagate::Outcome> = Vec::new();

    if body_changed {
        let library = state.snippets();

        for (project, md_file) in propagate::targets(&state.projects, &[rel]) {
            outcomes.push(propagate::update_md_file(
                &state.projects,
                &library,
                &propagate::Request {
                    project: &project,
                    md_file: &md_file,
                    snippet: rel,
                    old: &old,
                    new: &new,
                    threshold,
                    remove: false,
                    dryrun: true,
                    diffs_dir: None,
                },
            ));
        }
    }

    // a move: projects whose "snippets" would get the new path
    let rename = match &new_rel {
        Some(new_rel) => {
            let mut projects: Vec<String> = Vec::new();

            for (project, _) in propagate::targets(&state.projects, &[rel]) {
                if !projects.contains(&project) {
                    projects.push(project);
                }
            }

            format!(
                "{{\"from\":{},\"to\":{},\"projects\":{}}}",
                json::string(rel),
                json::string(new_rel),
                json::string_list(&projects)
            )
        }
        None => "null".to_string(),
    };

    Ok(format!(
        "\"dryrun\":true,\"threshold\":{},\"report\":null,\"body_changed\":{},\"rename\":{},\"md_files\":[{}],\"errors\":[]",
        threshold,
        body_changed,
        rename,
        outcomes_json(&outcomes)
    ))
}

/**
 * cmd "update" with "propagate": true - the real run (../../CHANGE_SNIPPET_CONTENT.md):
 *
 *   1. journal (journal.rs): the newest entry of the snippet has the key of this request?
 *        done     -> nothing is executed, the stored answer is returned
 *        not done -> the process died in the middle: executed again, into the same directory of the report
 *   2. entry of the journal ("done": false) - before anything else is written
 *   3. body changed and some md file lists the snippet: directory of the report with old.md and new.md
 *   4. the snippet is saved (and moved, with the rename in projects) - save()
 *   5. every md file which lists it: propagate::update_md_file(), diffs of the replaced lines to the report
 *   6. update.sh of the report
 *   7. entry of the journal: "done": true + the answer
 */
fn update_propagate(state: &mut State, rel: &str, data: &Json) -> Result<String, Failure> {
    let payload = validate_payload(data)?;

    let new_rel = new_file(data, rel)?;

    // key of the journal: everything of the request which decides what is saved
    let key = journal::key(&[
        rel,
        new_rel.as_deref().unwrap_or(""),
        &payload.description,
        &payload.tags.as_ref().map(|tags| tags.join(", ")).unwrap_or_else(|| "\u{1}".to_string()),
        &payload.body,
    ]);

    // the same request seen before (only the newest entry of the snippet counts)
    let before = journal::newest(&state.reports_dir, rel).filter(|entry| entry.md5 == key);

    if let Some(journal::Entry {
        done: true,
        answer: Some(answer),
        ..
    }) = &before
    {
        log(&format!("snippet {}: the same save delivered again, answered from the journal", rel));

        return Ok(answer.clone());
    }

    let resume = before.is_some();

    let threshold = propagate::threshold()?;

    if !resume {
        resolve_existing(&state.dir, rel, "file")?;

        // collision of names (409) before anything is written, also to the journal
        if let Some(new_rel) = &new_rel {
            resolve_new(&state.dir, new_rel, "new_file")?;
        }
    }

    let now = clock::now();

    let final_rel = new_rel.clone().unwrap_or_else(|| rel.to_string());

    let new = matching::body_lines(&payload.body);

    state.refresh_file(rel);

    // repeated run: the snippet may be saved already, the body from before the change is in the report
    let resumed_dir = before.as_ref().and_then(|entry| entry.report_dir.clone());

    let old = match resumed_dir
        .as_ref()
        .and_then(|name| fs::read_to_string(state.reports_dir.join(name).join("old.md")).ok())
    {
        Some(content) => matching::body_lines(&content),
        None => body_of(state, rel),
    };

    let mut paths: Vec<&str> = vec![rel];

    if let Some(new_rel) = &new_rel {
        paths.push(new_rel);
    }

    let targets = propagate::targets(&state.projects, &paths);

    let needed = !old.is_empty() && old != new && !targets.is_empty();

    // decided once: a repeated run writes into the directory of the first one
    let report_dir_name = match (needed, resumed_dir) {
        (false, _) => None,
        (true, Some(name)) => Some(name),
        (true, None) => Some(propagate::report_dir_name(&now, &final_rel)),
    };

    let mut errors: Vec<String> = Vec::new();

    if let Err(message) = journal::start(&state.reports_dir, &key, rel, report_dir_name.as_deref(), &now) {
        log(&format!("error: {}", message));

        errors.push(message);
    }

    let report_dir = report_dir_name.as_ref().map(|name| state.reports_dir.join(name));

    // no report = no trace of what was replaced: nothing is touched then
    if let Some(dir) = &report_dir {
        propagate::write_bodies(dir, &old, Some(&new)).map_err(|message| fail(500, &message))?;
    }

    let saved = save(state, rel, data, payload, resume)?;

    let mut outcomes: Vec<propagate::Outcome> = Vec::new();

    if let Some(dir) = &report_dir {
        let diffs_dir = dir.join("diffs");

        let library = state.snippets();

        for (project, md_file) in &targets {
            outcomes.push(propagate::update_md_file(
                &state.projects,
                &library,
                &propagate::Request {
                    project,
                    md_file,
                    snippet: &saved.rel,
                    old: &old,
                    new: &new,
                    threshold,
                    remove: false,
                    dryrun: false,
                    diffs_dir: Some(&diffs_dir),
                },
            ));
        }

        if unfinished(&outcomes) {
            if let Err(message) = propagate::write_update_sh(dir, &saved.rel, &now, &outcomes, false) {
                log(&format!("error: {}", message));

                errors.push(message);
            }
        }
    }

    let report_dir = report_dir.filter(|dir| keep_report(dir, &outcomes));

    let answer = format!(
        "{},\"dryrun\":false,\"threshold\":{},\"report\":{},\"md_files\":[{}],\"errors\":{}",
        saved_json(state, &saved)?,
        threshold,
        match &report_dir {
            Some(dir) => json::string(&dir.join("update.sh").to_string_lossy()),
            None => "null".to_string(),
        },
        outcomes_json(&outcomes),
        json::string_list(&errors)
    );

    if let Err(message) = journal::finish(&state.reports_dir, &key, rel, &answer) {
        log(&format!("error: {}", message));
    }

    Ok(answer)
}

/**
 * {"cmd":"delete","file":"a/b.md"} - parent directories left empty are removed too.
 *
 * "propagate" (optional) - the deleted snippet is also removed from md files of projects which list it
 * (propagate.rs "Remove mode", ../../CHANGE_SNIPPET_CONTENT.md "Delete of a snippet"):
 *
 *   not given / null / false - only the snippet file is removed, as before. Projects are not touched
 *   "dryrun"                 - NOTHING is written. Answer: "dryrun":true,"remove":true,"threshold":77,"report":null,
 *                              "projects":[{"name":..,"project_dir_abs":..,"md_files":[..]}] (projects which list
 *                              the snippet),"md_files":[..] (what would happen with each md file),"errors":[]
 *   true                     - the real run, delete_propagate(). Answer: "deleted":..,"dryrun":false,"remove":true,
 *                              "report":"/abs/.../update.sh" | null,"projects":[{"name":..,"error":..}] (json files
 *                              of projects which were rewritten),"md_files":[..],"errors":[..]
 */
pub fn delete(state: &mut State, data: &Json) -> Result<String, Failure> {
    let rel = validate_file(data.get("file"), "file")?;

    match data.get("propagate") {
        None | Some(Json::Null) | Some(Json::Bool(false)) => {
            resolve_existing(&state.dir, &rel, "file")?;

            remove_snippet_file(state, &rel)?;

            Ok(format!("\"deleted\":{}", json::string(&rel)))
        }
        Some(Json::String(mode)) if mode == "dryrun" => delete_dryrun(state, &rel),
        Some(Json::Bool(true)) => delete_propagate(state, &rel),
        Some(_) => Err(fail(400, "'propagate' has to be true or \"dryrun\"")),
    }
}

// the file of the snippet and the directories it has left empty, then the state. No file: nothing to do
fn remove_snippet_file(state: &mut State, rel: &str) -> Result<(), Failure> {
    if let Ok(path) = resolve_existing(&state.dir, rel, "file") {
        fs::remove_file(&path).map_err(|e| io_failure("can't remove snippet", rel, e))?;

        if let Some(parent) = path.parent() {
            remove_empty_dirs(&state.dir, parent);
        }
    }

    state.refresh_file(rel);

    Ok(())
}

// every md file which lists the deleted snippet: propagate::update_md_file() in remove mode
fn remove_from_md_files(
    state: &State,
    rel: &str,
    old: &[String],
    targets: &[(String, String)],
    threshold: usize,
    dryrun: bool,
    diffs_dir: Option<&Path>,
) -> Vec<propagate::Outcome> {
    let library = state.snippets();

    targets
        .iter()
        .map(|(project, md_file)| {
            propagate::update_md_file(
                &state.projects,
                &library,
                &propagate::Request {
                    project,
                    md_file,
                    snippet: rel,
                    old,
                    new: &[],
                    threshold,
                    remove: true,
                    dryrun,
                    diffs_dir,
                },
            )
        })
        .collect()
}

/**
 * cmd "delete" with "propagate": "dryrun" - who uses the snippet and what the real run would do. Nothing is
 * written. Safe to call any number of times ("Refresh" of the UI): json files of projects are read again first.
 */
fn delete_dryrun(state: &mut State, rel: &str) -> Result<String, Failure> {
    resolve_existing(&state.dir, rel, "file")?;

    state.refresh_file(rel);

    state.projects.sync_all();

    let old = body_of(state, rel);

    let targets = propagate::targets(&state.projects, &[rel]);

    // an invalid snippet has no body to look for: md files are not touched, only the lists of projects
    let needed = !old.is_empty() && !targets.is_empty();

    let threshold = if needed { Some(propagate::threshold()?) } else { None };

    let outcomes = match threshold {
        Some(threshold) => remove_from_md_files(state, rel, &old, &targets, threshold, true, None),
        None => Vec::new(),
    };

    // projects which list the snippet, each with its md files which do
    let mut projects: Vec<String> = Vec::new();

    for (name, entry) in state.projects.all() {
        if let Ok(project) = entry {
            let md_files: Vec<String> = targets
                .iter()
                .filter(|(project, _)| project == name)
                .map(|(_, md_file)| md_file.clone())
                .collect();

            if !md_files.is_empty() {
                projects.push(format!(
                    "{{\"name\":{},\"project_dir_abs\":{},\"md_files\":{}}}",
                    json::string(name),
                    json::string(&state.projects.project_dir_abs(project).to_string_lossy()),
                    json::string_list(&md_files)
                ));
            }
        }
    }

    Ok(format!(
        "\"dryrun\":true,\"remove\":true,\"threshold\":{},\"report\":null,\"projects\":[{}],\"md_files\":[{}],\"errors\":[]",
        json::number(threshold),
        projects.join(","),
        outcomes_json(&outcomes)
    ))
}

/**
 * cmd "delete" with "propagate": true - the real run (../../CHANGE_SNIPPET_CONTENT.md "Delete of a snippet"):
 *
 *   1. journal (journal.rs, key: "delete" + path): the newest entry of the snippet is this delete?
 *        done and the snippet is gone -> the same delete delivered again: the stored answer is returned
 *        not done                     -> the process died in the middle: executed again, into the same report
 *      (done, but the snippet exists: it was created again after that delete - a new delete, executed)
 *   2. entry of the journal ("done": false) - before anything else is written
 *   3. some md file lists the snippet: directory of the report with old.md (the body which is removed)
 *   4. every md file which lists it: propagate::update_md_file() in remove mode, diffs to the report
 *   5. update.sh of the report: removes the snippet later from md files which could not be cleaned now
 *      (repository not cloned here, project not in sync ...)
 *   6. the snippet is taken off "snippets" of every project (json files + memory)
 *   7. the file of the snippet is removed
 *   8. entry of the journal: "done": true + the answer
 */
fn delete_propagate(state: &mut State, rel: &str) -> Result<String, Failure> {
    let key = journal::key(&["delete", rel]);

    let exists = resolve_existing(&state.dir, rel, "file");

    let before = journal::newest(&state.reports_dir, rel).filter(|entry| entry.md5 == key);

    if let (
        Err(_),
        Some(journal::Entry {
            done: true,
            answer: Some(answer),
            ..
        }),
    ) = (&exists, &before)
    {
        log(&format!("snippet {}: the same delete delivered again, answered from the journal", rel));

        return Ok(answer.clone());
    }

    let resume = before.as_ref().is_some_and(|entry| !entry.done);

    // no such snippet (404) - unless it is the rest of a delete which was not finished
    if !resume {
        exists?;
    }

    let now = clock::now();

    state.refresh_file(rel);

    state.projects.sync_all();

    let resumed_dir = match (resume, &before) {
        (true, Some(entry)) => entry.report_dir.clone(),
        _ => None,
    };

    // repeated run: the snippet may be removed already, its body is in the report
    let old = match resumed_dir
        .as_ref()
        .and_then(|name| fs::read_to_string(state.reports_dir.join(name).join("old.md")).ok())
    {
        Some(content) => matching::body_lines(&content),
        None => body_of(state, rel),
    };

    let targets = propagate::targets(&state.projects, &[rel]);

    let needed = !old.is_empty() && !targets.is_empty();

    let threshold = if needed { Some(propagate::threshold()?) } else { None };

    // decided once: a repeated run writes into the directory of the first one
    let report_dir_name = match (needed, resumed_dir) {
        (false, _) => None,
        (true, Some(name)) => Some(name),
        (true, None) => Some(format!("{}__deleted", propagate::report_dir_name(&now, rel))),
    };

    let mut errors: Vec<String> = Vec::new();

    if let Err(message) = journal::start(&state.reports_dir, &key, rel, report_dir_name.as_deref(), &now) {
        log(&format!("error: {}", message));

        errors.push(message);
    }

    let report_dir = report_dir_name.as_ref().map(|name| state.reports_dir.join(name));

    let mut outcomes: Vec<propagate::Outcome> = Vec::new();

    if let (Some(dir), Some(threshold)) = (&report_dir, threshold) {
        // no report = no trace of what was removed: nothing is touched then
        propagate::write_bodies(dir, &old, None).map_err(|message| fail(500, &message))?;

        outcomes = remove_from_md_files(state, rel, &old, &targets, threshold, false, Some(&dir.join("diffs")));

        // repeated run: update.sh of the first one is complete (written before projects were touched) - kept
        if unfinished(&outcomes) && !(resume && dir.join("update.sh").is_file()) {
            if let Err(message) = propagate::write_update_sh(dir, rel, &now, &outcomes, true) {
                log(&format!("error: {}", message));

                errors.push(message);
            }
        }
    }

    let report_dir = report_dir.filter(|dir| keep_report(dir, &outcomes));

    // the snippet is gone: no project lists it anymore (memory + json files)
    let projects = renamed_json(state.projects.remove_snippet(rel));

    remove_snippet_file(state, rel)?;

    let answer = format!(
        "\"deleted\":{},\"dryrun\":false,\"remove\":true,\"threshold\":{},\"report\":{},\"projects\":[{}],\"md_files\":[{}],\"errors\":{}",
        json::string(rel),
        json::number(threshold),
        match &report_dir {
            Some(dir) => json::string(&dir.join("update.sh").to_string_lossy()),
            None => "null".to_string(),
        },
        projects.join(","),
        outcomes_json(&outcomes),
        json::string_list(&errors)
    );

    if let Err(message) = journal::finish(&state.reports_dir, &key, rel, &answer) {
        log(&format!("error: {}", message));
    }

    Ok(answer)
}
