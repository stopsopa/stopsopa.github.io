/*
 * A snippet got a new body -> md files of projects which list it get the new body too.
 * Full description: ../../CHANGE_SNIPPET_CONTENT.md, spec of the cmds: MATCHER.md "update_from_snippet", "update".
 *
 * Two consumers of the same function update_md_file() (one md file of one project):
 *   - cmd "update" with "propagate" (crud.rs): every md file which lists the saved snippet + the report
 *   - cmd "update_from_snippet" (handler.rs): one md file, called by update.sh of a report (cli/matcher.sh)
 *
 *   let outcome = propagate::update_md_file(&state.projects, &state.snippets(), &propagate::Request {
 *       project: "github.com:a__b.git", md_file: "AGENTS.md", snippet: "css/nesting.md",
 *       old: &old_lines, new: &new_lines, threshold: 77, remove: false, dryrun: true, diffs_dir: None,
 *   });
 *   outcome.result   // "replaced" | "already" | "not_found" | "not_in_sync" | "error"
 *   outcome.json()   // {"project":"...","md_file_abs":"/abs/AGENTS.md","result":"replaced","similarity":91,"diff":"@@ ...",...}
 *
 * Checks of update_md_file(), in this order (the first which fails decides about "result"):
 *   1. "error"       the project / the md file is not registered, the md file doesn't list the snippet,
 *                    the directory of the project doesn't exist (not cloned) or is another git repository
 *                    (remote "origin" has to be the repository of the project), the md file doesn't exist or
 *                    can't be read / written
 *   2. "not_in_sync" the project of the md file is not in sync (the rule of cmd "projects", projects::md_sync()).
 *                    Measured with the library as it was BEFORE the change: for the changed snippet the old body
 *                    is used in md files which still have the old one, the new body in the ones already updated
 *   3. "already"     the new body is in the md file - nothing is written
 *   4. "replaced"    the old body was found with similarity >= threshold (similarity_threshold_percentage of
 *                    config.json): its lines are replaced with the new body (dryrun: would be replaced)
 *      "not_found"   it was not
 *
 * Guarantees (CHANGE_SNIPPET_CONTENT.md "Read only without the real run, idempotent with it"):
 *   - dryrun: nothing is written anywhere
 *   - real run: "already" doesn't write the md file at all. One body being a part of the other (lines added /
 *     removed at the end) is never replaced twice - see locate()
 *   - an md file is replaced as a whole (temporary file + rename), everything outside of the replaced lines
 *     stays byte for byte (line endings, the last new line)
 *
 * Report of a save (directory [AGENTS_MD_STORAGE]/reports/[yyyy-mm-dd_hh-mm-ss]_[snippet]/):
 *
 *   propagate::report_dir_name("2026-12-13 10:15:02", "css/nesting.md") -> "2026-12-13_10-15-02_css__nesting"
 *   propagate::write_bodies(&dir, &old_lines, &new_lines)               -> old.md, new.md
 *   propagate::write_update_sh(&dir, "css/nesting.md", "2026-12-13 10:15:02", &outcomes, false) -> update.sh
 *                                       (rendered from ../../templates/update_sh.tpl, render.rs)
 *   diffs/[project]__[md_file].diff is written by update_md_file() (diffs_dir) when it really replaced something
 *
 * Remove mode (Request.remove, ../../CHANGE_SNIPPET_CONTENT.md "Delete of a snippet"): the snippet was deleted from
 * the library - its body (old) is cut out of md files instead of being replaced. Consumers: cmd "delete" with
 * "propagate" (crud.rs) and cmd "update_from_snippet" with "remove": true (update.sh of the report of a delete).
 * The same function, the same checks and results, with these differences:
 *   - "new" is not used (empty)
 *   - the md file doesn't have to list the snippet: the delete takes it off "snippets" of every project, and
 *     update.sh runs after that
 *   - "replaced" = lines of the snippet were removed (dryrun: would be), together with one of the empty lines
 *     around it when it had them on both sides
 *   - "already"  = the body is not in the md file (similarity below the threshold): nothing to remove.
 *     There is no "not_found"
 */

use std::env;
use std::ffi::CString;
use std::fs;
use std::io::ErrorKind;
use std::os::raw::{c_char, c_int};
use std::os::unix::ffi::OsStrExt;
use std::path::{Path, PathBuf};
use std::process;

