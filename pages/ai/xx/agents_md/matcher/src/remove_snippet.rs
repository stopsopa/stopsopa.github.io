/*
 * cmd "remove_snippet": one snippet of the library detached from many md files of projects at once - its body cut
 * out of every md file + its path taken off "snippets" of that md file in the json file of the project.
 * The snippet itself stays in the library (that is the difference from cmd "delete" with "propagate").
 * The reverse of cmd "add_snippet" (add_snippet.rs), the same shape of the request and of the answer.
 * Button "detach from projects" of the tab "Snippets" of the UI (../../ui/SnippetAddToProjects.tsx in the mode
 * "detach"), through POST /agents_md/snippet/remove_from_projects of express.
 *
 *   {"cmd":"remove_snippet","snippet":"css/nesting.md",
 *    "targets":[{"project":"github.com:a__b.git","md_file":"AGENTS.md"}, ...]}
 *     -> {"snippet":"css/nesting.md","threshold":77,"md_files":[{"project","md_file","project_dir_abs",
 *         "md_file_abs","result","start","end","unlisted","error"}, ...],"tags":[...],"errors":[...]}
 *
 * Every target, in the order of the request (one answer row each, the same order):
 *   1. project registered, md file in its md_files, directory of the project exists and is the git repository of
 *      the project (remote "origin", the same check as propagate.rs) - otherwise "error", nothing is touched
 *   2. md file doesn't exist                         -> "missing", there is nothing to cut out
 *   3. body found in the md file (exact, or similarity >= similarity_threshold_percentage of config.json):
 *      its lines are removed, together with one of the empty lines around it when it had them on both sides
 *      (propagate::removal_range()), the file is written whole (temporary file + rename) -> "removed"
 *   4. body not in the md file (also: the snippet is invalid, so there is no body to look for) -> "not_found",
 *      the md file is not written
 *   "missing", "removed" and "not_found": the snippet is taken off "snippets" of that md file too ("unlisted": true
 *   when it was on the list). A failed write of the json file -> "error".
 *   "start" / "end": lines the body had in the md file before it was removed (1-based, inclusive), only "removed".
 *
 * Wrong request (no snippet, snippet not in the library, no targets): 400, all problems together. Nothing is
 * written then. No report, no journal: git diff of the project shows what was cut out.
 */

use std::fs;
use std::io::ErrorKind;

use crate::add_snippet;
use crate::crud::{fail, Failure};
use crate::json::{self, Json, Kind};
use crate::log;
use crate::propagate;
use crate::state::State;

// one row of the answer
struct Outcome {
    project: String,
    md_file: String,
    project_dir_abs: String,
    md_file_abs: String,
    // "removed" | "not_found" | "missing" | "error"
    result: &'static str,
    start: Option<usize>,
    end: Option<usize>,
    // the snippet was taken off "snippets" of the md file by this request
    unlisted: bool,
    error: Option<String>,
}

impl Outcome {
    fn json(&self) -> String {
        format!(
            "{{\"project\":{},\"md_file\":{},\"project_dir_abs\":{},\"md_file_abs\":{},\"result\":{},\"start\":{},\"end\":{},\"unlisted\":{},\"error\":{}}}",
            json::string(&self.project),
            json::string(&self.md_file),
            json::string(&self.project_dir_abs),
            json::string(&self.md_file_abs),
            json::string(self.result),
            json::number(self.start),
            json::number(self.end),
            self.unlisted,
            json::optional_string(&self.error),
        )
    }
}

// one target: see the top comment
fn remove_one(state: &mut State, snippet: &str, body: &[String], threshold: usize, project: &str, md_file: &str) -> Outcome {
    let mut outcome = Outcome {
        project: project.to_string(),
        md_file: md_file.to_string(),
        project_dir_abs: String::new(),
        md_file_abs: String::new(),
        result: "error",
        start: None,
        end: None,
        unlisted: false,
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

    let result = match fs::read_to_string(&abs) {
        Err(e) if e.kind() == ErrorKind::NotFound => "missing",
        Err(e) => {
            outcome.error = Some(format!("md file can't be read: {} ({})", abs.display(), e));

            return outcome;
        }
        Ok(content) => match add_snippet::find(&content, body, threshold) {
            Some((start, end)) if !body.is_empty() => {
                if !(propagate::can_write(&abs) && abs.parent().is_some_and(propagate::can_write)) {
                    outcome.error = Some(format!("md file can't be written (no permission): {}", abs.display()));

                    return outcome;
                }

                let md_lines: Vec<&str> = content.lines().collect();

                let (from, to) = propagate::removal_range(&md_lines, start, end);

                if let Err(message) = propagate::write_whole(&abs, &propagate::remove_lines(&content, from, to)) {
                    log(&format!("error: {}", message));

                    outcome.error = Some(message);

                    return outcome;
                }

                log(&format!(
                    "md file {} updated: snippet {} removed (lines {} - {})",
                    abs.display(),
                    snippet,
                    start,
                    end
                ));

                outcome.start = Some(start);
                outcome.end = Some(end);

                "removed"
            }
            _ => "not_found",
        },
    };

    match state.projects.unlist_snippet(project, md_file, snippet) {
        Ok(unlisted) => {
            outcome.result = result;
            outcome.unlisted = unlisted;
        }
        // the md file doesn't have the body (maybe removed just now), only the list failed: reported as an error
        Err(message) => {
            outcome.error = Some(format!(
                "{} doesn't have the snippet, but it can't be taken off its list: {}",
                md_file, message
            ));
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

    // an invalid snippet has no body to look for: md files are not touched, only the lists of projects
    let body: Vec<String> = if snippet.is_empty() {
        Vec::new()
    } else {
        match state.get(&snippet) {
            Some(Ok(found)) => found.body.clone(),
            Some(Err(_)) => Vec::new(),
            None => {
                problems.push(format!("snippet doesn't exist: {}", snippet));

                Vec::new()
            }
        }
    };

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
        .map(|(project, md_file)| remove_one(state, &snippet, &body, threshold, project, md_file).json())
        .collect();

    Ok(format!(
        "\"snippet\":{},\"threshold\":{},\"md_files\":[{}]",
        json::string(&snippet),
        threshold,
        outcomes.join(",")
    ))
}
