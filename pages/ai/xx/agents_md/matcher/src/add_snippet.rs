/*
 * cmd "add_snippet": one snippet of the library added to many md files of projects at once - its body appended at
 * the end of every md file + its path put on "snippets" of that md file in the json file of the project.
 * Button "add to projects" of the tab "Snippets" of the UI (../../ui/SnippetAddToProjects.tsx), through
 * POST /agents_md/snippet/add_to_projects of express. Here, not in express: every md file is matched against the
 * body in memory, for many files at once that is what has to be fast.
 *
 *   {"cmd":"add_snippet","snippet":"css/nesting.md",
 *    "targets":[{"project":"github.com:a__b.git","md_file":"AGENTS.md"}, ...]}
 *     -> {"snippet":"css/nesting.md","threshold":77,"md_files":[{"project","md_file","project_dir_abs",
 *         "md_file_abs","result","start","end","listed","error"}, ...],"tags":[...],"errors":[...]}
 *
 * Every target, in the order of the request (one answer row each, the same order):
 *   1. project registered, md file in its md_files, directory of the project exists and is the git repository of
 *      the project (remote "origin", the same check as propagate.rs) - otherwise "error"
 *   2. md file doesn't exist                         -> "missing", nothing is written (not created)
 *   3. body found in the md file (exact, or similarity >= similarity_threshold_percentage of config.json)
 *                                                    -> "already", the md file is not written
 *   4. otherwise the body is appended at the end of the md file (one empty line before it, unless the file is
 *      empty, a new line at the end), the file is written whole (temporary file + rename) -> "added"
 *   "already" and "added": the snippet goes on "snippets" of that md file too (when it is not there yet,
 *   "listed": true when it was added to the list by this request). A failed write of the json file -> "error".
 *   "start" / "end": lines of the body in the md file (1-based, inclusive) - where it is now ("already", "added").
 *
 * Wrong request (no snippet, not a valid snippet, no targets): 400, all problems together. Nothing is written then.
 * No report, no journal: nothing is replaced, only added - git diff of the project shows it.
 */

use std::fs;
use std::io::ErrorKind;

use crate::crud::{fail, Failure};
use crate::json::{self, Json, Kind};
use crate::log;
use crate::matching;
use crate::propagate;
use crate::state::State;

// one row of the answer
struct Outcome {
    project: String,
    md_file: String,
    project_dir_abs: String,
    md_file_abs: String,
    // "added" | "already" | "missing" | "error"
    result: &'static str,
    start: Option<usize>,
    end: Option<usize>,
    // the snippet was put on "snippets" of the md file by this request
    listed: bool,
    error: Option<String>,
}

impl Outcome {
    fn json(&self) -> String {
        format!(
            "{{\"project\":{},\"md_file\":{},\"project_dir_abs\":{},\"md_file_abs\":{},\"result\":{},\"start\":{},\"end\":{},\"listed\":{},\"error\":{}}}",
            json::string(&self.project),
            json::string(&self.md_file),
            json::string(&self.project_dir_abs),
            json::string(&self.md_file_abs),
            json::string(self.result),
            json::number(self.start),
            json::number(self.end),
            self.listed,
            json::optional_string(&self.error),
        )
    }
}

// where the body is in the md file (exact first, then the algorithm of cmd "match"), None: not there
pub(crate) fn find(content: &str, body: &[String], threshold: usize) -> Option<(usize, usize)> {
    let md_lines: Vec<&str> = content.lines().collect();

    if content.trim().is_empty() {
        return None;
    }

    if let Some(found) = propagate::find_lines(&md_lines, body) {
        return Some(found);
    }

    let md_joined = md_lines.join("\n");
    let md_chars: Vec<Vec<char>> = md_lines.iter().map(|l| l.trim_end().chars().collect()).collect();

    match matching::find_match(body, &md_joined, &md_chars, &mut matching::LineCosts::new()) {
        (similarity, Some(range)) if similarity >= threshold => Some(range),
        _ => None,
    }
}

/**
 * Content with the body appended: one empty line between the old content and the body (none when the file is
 * empty), the line ending the file uses, a new line at the end. Returns the content and the line where the body
 * starts (1-based).
 */
fn append(content: &str, body: &[String]) -> (String, usize) {
    let eol = if content.contains("\r\n") { "\r\n" } else { "\n" };

    // without white characters at the end: exactly one empty line is left before the body
    let kept = content.trim_end();

    let mut out = String::new();

    if !kept.is_empty() {
        out.push_str(kept);
        out.push_str(eol);
        out.push_str(eol);
    }

    let start = if kept.is_empty() { 1 } else { kept.lines().count() + 2 };

    out.push_str(&body.join(eol));
    out.push_str(eol);

    (out, start)
}