use crate::config;
use crate::crud::{fail, Failure};
use crate::json;
use crate::log;
use crate::matching;
use crate::projects::{self, Project, Projects};
use crate::render;
use crate::snippet::{Meta, Snippet};

extern "C" {
    // access(2) of libc: can the process write to the path - asked without writing anything
    fn access(path: *const c_char, mode: c_int) -> c_int;
}

const W_OK: c_int = 2;

pub(crate) fn can_write(path: &Path) -> bool {
    match CString::new(path.as_os_str().as_bytes()) {
        Ok(path) => unsafe { access(path.as_ptr(), W_OK) == 0 },
        Err(_) => false,
    }
}

// one md file of one project to update
pub struct Request<'a> {
    // name of the project (json file without .json)
    pub project: &'a str,
    // as in "md_files" of the project
    pub md_file: &'a str,
    // path of the snippet as the project lists it
    pub snippet: &'a str,
    // body before / after the change: lines, without empty ones around (matching::body_lines())
    pub old: &'a [String],
    pub new: &'a [String],
    pub threshold: usize,
    // true: the snippet was deleted - `old` is removed from the md file, `new` is not used (see the top comment)
    pub remove: bool,
    // true: only checks, nothing is written
    pub dryrun: bool,
    // where the diff of a real replace is kept ("diffs" of the report), None: not kept
    pub diffs_dir: Option<&'a Path>,
}

// what happened (dryrun: what would happen) with one md file
pub struct Outcome {
    pub project: String,
    pub project_dir_abs: String,
    pub md_file: String,
    pub md_file_abs: String,
    pub exists: bool,
    pub writable: bool,
    // "replaced" | "already" | "not_found" | "not_in_sync" | "error"
    pub result: &'static str,
    pub similarity: Option<usize>,
    // lines of the md file (1-based, inclusive): replaced ones, or where the new body already is
    pub start: Option<usize>,
    pub end: Option<usize>,
    pub diff: Option<String>,
    // why the project is not in sync ("not_in_sync")
    pub missing: Vec<String>,
    pub extra: Vec<String>,
    pub conflicts: Vec<String>,
    pub error: Option<String>,
    /**
     * The check which stopped the update, None when the md file has / will have the new body. In the order they
     * are made - the ones before it passed, the ones after it were not made:
     *   "registered" project exists, md file is in its md_files and lists the snippet
     *   "directory"  directory of the project exists (it doesn't: the repository is not cloned there)
     *   "git"        that directory is a git repository whose remote "origin" is the repository of the project
     *   "exists"     the md file exists and can be read
     *   "writable"   md file can be written
     *   "in_sync"    project is in sync
     *   "found"      old body found with similarity >= threshold
     *   "write"      (real run only) writing of the md file failed
     */
    pub failed: Option<&'static str>,
    // url of the remote "origin" of the directory of the project, as git gives it. None: not asked (an earlier
    // check failed) / not a git repository / no such remote
    pub git_remote: Option<String>,
}

impl Outcome {
    // the md file has the new body now (dryrun: will have it): nothing is left to do for update.sh
    pub fn ok(&self) -> bool {
        self.result == "replaced" || self.result == "already"
    }

    // fields of the json object, without the brackets
    pub fn fields(&self) -> String {
        format!(
            "\"project\":{},\"project_dir_abs\":{},\"md_file\":{},\"md_file_abs\":{},\"exists\":{},\"writable\":{},\"result\":{},\"similarity\":{},\"start\":{},\"end\":{},\"diff\":{},\"missing\":{},\"extra\":{},\"conflicts\":{},\"in_update_sh\":{},\"failed\":{},\"git_remote\":{},\"error\":{}",
            json::string(&self.project),
            json::string(&self.project_dir_abs),
            json::string(&self.md_file),
            json::string(&self.md_file_abs),
            self.exists,
            self.writable,
            json::string(self.result),
            json::number(self.similarity),
            json::number(self.start),
            json::number(self.end),
            json::optional_string(&self.diff),
            json::string_list(&self.missing),
            json::string_list(&self.extra),
            json::string_list(&self.conflicts),
            !self.ok(),
            match self.failed {
                Some(check) => json::string(check),
                None => "null".to_string(),
            },
            json::optional_string(&self.git_remote),
            json::optional_string(&self.error),
        )
    }

