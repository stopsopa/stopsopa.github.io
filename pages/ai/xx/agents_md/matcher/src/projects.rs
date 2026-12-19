/*
 * Projects: all *.json files of AGENTS_MD_STORAGE/projects (top level only) parsed and kept in memory, plus cmd
 * "projects" - for every md file of every project: is it in sync with its "snippets" list?
 * Full spec: MATCHER.md "Projects".
 *
 * Why in memory: the list of projects is iterated as a whole (which projects list a given snippet, which are
 * out of sync) - without reading every json file again on every request.
 *
 * Json files are written by express (../../express/lib/projectFile.ts). The state follows the
 * disk through the watcher (watcher.rs -> sync_path()) and cmd "sync" (-> sync_all()).
 * DELETED PROJECTS: "delete" of a project never removes its json file, it only gets "deleted": true (cmd
 * "project_delete", write()). Such a file is skipped here - not kept in memory, so no command knows the project.
 * Its "snippets" lists stay in the file: cmd "project_restore" takes the flag off and the project is back as it was.
 * Why: the md files can be filled again from those lists. Consequence: snippets renamed / deleted in the library in
 * the meantime are not followed in a deleted project.
 *
 * Places where matcher writes a json file: those two, list_snippet(), and rename_snippet() - a snippet was moved / renamed
 * (cmd "update" with "new_file", crud.rs), its path is replaced in "snippets" of every project which lists it,
 * in memory and in the json file.
 *
 *   {
 *     "project_dir": "SPECIAL_web/SPECIAL_web",          // relative to AGENTS_MD_WORKDIR or absolute
 *     "md_files": [{ "md_file": "AGENTS.md", "snippets": ["css/nesting.md"] }],
 *     "open_command": "code --goto \"$ABSOLUTE_PATH_TO_FILE:$LINE:$COLUMN\""   // optional, only kept (see Project)
 *   }
 *
 * In sync (one md file):
 *   matching = valid snippets of the library found in the md file: position found and
 *              similarity >= similarity_threshold_percentage of config.json (the same rule as "Matching snippets"
 *              of the UI, ../ui/MdFileSnippets.tsx)
 *   missing  = listed in "snippets", not matching (also a listed path which is not in the library)
 *   extra    = matching, not listed in "snippets" (should be added to the list or removed from the md file)
 *              - but NOT when its lines overlap the lines of a listed matching snippet: then it is only an
 *              alternative of the listed one (another version of the same text), ignored
 *   conflicts = listed + matching, and its lines overlap the lines of another listed + matching snippet
 *              (two snippets claim the same text: only one of them can stay on the list)
 *   stale    = listed + matching, but not exactly the body of the snippet (similarity below 100): the snippet was
 *              changed in the library or its text was edited in the md file. Only cmd "projects" / "project"
 *              (status()) - md_sync(), used to decide if a project can be updated (propagate.rs), doesn't count it:
 *              a stale snippet is exactly what an update is for
 *   in_sync  = no missing, no extra, no conflicts, no stale, md file could be read (not existing md file = empty file)
 *
 * Overlap = ranges of lines of two matches (similarity_start - similarity_end) share at least one line.
 * Nothing about it is stored: always derived from the matches and from "snippets".
 */

use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};

use crate::crud::{fail, Failure};
use crate::json::{self, Json, Kind};
use crate::log;
use crate::matching;
use crate::snippet::Snippet;

pub struct MdFile {
    pub md_file: String,
    pub snippets: Vec<String>,
}

pub struct Project {
    pub project_dir: String,
    pub md_files: Vec<MdFile>,
    // command which opens a file of the project in an IDE (../../express/lib/openCommand.ts). Not used by matcher,
    // kept only to write it back when the json file is rewritten (rename_snippet()). None: not in the file
    pub open_command: Option<String>,
    // "deleted": true in the json file (top comment "DELETED PROJECTS"). Always false for projects kept in memory
    pub deleted: bool,
}

pub struct Projects {
    // canonical path of AGENTS_MD_STORAGE/projects, None when the env var was not set: nothing is tracked
    pub dir: Option<PathBuf>,
    // base of relative "project_dir" (AGENTS_MD_WORKDIR, cwd of the process when not set)
    pub workdir: PathBuf,
    // key = name of the project (file name without .json), sorted
    entries: BTreeMap<String, Result<Project, String>>,
    // raw content of every file - to tell a real change from the same file seen twice
    raw: BTreeMap<String, String>,
}

