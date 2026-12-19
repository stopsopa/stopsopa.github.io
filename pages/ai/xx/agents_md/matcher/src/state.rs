/*
 * State of the process: all snippets of AGENTS_MD_STORAGE/snippets parsed and kept in memory.
 * Reading and parsing of the whole directory is the expensive part, so it is done once on start (sync_all())
 * and then only the changed files are read again. Full picture: MATCHER.md "State in memory".
 *
 * One entry per *.md file of the directory (any depth), key = path relative to the directory:
 *
 *   "css/nesting.md"  -> Ok(Snippet)       valid snippet, used by match / search / tags
 *   "css/broken.md"   -> Err("snippet has no metadata section ...: css/broken.md")   reported in "errors"
 *
 * Everybody who changes files uses the same few methods to bring the memory back in sync with the disk:
 *
 *   state.refresh_file("css/nesting.md")  one file was written / may have changed / may be gone
 *   state.remove("css")                   a file or a whole directory is gone
 *   state.sync_dir("css")                 everything under a directory (new / moved directory)
 *   state.sync_all()                      the whole snippets dir (start, cmd "sync", watcher lost events)
 *   state.sync_path("/abs/snippets/css")  "something happened with this path" - picks one of the above (watcher)
 *
 * All of them compare with what is in memory and return true only when something really changed
 * (then `version` grows - that is how the server knows it should publish an event to subscribers).
 * So calling them twice for the same change (crud did it, then the watcher saw the same file) is harmless.
 */

use std::cell::{RefCell, RefMut};
use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::path::{Path, PathBuf};

use crate::log;
use crate::matching::LineCosts;
use crate::projects::Projects;
use crate::snippet::{self, Snippet};

// protection against loops of symlinks while walking the directory
const MAX_DEPTH: usize = 32;

pub struct State {
    // canonical path (absolute, symlinks resolved) of AGENTS_MD_STORAGE/snippets
    pub dir: PathBuf,
    // grows with every real change of `entries`
    pub version: u64,
    // set by cmd "stop", the server stops the process after responding
    pub stop_requested: bool,
    // sorted by path, so every list built from it is sorted too
    entries: BTreeMap<String, Result<Snippet, String>>,
    // json files of AGENTS_MD_STORAGE/projects (projects.rs), behind the same mutex - changes don't touch `version`
    pub projects: Projects,
    // canonical path of AGENTS_MD_STORAGE/reports: reports of changed snippets (propagate.rs) and journal.json (journal.rs)
    pub reports_dir: PathBuf,
    /*
     * Memo of costs of pairs of lines (matching::LineCosts), kept between requests: without it every cmd
     * "projects" computed the very same levenshtein of the very same lines again (OPTIMISE.md "second look").
     * Not a cache of results - nothing to invalidate when files change, see the comment of LineCosts.
     * RefCell: handlers which only read the state (&State) have to add pairs to it. Safe: State is behind
     * the mutex of the server, one request at a time. Use it only through line_costs().
     */
    line_costs: RefCell<LineCosts>,
}

impl State {
    // empty state, call sync_all() (snippets) and projects.sync_all() to load the directories
    pub fn new(dir: PathBuf, projects: Projects, reports_dir: PathBuf) -> State {
        State {
            dir,
            projects,
            reports_dir,
            version: 0,
            stop_requested: false,
            entries: BTreeMap::new(),
            line_costs: RefCell::new(LineCosts::new()),
        }
    }

    /**
     * The memo of costs of pairs of lines for one request - take it once and give it to everything the request
     * runs (don't call it again while the first one is still in use: RefCell panics on the second borrow):
     *
     *   state.projects.status(&state.snippets(), 77, None, false, &mut state.line_costs())
     *
     * Before giving it away the memory is checked: a memo which grew over its limit is dropped
     * (LineCosts::reset_when_big()), that request then pays the full price once.
     */
    pub fn line_costs(&self) -> RefMut<'_, LineCosts> {
        let mut costs = self.line_costs.borrow_mut();

        let pairs = costs.pairs();

        if costs.reset_when_big() {
            log(&format!("memo of costs of lines dropped: {} pairs was over the limit", pairs));
        }