    pub fn json(&self) -> String {
        format!("{{{}}}", self.fields())
    }
}

// similarity_threshold_percentage of config.json (read again on every call), 500 when it is not there
pub fn threshold() -> Result<usize, Failure> {
    let config = config::load().map_err(|message| fail(500, &message))?;

    config.similarity_threshold_percentage.ok_or_else(|| {
        fail(
            500,
            "'similarity_threshold_percentage' is missing in config.json (integer 0-100 is required to update md files)",
        )
    })
}

// a snippet with the given body, only for matching (no metadata, no words for the search)
fn variant(path: &str, body: &[String]) -> Snippet {
    Snippet {
        path: path.to_string(),
        meta: Meta {
            description: None,
            created: None,
            tags: Vec::new(),
            entries: Vec::new(),
        },
        body: body.to_vec(),
        description_words: Vec::new(),
        body_words: Vec::new(),
        path_words: Vec::new(),
    }
}

// the same lines, whitespace at the end of a line doesn't count
fn same_line(a: &str, b: &str) -> bool {
    a.trim_end() == b.trim_end()
}

// first place where all lines of `needle` are in `md` one after another: (first, last) line, 1-based, inclusive
pub(crate) fn find_lines(md: &[&str], needle: &[String]) -> Option<(usize, usize)> {
    if needle.is_empty() || needle.len() > md.len() {
        return None;
    }

    (0..=md.len() - needle.len())
        .find(|start| needle.iter().enumerate().all(|(i, line)| same_line(md[start + i], line)))
        .map(|start| (start + 1, start + needle.len()))
}

// where the changed snippet is in an md file
enum Found {
    // the new body is there: lines
    Already(usize, usize),
    // the old body is there: similarity and its lines - to be replaced
    Replace(usize, usize, usize),
    // neither: the best similarity of the old body
    NotFound(usize),
}

/**
 * Which body of the changed snippet the md file has. This is what makes a repeated real run safe:
 *
 *   new body found (exact lines)          -> Already
 *   ... but the old one too, at the same place, and it is the longer one -> Replace
 *       (lines were removed at the end: the new body is a part of the old one, so it is "there" before the replace)
 *   old body found (exact, or similarity >= threshold) -> Replace
 *   (lines added at the end: after the replace the old body is still a part of the new one - the new one is found
 *    first, so nothing is replaced again and the added lines are not duplicated)
 */
fn locate(content: &str, old: &[String], new: &[String], threshold: usize) -> Found {
    let md_lines: Vec<&str> = content.lines().collect();

    if content.trim().is_empty() || old.is_empty() || new.is_empty() {
        return Found::NotFound(0);
    }

    let overlap = |a: (usize, usize), b: (usize, usize)| a.0 <= b.1 && b.0 <= a.1;

    let old_at = find_lines(&md_lines, old);

    if let Some(new_at) = find_lines(&md_lines, new) {
        return match old_at {
            // both found at the same place: the longer one is what the md file has
            Some(old_at) if old.len() > new.len() && overlap(old_at, new_at) => Found::Replace(100, old_at.0, old_at.1),
            _ => Found::Already(new_at.0, new_at.1),
        };
    }

    if let Some(old_at) = old_at {
        return Found::Replace(100, old_at.0, old_at.1);
    }

    locate_fuzzy(&md_lines, old, threshold)
}

// the old body by the algorithm of cmd "match" (not exact): Replace when similar enough, otherwise NotFound
fn locate_fuzzy(md_lines: &[&str], old: &[String], threshold: usize) -> Found {
    let md_joined = md_lines.join("\n");
    let md_chars: Vec<Vec<char>> = md_lines.iter().map(|l| l.trim_end().chars().collect()).collect();

    match matching::find_match(old, &md_joined, &md_chars, &mut matching::LineCosts::new()) {
        (similarity, Some((start, end))) if similarity >= threshold => Found::Replace(similarity, start, end),
        (similarity, _) => Found::NotFound(similarity),
    }
}

// remove mode: where the body of the deleted snippet is. Replace = lines to remove, NotFound = it is not there
fn locate_remove(content: &str, old: &[String], threshold: usize) -> Found {
    let md_lines: Vec<&str> = content.lines().collect();

    if content.trim().is_empty() || old.is_empty() {
        return Found::NotFound(0);
    }

    match find_lines(&md_lines, old) {
        Some((start, end)) => Found::Replace(100, start, end),
        None => locate_fuzzy(&md_lines, old, threshold),
    }
}