// "md_files[].md_file": relative, ends with .md, no empty / "." / ".." segment (the same rules as express)
fn valid_md_file(md_file: &str) -> bool {
    md_file.ends_with(".md")
        && !md_file.starts_with('/')
        && !md_file.contains('\\')
        && !md_file.split('/').any(|s| s.is_empty() || s == "." || s == "..")
}

// content of a json file -> Project, Err with the reason
fn parse(content: &str) -> Result<Project, String> {
    let data = json::parse(content).map_err(|e| format!("is not a valid json ({})", e))?;

    let project_dir = match data.get("project_dir").and_then(|v| v.as_str()).map(|s| s.trim()) {
        Some(dir) if !dir.is_empty() => dir.to_string(),
        _ => return Err("'project_dir' is required".to_string()),
    };

    let mut project = Project {
        project_dir,
        md_files: Vec::new(),
        open_command: data.get("open_command").and_then(|v| v.as_str()).map(|s| s.to_string()),
        deleted: data.get("deleted").and_then(|v| v.as_bool()).unwrap_or(false),
    };

    let rows = match data.get("md_files") {
        None | Some(Json::Null) => return Ok(project),
        Some(Json::Array(rows)) => rows,
        Some(other) => return Err(format!("'md_files' has to be an array, got {}", other.kind())),
    };

    for row in rows {
        let md_file = row.get("md_file").and_then(|v| v.as_str()).unwrap_or("").trim().to_string();

        if !valid_md_file(&md_file) {
            return Err(format!("'md_files[].md_file' >{}< has to be a relative path of an .md file", md_file));
        }

        let snippets = match row.get("snippets") {
            None | Some(Json::Null) => Vec::new(),
            Some(Json::Array(items)) => {
                let mut list = Vec::new();

                for item in items {
                    match item.as_str() {
                        Some(s) => list.push(s.trim().to_string()),
                        None => return Err(format!("'md_files[].snippets' of >{}< has to be an array of strings", md_file)),
                    }
                }

                list
            }
            Some(_) => return Err(format!("'md_files[].snippets' of >{}< has to be an array of strings", md_file)),
        };

        project.md_files.push(MdFile { md_file, snippets });
    }

    Ok(project)
}

/**
 * Project -> content of its json file, exactly the form express writes (JSON.stringify(data, null, 2) + "\n",
 * ../../express/lib/projectFile.ts writeProject()), so a file rewritten here gives no noise in git diff.
 */
fn encode(project: &Project) -> String {
    let md_files: Vec<Json> = project
        .md_files
        .iter()
        .map(|row| json::json!({ "md_file": row.md_file, "snippets": row.snippets }))
        .collect();

    let mut data = json::json!({ "project_dir": project.project_dir, "md_files": md_files });

    // the same place express gives it: after "md_files", only when the file had it
    if let Some(open_command) = &project.open_command {
        data["open_command"] = Json::from(open_command.as_str());
    }

    // only a deleted project has the key at all
    if project.deleted {
        data["deleted"] = Json::from(true);
    }

    format!("{}\n", json::pretty(&data))
}

// what is wrong with one md file compared to its "snippets" list (top comment "In sync"), all empty = in sync
pub struct MdSync {
    pub missing: Vec<String>,
    pub extra: Vec<String>,
    pub conflicts: Vec<String>,
}

/**
 * One md file against its "snippets" list - the rule of "in sync" from the top comment, in one place:
 * used by status() (cmd "projects") and by propagate.rs (only projects in sync are touched).
 *
 *   md_sync(&state.snippets(), &content_of_md_file, &row.snippets, 77, &mut costs)
 *     -> MdSync { missing: ["css/a.md"], extra: [], conflicts: [] }
 *
 * Empty content (also an md file which is not on the disk): nothing matches, everything listed is missing.
 *
 * costs: memo of costs of pairs of lines (matching::LineCosts), one for all md files of a request
 */