        costs
    }

    // number of all entries (valid and invalid)
    pub fn len(&self) -> usize {
        self.entries.len()
    }

    pub fn get(&self, rel: &str) -> Option<&Result<Snippet, String>> {
        self.entries.get(rel)
    }

    // all valid snippets, sorted by path
    pub fn snippets(&self) -> Vec<&Snippet> {
        self.entries.values().filter_map(|entry| entry.as_ref().ok()).collect()
    }

    // distinct, sorted tags of all valid snippets
    pub fn tags(&self) -> Vec<String> {
        let all: BTreeSet<&String> = self.snippets().into_iter().flat_map(|s| s.meta.tags.iter()).collect();

        all.into_iter().cloned().collect()
    }

    // messages of all invalid snippets, sorted by path
    pub fn errors(&self) -> Vec<String> {
        self.entries.values().filter_map(|entry| entry.as_ref().err().cloned()).collect()
    }

    /**
     * Brings one file in sync: reads it from the disk and replaces its entry.
     * File which doesn't exist anymore (or is a directory now) is removed from the state.
     * Returns true when the state changed.
     */
    pub fn refresh_file(&mut self, rel: &str) -> bool {
        let loaded = match snippet::load(&self.dir, rel) {
            Some(loaded) => loaded,
            None => return self.remove(rel),
        };

        if self.entries.get(rel) == Some(&loaded) {
            return false;
        }

        if let Err(message) = &loaded {
            log(&format!("error: {}", message));
        }

        self.entries.insert(rel.to_string(), loaded);
        self.version += 1;

        true
    }

    /**
     * Removes the entry `rel` and everything under `rel/` (so it works for a file and for a directory).
     * Returns true when the state changed.
     */
    pub fn remove(&mut self, rel: &str) -> bool {
        let prefix = format!("{}/", rel);

        let before = self.entries.len();

        self.entries.retain(|key, _| key != rel && !key.starts_with(&prefix));

        if self.entries.len() == before {
            return false;
        }

        self.version += 1;

        true
    }

    /**
     * Brings a whole directory in sync (`rel` relative to the snippets dir, "" = the snippets dir itself):
     * entries of files which are not there anymore are removed, every *.md file found is refreshed.
     * Returns true when the state changed.
     */
    pub fn sync_dir(&mut self, rel: &str) -> bool {
        let mut found: Vec<String> = Vec::new();

        walk(&self.dir.join(rel), rel, 0, &mut found);

        let on_disk: BTreeSet<&String> = found.iter().collect();

        let prefix = if rel.is_empty() { String::new() } else { format!("{}/", rel) };

        let before = self.entries.len();

        // also key == rel: a file replaced by a directory with the same name
        self.entries
            .retain(|key, _| on_disk.contains(key) || !(key == rel || key.starts_with(&prefix)));

        let mut changed = self.entries.len() != before;

        if changed {
            self.version += 1;
        }

        for file in &found {
            if self.refresh_file(file) {
                changed = true;
            }
        }

        changed
    }

    // the whole snippets dir, see sync_dir()
    pub fn sync_all(&mut self) -> bool {
        self.sync_dir("")
    }

    /**
     * "Something happened with this path" (absolute, inside of the snippets dir) - for events of the watcher,
     * which don't say reliably what happened (create / rename / remove look different on every system).
     * So only the current state of the disk decides:
     *
     *   path is a directory now  -> sync_dir()      new directory, directory moved in (with all its files)
     *   path is a *.md file now  -> refresh_file()  new file, changed file, file moved in
     *   path doesn't exist       -> remove()        removed / moved away file or directory
     *
     * Move = two events (old path, new path), each handled on its own.
     * Returns true when the state changed.
     */
    pub fn sync_path(&mut self, path: &Path) -> bool {
        let rel = match path.strip_prefix(&self.dir) {
            Ok(rel) => rel
                .components()
                .map(|c| c.as_os_str().to_string_lossy().into_owned())
                .collect::<Vec<String>>()
                .join("/"),
            // not inside of the snippets dir: nothing to do
            Err(_) => return false,
        };

        if rel.is_empty() {
            return self.sync_all();
        }

        match fs::metadata(path) {
            Ok(metadata) if metadata.is_dir() => self.sync_dir(&rel),
            Ok(_) if rel.ends_with(".md") => self.refresh_file(&rel),
            Ok(_) => false,
            Err(_) => self.remove(&rel),
        }
    }
}

/**
 * Collects paths (relative to the snippets dir, separator "/") of all *.md files under `dir`, any depth.
 * `rel` is the relative path of `dir` itself ("" for the snippets dir). Symlinks are followed.
 * Directory which can't be read (removed in the meantime ...) gives nothing.
 */
fn walk(dir: &Path, rel: &str, depth: usize, found: &mut Vec<String>) {
    if depth > MAX_DEPTH {
        return;
    }

    let entries = match fs::read_dir(dir) {
        Ok(entries) => entries,
        Err(_) => return,
    };

    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();

        let child = if rel.is_empty() { name.clone() } else { format!("{}/{}", rel, name) };

        // fs::metadata (not entry.metadata()) follows symlinks
        match fs::metadata(entry.path()) {
            Ok(metadata) if metadata.is_dir() => walk(&entry.path(), &child, depth + 1, found),
            Ok(metadata) if metadata.is_file() && name.ends_with(".md") => found.push(child),
            _ => {}
        }
    }
}