// what is wrong with the project of the md file, everything empty / None = in sync
struct Sync {
    missing: Vec<String>,
    extra: Vec<String>,
    conflicts: Vec<String>,
    error: Option<String>,
}

fn add(list: &mut Vec<String>, path: String) {
    if !list.contains(&path) {
        list.push(path);
    }
}

/**
 * Is the project in sync - every md file of it against its "snippets" (projects::md_sync(), the rule of cmd
 * "projects"), with the library as it was before the change: the changed snippet is taken with the body the md
 * file has right now (new when it was already updated, old otherwise). So a project stays in sync while its md
 * files are updated one after another, also when the change is big.
 *
 * Not counted: the changed snippet missing in the md file of the request - that is the job of locate(), which
 * answers "not_found" with the best similarity.
 */
fn project_sync(projects: &Projects, project: &Project, library: &[&Snippet], request: &Request) -> Sync {
    let mut sync = Sync {
        missing: Vec::new(),
        extra: Vec::new(),
        conflicts: Vec::new(),
        error: None,
    };

    let project_dir = projects.project_dir_abs(project);

    // costs of pairs of lines shared by all md files of the project (matching::LineCosts)
    let mut costs = matching::LineCosts::new();

    for row in &project.md_files {
        let abs = project_dir.join(&row.md_file);

        let content = match fs::read_to_string(&abs) {
            Ok(content) => content,
            // not on the disk = empty md file: everything it lists is missing
            Err(e) if e.kind() == ErrorKind::NotFound => String::new(),
            Err(e) => {
                sync.error = Some(format!("md file can't be read: {} ({})", abs.display(), e));

                continue;
            }
        };

        let mut snippets: Vec<&Snippet> = library.iter().filter(|s| s.path != request.snippet).copied().collect();

        let mut listed: Vec<String> = row.snippets.clone();

        let changed;

        if request.remove {
            /*
             * The deleted snippet is judged by what the md file has, not by "snippets" of the project (the delete
             * takes it off those lists): body still there - it is a listed snippet of that md file, body gone
             * (removed already) - the snippet doesn't exist for that md file at all.
             */
            listed.retain(|path| path != request.snippet);

            if let Found::Replace(_, _, _) = locate_remove(&content, request.old, request.threshold) {
                changed = variant(request.snippet, request.old);

                snippets.push(&changed);

                listed.push(request.snippet.to_string());
            }
        } else {
            let body = match locate(&content, request.old, request.new, request.threshold) {
                Found::Already(_, _) => request.new,
                _ => request.old,
            };

            changed = variant(request.snippet, body);

            snippets.push(&changed);
        }

        let found = projects::md_sync(&snippets, &content, &listed, request.threshold, &mut costs);

        for path in found.missing {
            if row.md_file == request.md_file && path == request.snippet {
                continue;
            }

            add(&mut sync.missing, path);
        }

        for path in found.extra {
            add(&mut sync.extra, path);
        }

        for path in found.conflicts {
            add(&mut sync.conflicts, path);
        }
    }

    sync
}

// unified diff of one replaced block: lines start - end of the md file replaced with the new body.
// Empty `new` (remove mode): a pure deletion, by the rules of the format it is "after line start - 1" of the new file
fn diff(md_lines: &[&str], start: usize, end: usize, new: &[String]) -> String {
    let new_start = if new.is_empty() { start - 1 } else { start };

    let mut lines: Vec<String> = vec![format!("@@ -{},{} +{},{} @@", start, end - start + 1, new_start, new.len())];

    for line in &md_lines[start - 1..end] {
        lines.push(format!("-{}", line));
    }

    for line in new {
        lines.push(format!("+{}", line));
    }

    lines.join("\n")
}

/**
 * Content of the md file with lines start - end (1-based, inclusive) replaced by the new body.
 * Works on bytes of the original text, so everything outside of the replaced lines stays as it was.
 * The new lines get the line ending the md file uses.
 */