pub fn md_sync(
    snippets: &[&Snippet],
    content: &str,
    listed: &[String],
    threshold: usize,
    costs: &mut matching::LineCosts,
) -> MdSync {
    // matching snippets with the lines of their match, sorted by path (as "snippets" are)
    let found: Vec<(String, (usize, usize))> = if content.trim().is_empty() {
        Vec::new()
    } else {
        matching::matching_ranges(snippets, content, threshold, costs)
    };

    let matching: BTreeSet<String> = found.iter().map(|(path, _)| path.clone()).collect();

    let listed: BTreeSet<String> = listed.iter().filter(|s| !s.is_empty()).cloned().collect();

    let missing: Vec<String> = listed.difference(&matching).cloned().collect();

    // listed and found in the md file: the ones which "own" their lines
    let chosen: Vec<&(String, (usize, usize))> = found.iter().filter(|(path, _)| listed.contains(path)).collect();

    // two ranges of lines (inclusive) share at least one line
    let overlap = |a: (usize, usize), b: (usize, usize)| a.0 <= b.1 && b.0 <= a.1;

    // not listed, and no listed snippet covers (any of) its lines
    let extra: Vec<String> = found
        .iter()
        .filter(|(path, range)| !listed.contains(path) && !chosen.iter().any(|c| overlap(c.1, *range)))
        .map(|(path, _)| path.clone())
        .collect();

    // listed ones which overlap each other
    let conflicts: Vec<String> = chosen
        .iter()
        .filter(|a| chosen.iter().any(|b| a.0 != b.0 && overlap(a.1, b.1)))
        .map(|(path, _)| path.clone())
        .collect();

    MdSync {
        missing,
        extra,
        conflicts,
    }
}

impl Projects {
    // one project by its name (file name without .json). Err = invalid json file (message)
    pub fn get(&self, name: &str) -> Option<&Result<Project, String>> {
        self.entries.get(name)
    }

    // absolute directory of a project: absolute "project_dir" replaces workdir (the same as path.resolve() of express)
    pub fn project_dir_abs(&self, project: &Project) -> PathBuf {
        self.workdir.join(&project.project_dir)
    }

    /**
     * A snippet was moved / renamed in the library (cmd "update" with "new_file"): its path is replaced in
     * "snippets" of every md file of every project which lists it - in memory AND in the json file of the project.
     *
     *   let done = projects.rename_snippet("css/old.md", "css/new.md");
     *   // [("github.com:a__b.git", None), ("github.com:c__d.git", Some("can't write ...: permission denied"))]
     *
     * For every project (valid json file) in memory:
     *   1. read again from the disk (refresh()): what is rewritten is the file as it is now, not an old copy
     *   2. no "snippets" with `old`: untouched, not in the result
     *   3. `old` replaced by `new` in its place. `new` already on the same list: `old` is only removed (no duplicate)
     *   4. json file written, then the memory replaced (also `raw`: the watcher seeing that write changes nothing)
     * Write failed: memory of that project stays as the disk is, the error is in the result (and in the log).
     * Returns one element per project which listed the snippet: (name, error of the write).
     */
    pub fn rename_snippet(&mut self, old: &str, new: &str) -> Vec<(String, Option<String>)> {
        self.replace_snippet(old, Some(new))
    }

    // A snippet was deleted: taken off "snippets" of every md file of every project. The same steps and result
    // as rename_snippet(), only nothing is put in its place.
    pub fn remove_snippet(&mut self, old: &str) -> Vec<(String, Option<String>)> {
        self.replace_snippet(old, None)
    }

    // rename_snippet() (`new` given) / remove_snippet() (None)
    fn replace_snippet(&mut self, old: &str, new: Option<&str>) -> Vec<(String, Option<String>)> {
        let mut done: Vec<(String, Option<String>)> = Vec::new();

        let dir = match &self.dir {
            Some(dir) => dir.clone(),
            None => return done,
        };

        let names: Vec<String> = self.entries.keys().cloned().collect();

        for name in names {
            self.refresh(&name);

            let project = match self.entries.get(&name) {
                Some(Ok(project)) if project.md_files.iter().any(|row| row.snippets.iter().any(|s| s == old)) => project,
                _ => continue,
            };

            let md_files: Vec<MdFile> = project
                .md_files
                .iter()
                .map(|row| {
                    let has_new = new.is_some_and(|new| row.snippets.iter().any(|s| s == new));

                    let mut snippets: Vec<String> = Vec::new();

                    for snippet in &row.snippets {
                        if snippet != old {
                            snippets.push(snippet.clone());
                        } else if let Some(new) = new {
                            if !has_new && !snippets.iter().any(|s| s == new) {
                                snippets.push(new.to_string());
                            }
                        }
                    }

                    MdFile {
                        md_file: row.md_file.clone(),
                        snippets,
                    }
                })
                .collect();

            let renamed = Project {
                project_dir: project.project_dir.clone(),
                md_files,
                open_command: project.open_command.clone(),
                deleted: false,
            };

            let content = encode(&renamed);

            match fs::write(dir.join(format!("{}.json", name)), &content) {
                Ok(_) => {
                    match new {
                        Some(new) => log(&format!("project >{}<: snippet {} renamed to {}", name, old, new)),
                        None => log(&format!("project >{}<: snippet {} removed from its lists (deleted)", name, old)),
                    }

                    self.raw.insert(name.clone(), content);
                    self.entries.insert(name.clone(), Ok(renamed));

                    done.push((name, None));
                }
                Err(e) => {
                    let message = format!("project >{}< - can't write json file ({})", name, e);

                    log(&format!("error: {}", message));

                    done.push((name, Some(message)));
                }
            }
        }

        done
    }

