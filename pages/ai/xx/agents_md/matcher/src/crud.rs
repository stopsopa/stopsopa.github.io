/*
 * cmd "get", "create", "update", "delete": the only place which writes to AGENTS_MD_SNIPPETS_DIR.
 * Full spec: MATCHER.md "Requests".
 *
 * Every function: validate -> change the file(s) on the disk -> bring the state in sync with
 * state.refresh_file() (the same method the watcher uses) -> return json of the answer.
 * So the response (and its "tags" / "errors", added by handler.rs) already shows the new state.
 *
 * "file" is a path relative to the snippets dir, like "directory/another/file.md".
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
use crate::json::{self, Json};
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
fn remove_empty_dirs(dir: &Path, start: &Path) {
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
    let mut file = fs::OpenOptions::new().write(true).create_new(true).open(&path).map_err(|e| {
        if e.kind() == std::io::ErrorKind::AlreadyExists {
            fail(409, "snippet already exists")
        } else {
            io_failure("can't create snippet", &rel, e)
        }
    })?;

    file.write_all(snippet::encode(&entries, &payload.body).as_bytes())
        .map_err(|e| io_failure("can't write snippet", &rel, e))?;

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
 *     files of AGENTS_MD_PROJECTS_DIR (state.projects.rename_snippet(), projects.rs). The answer of a move has
 *     one more key: "projects":[{"name":"github.com:a__b.git","error":null}] - projects which listed it
 */
pub fn update(state: &mut State, data: &Json) -> Result<String, Failure> {
    let rel = validate_file(data.get("file"), "file")?;

    let path = resolve_existing(&state.dir, &rel, "file")?;

    let payload = validate_payload(data)?;

    state.refresh_file(&rel);

    // file which is not a valid snippet has nothing to keep - it is just overwritten with a valid one
    let (mut entries, old_tags) = match state.get(&rel) {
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

    // not sent / empty / the same path = no move
    let new_rel = match data.get("new_file") {
        None | Some(Json::Null) => None,
        Some(Json::String(value)) if value.is_empty() || *value == rel => None,
        other => Some(validate_file(other, "new_file")?),
    };

    let new_rel = match new_rel {
        Some(new_rel) => new_rel,
        None => {
            fs::write(&path, content).map_err(|e| io_failure("can't write snippet", &rel, e))?;

            state.refresh_file(&rel);

            return snippet_json(state, &rel);
        }
    };

    // validated before anything is written: collision of names (409) leaves the old snippet untouched
    let new_path = resolve_new(&state.dir, &new_rel, "new_file")?;

    if let Some(parent) = new_path.parent() {
        fs::create_dir_all(parent).map_err(|e| io_failure("can't create directory of the snippet", &new_rel, e))?;
    }

    // new place first, the old file is removed only when that worked
    let mut file = fs::OpenOptions::new().write(true).create_new(true).open(&new_path).map_err(|e| {
        if e.kind() == std::io::ErrorKind::AlreadyExists {
            fail(409, "snippet already exists")
        } else {
            io_failure("can't create snippet", &new_rel, e)
        }
    })?;

    file.write_all(content.as_bytes())
        .map_err(|e| io_failure("can't write snippet", &new_rel, e))?;

    state.refresh_file(&new_rel);

    fs::remove_file(&path).map_err(|e| io_failure("can't remove old snippet", &rel, e))?;

    if let Some(parent) = path.parent() {
        remove_empty_dirs(&state.dir, parent);
    }

    state.refresh_file(&rel);

    // the old path is gone: every project which lists it gets the new one (memory + json file)
    let projects: Vec<String> = state
        .projects
        .rename_snippet(&rel, &new_rel)
        .iter()
        .map(|(name, error)| format!("{{\"name\":{},\"error\":{}}}", json::string(name), json::optional_string(error)))
        .collect();

    Ok(format!("{},\"projects\":[{}]", snippet_json(state, &new_rel)?, projects.join(",")))
}

// {"cmd":"delete","file":"a/b.md"} - parent directories left empty are removed too
pub fn delete(state: &mut State, data: &Json) -> Result<String, Failure> {
    let rel = validate_file(data.get("file"), "file")?;

    let path = resolve_existing(&state.dir, &rel, "file")?;

    fs::remove_file(&path).map_err(|e| io_failure("can't remove snippet", &rel, e))?;

    if let Some(parent) = path.parent() {
        remove_empty_dirs(&state.dir, parent);
    }

    state.refresh_file(&rel);

    Ok(format!("\"deleted\":{}", json::string(&rel)))
}