fn replace_lines(content: &str, start: usize, end: usize, new: &[String]) -> String {
    let eol = if content.contains("\r\n") { "\r\n" } else { "\n" };

    let mut offset = 0;
    let mut from = 0;
    let mut to = content.len();

    for (index, raw) in content.split_inclusive('\n').enumerate() {
        if index + 1 == start {
            from = offset;
        }

        if index + 1 == end {
            let line = raw.strip_suffix('\n').unwrap_or(raw);
            let line = line.strip_suffix('\r').unwrap_or(line);

            to = offset + line.len();
        }

        offset += raw.len();
    }

    format!("{}{}{}", &content[..from], new.join(eol), &content[to..])
}

/**
 * Remove mode: lines of the md file which go away with the snippet standing in lines start - end (1-based,
 * inclusive) - the snippet and one of the empty lines around it, so no double empty line (and no empty line at the
 * end of the file) is left behind:
 *
 *   empty line (or the beginning of the file) above and an empty line below -> the one below goes too
 *   snippet at the very end of the file, empty line above                   -> the one above goes too
 */
pub(crate) fn removal_range(md_lines: &[&str], start: usize, end: usize) -> (usize, usize) {
    let blank = |line: usize| md_lines.get(line - 1).is_some_and(|text| text.trim().is_empty());

    let above = start == 1 || blank(start - 1);

    if above && end < md_lines.len() && blank(end + 1) {
        (start, end + 1)
    } else if end >= md_lines.len() && start > 1 && blank(start - 1) {
        (start - 1, end)
    } else {
        (start, end)
    }
}

// content of the md file without lines start - end (1-based, inclusive), the rest stays byte for byte
pub(crate) fn remove_lines(content: &str, start: usize, end: usize) -> String {
    content
        .split_inclusive('\n')
        .enumerate()
        .filter(|(index, _)| index + 1 < start || index + 1 > end)
        .map(|(_, raw)| raw)
        .collect()
}

// the whole file at once: temporary file next to it + rename, permissions of the original kept
pub(crate) fn write_whole(path: &Path, content: &str) -> Result<(), String> {
    // a symlink stays a symlink: what it points to is replaced
    let target = fs::canonicalize(path).map_err(|e| format!("md file can't be resolved: {} ({})", path.display(), e))?;

    let name = target.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();

    let tmp = target.with_file_name(format!(".{}.agents_md.{}.tmp", name, process::id()));

    let written = fs::write(&tmp, content)
        .and_then(|_| match fs::metadata(&target) {
            Ok(metadata) => fs::set_permissions(&tmp, metadata.permissions()),
            Err(_) => Ok(()),
        })
        .and_then(|_| fs::rename(&tmp, &target));

    written.map_err(|e| {
        let _ = fs::remove_file(&tmp);

        format!("md file can't be written: {} ({})", target.display(), e)
    })
}

/**
 * One md file of one project: all the checks and (not dryrun) the replace. See the top comment.
 * `library`: valid snippets of the library as they are now - the changed one is taken from the request.
 */