    /**
     * Snippet put on "snippets" of one md file of one project (cmd "add_snippet", add_snippet.rs) - in memory AND
     * in the json file, the same way as rename_snippet(): read again first, written whole, then the memory.
     *
     *   projects.list_snippet("github.com:a__b.git", "AGENTS.md", "css/a.md")
     *     -> Ok(true)  added and written
     *        Ok(false) it was on the list already: nothing written
     *        Err(..)   no such (valid) project / md file, the json file can't be written
     */
    pub fn list_snippet(&mut self, name: &str, md_file: &str, snippet: &str) -> Result<bool, String> {
        let dir = match &self.dir {
            Some(dir) => dir.clone(),
            None => return Err("env var AGENTS_MD_STORAGE was not set when the matcher process started".to_string()),
        };

        self.refresh(name);

        let project = match self.entries.get(name) {
            Some(Ok(project)) => project,
            Some(Err(message)) => return Err(message.clone()),
            None => return Err(format!("project >{}< doesn't exist", name)),
        };

        let row = match project.md_files.iter().find(|row| row.md_file == md_file) {
            Some(row) => row,
            None => return Err(format!("project >{}< has no md file >{}< in its md_files", name, md_file)),
        };

        if row.snippets.iter().any(|s| s == snippet) {
            return Ok(false);
        }

        let updated = Project {
            project_dir: project.project_dir.clone(),
            md_files: project
                .md_files
                .iter()
                .map(|row| {
                    let mut snippets = row.snippets.clone();

                    if row.md_file == md_file {
                        snippets.push(snippet.to_string());
                    }

                    MdFile {
                        md_file: row.md_file.clone(),
                        snippets,
                    }
                })
                .collect(),
            open_command: project.open_command.clone(),
            deleted: false,
        };

        let content = encode(&updated);

        fs::write(dir.join(format!("{}.json", name)), &content).map_err(|e| {
            let message = format!("project >{}< - can't write json file ({})", name, e);

            log(&format!("error: {}", message));

            message
        })?;

        log(&format!("project >{}<: snippet {} added to the list of {}", name, snippet, md_file));

        self.raw.insert(name.to_string(), content);
        self.entries.insert(name.to_string(), Ok(updated));

        Ok(true)
    }

    /**
     * In how many projects is every snippet used: path of the snippet -> number of projects (valid json files)
     * which list it in "snippets" of at least one of their md files. Only from json files kept in memory, nothing
     * is read from the disk. A snippet listed nowhere is not in the map. "projects" of every row of cmd "search".
     *
     *   projects.snippet_usage().get("css/a.md").copied().unwrap_or(0)
     */
    pub fn snippet_usage(&self) -> BTreeMap<String, usize> {
        let mut usage: BTreeMap<String, usize> = BTreeMap::new();

        for project in self.entries.values().flatten() {
            // a snippet listed by two md files of one project counts once
            let listed: BTreeSet<&String> = project.md_files.iter().flat_map(|row| row.snippets.iter()).collect();

            for path in listed {
                *usage.entry(path.clone()).or_insert(0) += 1;
            }
        }

        usage
    }