// one target: see the top comment
fn add_one(state: &mut State, snippet: &str, body: &[String], threshold: usize, project: &str, md_file: &str) -> Outcome {
    let mut outcome = Outcome {
        project: project.to_string(),
        md_file: md_file.to_string(),
        project_dir_abs: String::new(),
        md_file_abs: String::new(),
        result: "error",
        start: None,
        end: None,
        listed: false,
        error: None,
    };

    state.projects.refresh(project);

    let project_dir = match state.projects.get(project) {
        Some(Ok(found)) => {
            if !found.md_files.iter().any(|row| row.md_file == md_file) {
                outcome.error = Some(format!("project >{}< has no md file >{}< in its md_files", project, md_file));

                return outcome;
            }

            state.projects.project_dir_abs(found)
        }
        Some(Err(message)) => {
            outcome.error = Some(message.clone());

            return outcome;
        }
        None => {
            outcome.error = Some(format!("project >{}< doesn't exist: no {}.json in AGENTS_MD_STORAGE/projects", project, project));

            return outcome;
        }
    };

    let abs = project_dir.join(md_file);

    outcome.project_dir_abs = project_dir.to_string_lossy().into_owned();
    outcome.md_file_abs = abs.to_string_lossy().into_owned();

    if !project_dir.is_dir() {
        outcome.error = Some(format!("directory of the project doesn't exist: {}", project_dir.display()));

        return outcome;
    }

    // another repository cloned / moved there must not be touched (the same check as propagate.rs)
    let same = propagate::git_origin(&project_dir)
        .is_some_and(|remote| propagate::repository_id(&remote) == propagate::repository_id(project));

    if !same {
        outcome.error = Some(format!(
            "directory {} is not the git repository of project {} (remote origin)",
            project_dir.display(),
            project
        ));

        return outcome;
    }

    let content = match fs::read_to_string(&abs) {
        Ok(content) => content,
        Err(e) if e.kind() == ErrorKind::NotFound => {
            outcome.result = "missing";
            outcome.error = Some(format!("md file doesn't exist: {}", abs.display()));

            return outcome;
        }
        Err(e) => {
            outcome.error = Some(format!("md file can't be read: {} ({})", abs.display(), e));

            return outcome;
        }
    };

    let (result, start, end) = match find(&content, body, threshold) {
        Some((start, end)) => ("already", start, end),
        None => {
            if !(propagate::can_write(&abs) && abs.parent().is_some_and(propagate::can_write)) {
                outcome.error = Some(format!("md file can't be written (no permission): {}", abs.display()));

                return outcome;
            }

            let (updated, start) = append(&content, body);

            if let Err(message) = propagate::write_whole(&abs, &updated) {
                log(&format!("error: {}", message));

                outcome.error = Some(message);

                return outcome;
            }

            log(&format!("md file {} updated: snippet {} appended at line {}", abs.display(), snippet, start));

            ("added", start, start + body.len() - 1)
        }
    };

    outcome.start = Some(start);
    outcome.end = Some(end);

    match state.projects.list_snippet(project, md_file, snippet) {
        Ok(listed) => {
            outcome.result = result;
            outcome.listed = listed;
        }
        // the md file has the body (maybe written just now), only the list failed: reported as an error
        Err(message) => {
            outcome.error = Some(format!("{} has the snippet, but it can't be put on its list: {}", md_file, message));
        }
    }

    outcome
}

pub fn run(state: &mut State, data: &Json) -> Result<String, Failure> {
    let mut problems: Vec<String> = Vec::new();

    if state.projects.dir.is_none() {
        return Err(fail(500, "env var AGENTS_MD_STORAGE was not set when the matcher process started"));
    }

    let snippet = match data.get("snippet") {
        Some(Json::String(value)) if !value.trim().is_empty() => value.trim().to_string(),
        _ => {
            problems.push("'snippet' is required (path of the snippet in the library)".to_string());

            String::new()
        }
    };

    let body: Vec<String> = if snippet.is_empty() {
        Vec::new()
    } else {
        match state.get(&snippet) {
            Some(Ok(found)) => found.body.clone(),
            Some(Err(message)) => {
                problems.push(format!("snippet is not valid: {}", message));

                Vec::new()
            }
            None => {
                problems.push(format!("snippet doesn't exist: {}", snippet));

                Vec::new()
            }
        }
    };

    if !snippet.is_empty() && problems.is_empty() && body.is_empty() {
        problems.push(format!("snippet has an empty body: {}", snippet));
    }

    let mut targets: Vec<(String, String)> = Vec::new();

    match data.get("targets") {
        Some(Json::Array(items)) if !items.is_empty() => {
            for item in items {
                let field = |key: &str| item.get(key).and_then(|v| v.as_str()).map(|s| s.trim().to_string());

                match (field("project"), field("md_file")) {
                    (Some(project), Some(md_file)) if !project.is_empty() && !md_file.is_empty() => {
                        targets.push((project, md_file))
                    }
                    _ => problems.push(format!(
                        "every element of 'targets' needs strings 'project' and 'md_file', got {}",
                        item.kind()
                    )),
                }
            }
        }
        Some(Json::Array(_)) | None | Some(Json::Null) => {
            problems.push("'targets' is required (array of {\"project\", \"md_file\"}, not empty)".to_string())
        }
        Some(other) => problems.push(format!("'targets' has to be an array, got {}", other.kind())),
    }

    if !problems.is_empty() {
        return Err(fail(400, &problems.join("; ")));
    }

    let threshold = propagate::threshold()?;

    let outcomes: Vec<String> = targets
        .iter()
        .map(|(project, md_file)| add_one(state, &snippet, &body, threshold, project, md_file).json())
        .collect();

    Ok(format!(
        "\"snippet\":{},\"threshold\":{},\"md_files\":[{}]",
        json::string(&snippet),
        threshold,
        outcomes.join(",")
    ))
}