pub fn update_md_file(projects: &Projects, library: &[&Snippet], request: &Request) -> Outcome {
    let mut outcome = Outcome {
        project: request.project.to_string(),
        project_dir_abs: String::new(),
        md_file: request.md_file.to_string(),
        md_file_abs: String::new(),
        exists: false,
        writable: false,
        result: "error",
        similarity: None,
        start: None,
        end: None,
        diff: None,
        missing: Vec::new(),
        extra: Vec::new(),
        conflicts: Vec::new(),
        error: None,
        failed: Some("registered"),
        git_remote: None,
    };

    // ---- 1. is it registered, is it there

    let project = match projects.get(request.project) {
        Some(Ok(project)) => project,
        Some(Err(message)) => {
            outcome.error = Some(message.clone());

            return outcome;
        }
        None => {
            outcome.error = Some(format!(
                "project >{}< doesn't exist: no {}.json in AGENTS_MD_STORAGE/projects",
                request.project, request.project
            ));

            return outcome;
        }
    };

    let project_dir = projects.project_dir_abs(project);

    let abs = project_dir.join(request.md_file);

    outcome.project_dir_abs = project_dir.to_string_lossy().into_owned();
    outcome.md_file_abs = abs.to_string_lossy().into_owned();

    let row = match project.md_files.iter().find(|row| row.md_file == request.md_file) {
        Some(row) => row,
        None => {
            outcome.error = Some(format!(
                "project >{}< has no md file >{}< in its md_files",
                request.project, request.md_file
            ));

            return outcome;
        }
    };

    // remove mode: the delete takes the snippet off "snippets" of projects, update.sh of its report runs after that
    if !request.remove && !row.snippets.iter().any(|s| s == request.snippet) {
        outcome.error = Some(format!(
            "md file >{}< of project >{}< doesn't list snippet >{}< in its snippets",
            request.md_file, request.project, request.snippet
        ));

        return outcome;
    }

    if request.old.is_empty() || (!request.remove && request.new.is_empty()) {
        outcome.error = Some("old and new body of the snippet can't be empty".to_string());

        return outcome;
    }

    outcome.failed = Some("directory");

    if !project_dir.is_dir() {
        outcome.error = Some(format!("directory of the project doesn't exist: {}", project_dir.display()));

        return outcome;
    }

    // the directory is there - but is it this repository? Another one cloned / moved there must not be touched
    outcome.failed = Some("git");

    outcome.git_remote = git_origin(&project_dir);

    let same = outcome
        .git_remote
        .as_deref()
        .is_some_and(|remote| repository_id(remote) == repository_id(request.project));

    if !same {
        outcome.error = Some(match &outcome.git_remote {
            Some(remote) => format!(
                "directory {} is another git repository: its remote origin is {}, expected the repository of project {}",
                project_dir.display(),
                remote,
                request.project
            ),
            None => format!(
                "directory {} is not a git repository with a remote origin (expected the repository of project {})",
                project_dir.display(),
                request.project
            ),
        });

        return outcome;
    }

    outcome.failed = Some("exists");

    let content = match fs::read_to_string(&abs) {
        Ok(content) => content,
        Err(e) if e.kind() == ErrorKind::NotFound => {
            outcome.error = Some(format!("md file doesn't exist: {}", abs.display()));

            return outcome;
        }
        Err(e) => {
            outcome.exists = true;
            outcome.error = Some(format!("md file can't be read: {} ({})", abs.display(), e));

            return outcome;
        }
    };

    outcome.exists = true;

    // the file itself and its directory (the temporary file is created there) - asked, not tried
    outcome.writable = can_write(&abs) && abs.parent().is_some_and(can_write);

    if !outcome.writable {
        outcome.failed = Some("writable");
        outcome.error = Some(format!("md file can't be written (no permission): {}", abs.display()));

        return outcome;
    }

    // ---- 2. only projects in sync are touched

    let sync = project_sync(projects, project, library, request);

    if sync.error.is_some() || !sync.missing.is_empty() || !sync.extra.is_empty() || !sync.conflicts.is_empty() {
        outcome.result = "not_in_sync";
        outcome.failed = Some("in_sync");
        outcome.missing = sync.missing;
        outcome.extra = sync.extra;
        outcome.conflicts = sync.conflicts;
        outcome.error = sync.error;

        return outcome;
    }

    // ---- 3. already there / 4. replace

    let located = if request.remove {
        locate_remove(&content, request.old, request.threshold)
    } else {
        locate(&content, request.old, request.new, request.threshold)
    };

    let (similarity, start, end) = match located {
        // remove mode: the body is not in the md file - nothing to remove
        Found::NotFound(similarity) if request.remove => {
            outcome.result = "already";
            outcome.failed = None;
            outcome.similarity = Some(similarity);

            return outcome;
        }
        Found::Already(start, end) => {
            outcome.result = "already";
            outcome.failed = None;
            outcome.similarity = Some(100);
            outcome.start = Some(start);
            outcome.end = Some(end);

            return outcome;
        }
        Found::NotFound(similarity) => {
            outcome.result = "not_found";
            outcome.failed = Some("found");
            outcome.similarity = Some(similarity);

            return outcome;
        }
        Found::Replace(similarity, start, end) => (similarity, start, end),
    };

    let md_lines: Vec<&str> = content.lines().collect();

    // remove mode: what really goes away - the snippet with an empty line next to it (removal_range())
    let (cut_start, cut_end) = if request.remove {
        removal_range(&md_lines, start, end)
    } else {
        (start, end)
    };

    let diff = diff(&md_lines, cut_start, cut_end, if request.remove { &[] } else { request.new });

    outcome.similarity = Some(similarity);
    outcome.start = Some(start);
    outcome.end = Some(end);
    outcome.diff = Some(diff.clone());

    if request.dryrun {
        outcome.result = "replaced";
        outcome.failed = None;

        return outcome;
    }

    let updated = if request.remove {
        remove_lines(&content, cut_start, cut_end)
    } else {
        replace_lines(&content, start, end, request.new)
    };

    if let Err(message) = write_whole(&abs, &updated) {
        log(&format!("error: {}", message));

        outcome.failed = Some("write");
        outcome.error = Some(message);

        return outcome;
    }

    outcome.result = "replaced";
    outcome.failed = None;

    log(&format!(
        "md file {} updated: snippet {} {} at lines {}-{} ({}%)",
        abs.display(),
        request.snippet,
        if request.remove { "removed" } else { "replaced" },
        start,
        end,
        similarity
    ));

    // what was replaced is kept: the only copy when the md file had changes which were not committed
    if let Some(diffs_dir) = request.diffs_dir {
        let name = format!("{}__{}.diff", request.project, request.md_file.replace('/', "__"));

        let kept = fs::create_dir_all(diffs_dir).and_then(|_| {
            fs::write(
                diffs_dir.join(&name),
                format!("--- {}\n+++ {}\n{}\n", abs.display(), abs.display(), diff),
            )
        });

        if let Err(e) = kept {
            log(&format!("error: diff can't be written: {}/{} ({})", diffs_dir.display(), name, e));
        }
    }

    outcome
}