    /**
     * Snippet taken off "snippets" of one md file of one project (cmd "remove_snippet", remove_snippet.rs) - the
     * reverse of list_snippet(), the same way: read again first, written whole, then the memory.
     *
     *   projects.unlist_snippet("github.com:a__b.git", "AGENTS.md", "css/a.md")
     *     -> Ok(true)  taken off and written
     *        Ok(false) it was not on the list: nothing written
     *        Err(..)   no such (valid) project / md file, the json file can't be written
     */
    pub fn unlist_snippet(&mut self, name: &str, md_file: &str, snippet: &str) -> Result<bool, String> {
        let dir = match &self.dir {
            Some(dir) => dir.clone(),
            None => return Err("env var AGENTS_MD_STORAGE was not set when the matcher process started".to_string()),
        };

        self.refresh(name);

        let project = match self.entries.get(name) {
            Some(Ok(project)) => project,
            Some(Err(message)) => return Err(message.clone()),
            None => return Err(format!("project >{}< doesn't exist", name)),
        };

        let row = match project.md_files.iter().find(|row| row.md_file == md_file) {
            Some(row) => row,
            None => return Err(format!("project >{}< has no md file >{}< in its md_files", name, md_file)),
        };

        if !row.snippets.iter().any(|s| s == snippet) {
            return Ok(false);
        }

        let updated = Project {
            project_dir: project.project_dir.clone(),
            md_files: project
                .md_files
                .iter()
                .map(|row| MdFile {
                    md_file: row.md_file.clone(),
                    snippets: row
                        .snippets
                        .iter()
                        .filter(|s| row.md_file != md_file || s.as_str() != snippet)
                        .cloned()
                        .collect(),
                })
                .collect(),
            open_command: project.open_command.clone(),
            deleted: false,
        };

        let content = encode(&updated);

        fs::write(dir.join(format!("{}.json", name)), &content).map_err(|e| {
            let message = format!("project >{}< - can't write json file ({})", name, e);

            log(&format!("error: {}", message));

            message
        })?;

        log(&format!("project >{}<: snippet {} taken off the list of {}", name, snippet, md_file));

        self.raw.insert(name.to_string(), content);
        self.entries.insert(name.to_string(), Ok(updated));

        Ok(true)
    }

    /**
     * Json file of one project read from the disk right now - also of a deleted one, which is not in memory.
     *
     *   let mut project = projects.read("github.com:a__b.git")?;
     *   project.deleted = true;
     *   projects.write("github.com:a__b.git", &project)?;
     *
     * 404 no such file, 422 invalid json file, 500 no projects directory.
     */
    pub fn read(&self, name: &str) -> Result<Project, Failure> {
        let dir = match &self.dir {
            Some(dir) => dir,
            None => return Err(fail(500, "env var AGENTS_MD_STORAGE was not set when the matcher process started")),
        };

        let content = fs::read_to_string(dir.join(format!("{}.json", name)))
            .map_err(|_| fail(404, &format!("project not found: {}", name)))?;

        parse(&content).map_err(|e| fail(422, &format!("project >{}< - invalid json file: {}", name, e)))
    }

    // the whole project to its json file, then the memory follows it (a deleted one disappears from there)
    pub fn write(&mut self, name: &str, project: &Project) -> Result<(), Failure> {
        let dir = match &self.dir {
            Some(dir) => dir,
            None => return Err(fail(500, "env var AGENTS_MD_STORAGE was not set when the matcher process started")),
        };

        fs::write(dir.join(format!("{}.json", name)), encode(project))
            .map_err(|e| fail(500, &format!("project >{}< - can't write json file ({})", name, e)))?;

        self.refresh(name);

        Ok(())
    }

    /**
     * Snippets whose text is still in md files of a project: every matching one, listed or not (the rule of
     * "matching" from the top comment). A project can be deleted only when there are none.
     *
     *   projects.remaining(&project, &state.snippets(), 77, &mut state.line_costs()) -> Ok([("AGENTS.md", ["css/a.md"])])
     *
     * Md files without any are not in the result. Md file which is not on the disk: nothing is there.
     * Err: an md file exists but can't be read, so it is not known what is in it.
     */
    pub fn remaining(
        &self,
        project: &Project,
        snippets: &[&Snippet],
        threshold: usize,
        costs: &mut matching::LineCosts,
    ) -> Result<Vec<(String, Vec<String>)>, String> {
        let base = self.project_dir_abs(project);

        let mut result: Vec<(String, Vec<String>)> = Vec::new();

        // costs of pairs of lines shared by all md files of the project (matching::LineCosts): `costs`, kept in
        // State between requests (State::line_costs())

        for row in &project.md_files {
            let file = base.join(&row.md_file);

            let content = match fs::read_to_string(&file) {
                Ok(content) => content,
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => continue,
                Err(e) => return Err(format!("md file can't be read: {} ({})", file.display(), e)),
            };

            if content.trim().is_empty() {
                continue;
            }

            let found: Vec<String> = matching::matching_ranges(snippets, &content, threshold, costs)
                .into_iter()
                .map(|(path, _)| path)
                .collect();

            if !found.is_empty() {
                result.push((row.md_file.clone(), found));
            }
        }

        Ok(result)
    }

    pub fn new(dir: Option<PathBuf>, workdir: PathBuf) -> Projects {
        Projects {
            dir,
            workdir,
            entries: BTreeMap::new(),
            raw: BTreeMap::new(),
        }
    }

    pub fn len(&self) -> usize {
        self.entries.len()
    }

    // project with this name is in memory (valid or not)
    pub fn has(&self, name: &str) -> bool {
        self.entries.contains_key(name)
    }

    // all projects, sorted by name. Err = invalid json file (message)
    // e.g. projects whose md files list a given snippet. Used by cmd "projects_search" (projects_search.rs)
    pub fn all(&self) -> &BTreeMap<String, Result<Project, String>> {
        &self.entries
    }

    /**
     * One project (name = file name without .json) in sync with the disk: read + parsed again,
     * removed when the file is gone or says "deleted": true. Returns true when the state changed.
     */
    pub fn refresh(&mut self, name: &str) -> bool {
        let dir = match &self.dir {
            Some(dir) => dir.clone(),
            None => return false,
        };

        let content = match fs::read_to_string(dir.join(format!("{}.json", name))) {
            Ok(content) => content,
            Err(_) => {
                self.raw.remove(name);

                return self.entries.remove(name).is_some();
            }
        };

        if self.raw.get(name) == Some(&content) {
            return false;
        }

        let parsed = parse(&content).map_err(|e| format!("project >{}< - invalid json file: {}", name, e));

        // deleted project: the file stays on the disk, nothing of it in memory
        if matches!(&parsed, Ok(project) if project.deleted) {
            self.raw.remove(name);

            return self.entries.remove(name).is_some();
        }

        if let Err(message) = &parsed {
            log(&format!("error: {}", message));
        }

        self.raw.insert(name.to_string(), content);
        self.entries.insert(name.to_string(), parsed);

        true
    }

    // the whole AGENTS_MD_STORAGE/projects again (start, cmd "sync", watcher lost events)
    pub fn sync_all(&mut self) -> bool {
        let dir = match &self.dir {
            Some(dir) => dir.clone(),
            None => return false,
        };

        let mut found: BTreeSet<String> = BTreeSet::new();

        if let Ok(entries) = fs::read_dir(&dir) {
            for entry in entries.flatten() {
                let file = entry.file_name().to_string_lossy().into_owned();

                if let Some(name) = file.strip_suffix(".json") {
                    if entry.path().is_file() {
                        found.insert(name.to_string());
                    }
                }
            }
        }

        let before = self.entries.len();

        self.entries.retain(|name, _| found.contains(name));
        self.raw.retain(|name, _| found.contains(name));

        let mut changed = self.entries.len() != before;

        for name in &found {
            if self.refresh(name) {
                changed = true;
            }
        }

        changed
    }

    /**
     * Watcher: "something happened with this path". Only *.json files directly in AGENTS_MD_STORAGE/projects count,
     * the dir itself = everything again. Returns true when the state changed.
     */
    pub fn sync_path(&mut self, path: &Path) -> bool {
        let dir = match &self.dir {
            Some(dir) => dir,
            None => return false,
        };

        if path == dir.as_path() {
            return self.sync_all();
        }

        if path.parent() != Some(dir.as_path()) {
            return false;
        }

        let file = path.file_name().map(|f| f.to_string_lossy().into_owned()).unwrap_or_default();

        match file.strip_suffix(".json") {
            Some(name) => self.refresh(name),
            None => false,
        }
    }