/**
 * Url of the remote "origin" of the git repository in `dir` (`git -C dir remote get-url origin`).
 * None: git is not installed, `dir` is not a git repository, it has no remote "origin".
 * Read only - nothing of the repository is changed.
 */
pub(crate) fn git_origin(dir: &Path) -> Option<String> {
    let output = process::Command::new("git")
        .arg("-C")
        .arg(dir)
        .args(["remote", "get-url", "origin"])
        .stdin(process::Stdio::null())
        .stderr(process::Stdio::null())
        .output()
        .ok()?;

    if !output.status.success() {
        return None;
    }

    let url = String::from_utf8_lossy(&output.stdout).trim().to_string();

    if url.is_empty() {
        None
    } else {
        Some(url)
    }
}

/**
 * One form for everything which names a git repository, to compare a remote url with the name of a project
 * (the name of a project is the normalised git url of its repository, ../../lib/projectName.ts):
 *
 *   repository_id("git@github.com:stopsopa/play-app.git")       -> "github.com/stopsopa/play-app"
 *   repository_id("https://github.com/stopsopa/play-app.git")   -> "github.com/stopsopa/play-app"
 *   repository_id("ssh://git@github.com/stopsopa/play-app")     -> "github.com/stopsopa/play-app"
 *   repository_id("github.com:stopsopa__play-app.git")          -> "github.com/stopsopa/play-app"   (name of a project)
 *   repository_id("git@github.com:stopsopa/__claude.git")       -> "github.com/stopsopa/__claude"
 *   repository_id("github.com:stopsopa__~~claude.git")          -> "github.com/stopsopa/__claude"   (name of a project)
 *
 * Lowercase, no protocol, no user, no ".git", no "/" at the end, ":" after the host.
 * Only a name of a project (recognised by having no "/" at all) is decoded: "__" -> "/", then "~" -> "_"
 * (the way back of ../../lib/projectName.ts). A real url keeps its "__" - it is part of the name of the repository.
 */
pub(crate) fn repository_id(url: &str) -> String {
    let is_project_name = !url.contains('/');

    let mut id = url.trim().to_lowercase();

    if let Some(index) = id.find("://") {
        id = id[index + 3..].to_string();
    }

    // "git@" (or any user) in front of the host
    if let Some(index) = id.find('@') {
        if !id[..index].contains('/') {
            id = id[index + 1..].to_string();
        }
    }

    let id = id.trim_end_matches('/');

    let id = id.strip_suffix(".git").unwrap_or(id);

    let id = id.replacen(':', "/", 1);

    if is_project_name {
        id.replace("__", "/").replace('~', "_")
    } else {
        id
    }
}

// (project, md file) of every md file of every valid project which lists one of the given paths of a snippet
pub fn targets(projects: &Projects, paths: &[&str]) -> Vec<(String, String)> {
    let mut found: Vec<(String, String)> = Vec::new();

    for (name, entry) in projects.all() {
        if let Ok(project) = entry {
            for row in &project.md_files {
                if row.snippets.iter().any(|s| paths.contains(&s.as_str())) {
                    found.push((name.clone(), row.md_file.clone()));
                }
            }
        }
    }

    found
}

// "2026-12-13 10:15:02" + "css/nesting.md" -> "2026-12-13_10-15-02_css__nesting"
pub fn report_dir_name(now: &str, snippet: &str) -> String {
    format!(
        "{}_{}",
        now.replace(' ', "_").replace(':', "-"),
        snippet.strip_suffix(".md").unwrap_or(snippet).replace('/', "__")
    )
}

// old.md and new.md of a report: bodies only (no metadata section), the directory is created.
// `new` None: report of a deleted snippet - there is no new body, only old.md
pub fn write_bodies(dir: &Path, old: &[String], new: Option<&[String]>) -> Result<(), String> {
    fs::create_dir_all(dir)
        .and_then(|_| fs::write(dir.join("old.md"), format!("{}\n", old.join("\n"))))
        .and_then(|_| match new {
            Some(new) => fs::write(dir.join("new.md"), format!("{}\n", new.join("\n"))),
            None => Ok(()),
        })
        .map_err(|e| format!("report can't be written: {} ({})", dir.display(), e))
}

/**
 * Directory of the tool (pages/ai/xx/agents_md): cli/matcher.sh (called by update.sh) and templates/ are there.
 * The binary is [agents_md]/matcher/target/release/matcher, so it is 3 directories up. Binary somewhere else
 * (tests with env var MATCHER): relative to the working directory of the process, which is the root of the repository.
 */
fn agents_md_dir() -> PathBuf {
    let from_binary = env::current_exe()
        .ok()
        .and_then(|exe| fs::canonicalize(exe).ok())
        .and_then(|exe| exe.ancestors().nth(4).map(|dir| dir.to_path_buf()))
        .filter(|dir| dir.join("cli").join("matcher.sh").is_file());

    match from_binary {
        Some(dir) => dir,
        None => env::current_dir().unwrap_or_default().join("pages/ai/xx/agents_md"),
    }
}

/**
 * update.sh of a report - the way to finish what the save could not do. Rendered from the template
 * [agents_md]/templates/update_sh.tpl (render.rs, ../../TEMPLATE_ENGINE.md): the script itself is a text file read
 * on every render, changing it needs no recompilation. Here only the data for it:
 *
 *   { "matcher": "/abs/cli/matcher.sh", "snippet": "css/nesting.md", "when": "2026-12-13 10:15:02",
 *     "deleted": false,
 *     "md_files": [{ "project", "md_file", "md_file_abs", "result", "similarity", "error" }] }
 *
 * `remove`: report of a deleted snippet ("deleted" of the data) - calls of matcher with --remove instead of --new.
 * "md_files": only md files which were NOT updated by the save (project not cloned here, not in sync ...), one
 * "update" call each. Md files the save has updated itself (or which already had the new body) are not passed:
 * they are done, and they must not be touched again by this report. Reports are replayed later, in order, to
 * bring projects which were not here to the latest state - and by then such an md file has a newer version of
 * the snippet. A call would find that newer text "similar enough" to old.md and put this report's (older) body
 * back: every replayed report would rewrite an md file which was fine all the time.
 */
pub fn write_update_sh(dir: &Path, snippet: &str, when: &str, outcomes: &[Outcome], remove: bool) -> Result<(), String> {
    let md_files: Vec<json::Json> = outcomes
        .iter()
        .filter(|outcome| !outcome.ok())
        .map(|outcome| {
            json::json!({
                "project": outcome.project,
                "md_file": outcome.md_file,
                "md_file_abs": outcome.md_file_abs,
                "result": outcome.result,
                "similarity": outcome.similarity,
                "error": outcome.error,
            })
        })
        .collect();

    let data = json::json!({
        "matcher": agents_md_dir().join("cli").join("matcher.sh").to_string_lossy(),
        "snippet": snippet,
        "when": when,
        "deleted": remove,
        "md_files": md_files,
    });

    let template = agents_md_dir().join("templates").join("update_sh.tpl");

    let content = render::render_file(&template, &data).map_err(|e| format!("update.sh can't be generated: {}", e))?;

    fs::write(dir.join("update.sh"), content).map_err(|e| format!("update.sh can't be written: {} ({})", dir.display(), e))
}