    /**
     * Json of cmd "projects" (without the brackets of the list): one element per project, sorted by name.
     * `only`: Some(name) - only that project (cmd "project"), None - all of them (cmd "projects").
     * `exclude_missing`: true - projects whose directory doesn't exist (repository not cloned on this machine,
     * "cloned":false) are not in the answer. A filter of the answer only: nothing changes in memory.
     *
     *   {"name":"github.com:a__b.git","in_sync":false,"cloned":true,"project_dir_abs":"/abs","error":null,"md_files":[
     *     {"md_file":"AGENTS.md","md_file_abs":"/abs/AGENTS.md","exists":true,"in_sync":false,
     *      "missing":["css/nesting.md"],"extra":["node_js/strip.md"],"conflicts":[],
     *      "stale":[{"snippet":"css/a.md","similarity":97}],"error":null}
     *   ]}
     */
    pub fn status(
        &self,
        snippets: &[&Snippet],
        threshold: usize,
        only: Option<&str>,
        exclude_missing: bool,
        costs: &mut matching::LineCosts,
    ) -> String {
        let mut items: Vec<String> = Vec::new();

        // md files of projects are near copies of each other: costs of pairs of lines shared by all of them.
        // `costs` is the memo of State (State::line_costs()), so they are shared also with the previous requests

        for (name, entry) in &self.entries {
            if only.is_some_and(|only| only != name) {
                continue;
            }

            let project = match entry {
                Ok(project) => project,
                Err(message) => {
                    items.push(format!(
                        "{{\"name\":{},\"in_sync\":false,\"cloned\":null,\"project_dir_abs\":null,\"error\":{},\"md_files\":[]}}",
                        json::string(name),
                        json::string(message)
                    ));

                    continue;
                }
            };

            // absolute project_dir replaces workdir (the same as path.resolve() of express)
            let project_dir = self.workdir.join(&project.project_dir);

            /*
             * The directory of the project is not there: the repository is not cloned on this machine (or it was
             * moved). Nothing can be said about its md files, and nothing can be done about them from here - so
             * it is NOT "not in sync": "in_sync" is null (unknown) and "cloned" false says why. No "missing" lists
             * - the snippets are not missing in a file, the whole project is.
             */
            if !project_dir.is_dir() {
                // "exclude_missing" of cmd "projects": such a project is left out of the answer. Only of the
                // answer - it stays in memory as every other project
                if exclude_missing {
                    continue;
                }

                let rows: Vec<String> = project
                    .md_files
                    .iter()
                    .map(|row| {
                        format!(
                            "{{\"md_file\":{},\"md_file_abs\":{},\"exists\":false,\"in_sync\":null,\"missing\":[],\"extra\":[],\"conflicts\":[],\"stale\":[],\"error\":null}}",
                            json::string(&row.md_file),
                            json::string(&project_dir.join(&row.md_file).to_string_lossy()),
                        )
                    })
                    .collect();

                items.push(format!(
                    "{{\"name\":{},\"in_sync\":null,\"cloned\":false,\"project_dir_abs\":{},\"error\":null,\"md_files\":[{}]}}",
                    json::string(name),
                    json::string(&project_dir.to_string_lossy()),
                    rows.join(",")
                ));

                continue;
            }

            let mut all_in_sync = true;

            let mut rows: Vec<String> = Vec::new();

            for row in &project.md_files {
                let abs = project_dir.join(&row.md_file);

                let (exists, content, error) = match fs::read_to_string(&abs) {
                    Ok(content) => (true, content, None),
                    // not on the disk (yet) = empty md file: nothing can match
                    Err(e) if e.kind() == ErrorKind::NotFound => (false, String::new(), None),
                    Err(e) => (true, String::new(), Some(format!("md file can't be read: {} ({})", abs.display(), e))),
                };

                let MdSync {
                    missing,
                    extra,
                    conflicts,
                } = md_sync(snippets, &content, &row.snippets, threshold, costs);

                /*
                 * stale: listed and matching (similarity >= threshold, so not "missing"), but the text in the md
                 * file is not exactly the body of the snippet (similarity below 100) - the snippet was changed in
                 * the library, or its text was edited in the md file. The same rule as "in_sync" of cmd "snippets"
                 * (snippets_status()), seen from the side of the project: without it a project was "in sync"
                 * while one of its snippets was reported as "not the same" in that very md file.
                 */
                let present: Vec<&Snippet> = snippets
                    .iter()
                    .filter(|s| row.snippets.contains(&s.path) && !missing.contains(&s.path))
                    .copied()
                    .collect();

                let stale: Vec<(String, usize)> = if present.is_empty() || content.trim().is_empty() {
                    Vec::new()
                } else {
                    matching::similarities(&present, &content, costs)
                        .into_iter()
                        .filter(|(_, similarity)| *similarity < 100)
                        .collect()
                };

                let in_sync =
                    error.is_none() && missing.is_empty() && extra.is_empty() && conflicts.is_empty() && stale.is_empty();

                if !in_sync {
                    all_in_sync = false;
                }

                let stale_json: Vec<String> = stale
                    .iter()
                    .map(|(path, similarity)| format!("{{\"snippet\":{},\"similarity\":{}}}", json::string(path), similarity))
                    .collect();

                rows.push(format!(
                    "{{\"md_file\":{},\"md_file_abs\":{},\"exists\":{},\"in_sync\":{},\"missing\":{},\"extra\":{},\"conflicts\":{},\"stale\":[{}],\"error\":{}}}",
                    json::string(&row.md_file),
                    json::string(&abs.to_string_lossy()),
                    exists,
                    in_sync,
                    json::string_list(&missing),
                    json::string_list(&extra),
                    json::string_list(&conflicts),
                    stale_json.join(","),
                    json::optional_string(&error),
                ));
            }

            items.push(format!(
                "{{\"name\":{},\"in_sync\":{},\"cloned\":true,\"project_dir_abs\":{},\"error\":null,\"md_files\":[{}]}}",
                json::string(name),
                all_in_sync,
                json::string(&project_dir.to_string_lossy()),
                rows.join(",")
            ));
        }

        items.join(",")
    }

    /**
     * Json of cmd "snippets" (without the brackets of the list): the other direction of status() - one element per
     * valid snippet of the library (sorted by path): is it exactly the same in every md file which lists it?
     *
     *   md files checked = md files of all projects which have the snippet in their "snippets" (nothing else)
     *   in_sync of a row = similarity 100 (exact substring of the md file). 99 and less, md file not on the disk
     *                      (similarity 0) or not readable = false
     *   in_sync of a snippet = all its rows in sync. Listed nowhere: true, "md_files":[]
     *   project whose directory doesn't exist (repository not cloned here): its rows are there with "cloned":false
     *                      and "in_sync":null - they don't make the snippet "not in sync" (nothing can be done about it)
     *
     * Projects with an invalid json file are skipped (reported by cmd "projects"), listed paths which are not valid
     * snippets of the library too ("missing" of cmd "projects").
     *
     *   {"snippet":"css/nesting.md","in_sync":false,"md_files":[
     *     {"project":"github.com:a__b.git","md_file":"AGENTS.md","md_file_abs":"/abs/AGENTS.md","exists":true,
     *      "similarity":93,"in_sync":false,"error":null}
     *   ]}
     */
    pub fn snippets_status(&self, snippets: &[&Snippet], costs: &mut matching::LineCosts) -> String {
        // key = path of the snippet, value = json of its rows (one per md file which lists it)
        let mut rows: BTreeMap<String, Vec<String>> = BTreeMap::new();

        let mut not_in_sync: BTreeSet<String> = BTreeSet::new();

        // md files of projects are near copies of each other: costs of pairs of lines shared by all of them.
        // `costs` is the memo of State (State::line_costs()), so they are shared also with the previous requests

        for (name, entry) in &self.entries {
            let project = match entry {
                Ok(project) => project,
                Err(_) => continue,
            };

            let project_dir = self.workdir.join(&project.project_dir);

            // repository not cloned on this machine: its rows are listed ("cloned": false, "in_sync": null) but
            // they say nothing about the snippet - it is not "not in sync" because a project is not here
            let cloned = project_dir.is_dir();

            for row in &project.md_files {
                let listed: Vec<&Snippet> = snippets.iter().filter(|s| row.snippets.contains(&s.path)).copied().collect();

                // md file is read only when it lists something
                if listed.is_empty() {
                    continue;
                }

                let abs = project_dir.join(&row.md_file);

                if !cloned {
                    for snippet in &listed {
                        rows.entry(snippet.path.clone()).or_default().push(format!(
                            "{{\"project\":{},\"md_file\":{},\"md_file_abs\":{},\"exists\":false,\"cloned\":false,\"similarity\":0,\"in_sync\":null,\"error\":null}}",
                            json::string(name),
                            json::string(&row.md_file),
                            json::string(&abs.to_string_lossy()),
                        ));
                    }

                    continue;
                }

                let (exists, content, error) = match fs::read_to_string(&abs) {
                    Ok(content) => (true, content, None),
                    Err(e) if e.kind() == ErrorKind::NotFound => (false, String::new(), None),
                    Err(e) => (true, String::new(), Some(format!("md file can't be read: {} ({})", abs.display(), e))),
                };

                let found: Vec<(String, usize)> = if content.trim().is_empty() {
                    listed.iter().map(|s| (s.path.clone(), 0)).collect()
                } else {
                    matching::similarities(&listed, &content, costs)
                };

                for (path, similarity) in found {
                    let in_sync = error.is_none() && similarity == 100;

                    if !in_sync {
                        not_in_sync.insert(path.clone());
                    }

                    rows.entry(path).or_default().push(format!(
                        "{{\"project\":{},\"md_file\":{},\"md_file_abs\":{},\"exists\":{},\"cloned\":true,\"similarity\":{},\"in_sync\":{},\"error\":{}}}",
                        json::string(name),
                        json::string(&row.md_file),
                        json::string(&abs.to_string_lossy()),
                        exists,
                        similarity,
                        in_sync,
                        json::optional_string(&error),
                    ));
                }
            }
        }

        snippets
            .iter()
            .map(|snippet| {
                format!(
                    "{{\"snippet\":{},\"in_sync\":{},\"md_files\":[{}]}}",
                    json::string(&snippet.path),
                    !not_in_sync.contains(&snippet.path),
                    rows.get(&snippet.path).map(|list| list.join(",")).unwrap_or_default()
                )
            })
            .collect::<Vec<String>>()
            .join(",")
    }
}
