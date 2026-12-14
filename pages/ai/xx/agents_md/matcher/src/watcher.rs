/*
 * Watches AGENTS_MD_MATCHER_DIR/snippets (recursively) and keeps the state in sync with changes made outside of this
 * process: editor, git checkout, mv, rm -rf ... Full picture: MATCHER.md "Watcher".
 *
 * Crate `notify` delivers events of the system (FSEvents on macOS, inotify on Linux). What exactly an event
 * means differs between systems (rename can be one event or two, a moved directory gives no events for files
 * inside ...), so events are used only as "look at this path": state.sync_path() checks what is on the disk now.
 *
 * Steps (own thread):
 *   1. wait for an event
 *   2. collect everything which arrives in the next 50 ms (one save in an editor = a few events)
 *   3. for every distinct path: state.sync_path(). Watcher error / "rescan needed" / path outside: state.sync_all()
 *   4. state changed -> event {"event":"changed","tags":[...],"errors":[...]} to subscribers
 *
 * Also AGENTS_MD_MATCHER_DIR/projects (not recursively, only when set): its events go to state.projects.sync_path()
 * (projects.rs) - json files of projects are written by express, every save / delete lands in memory this way.
 * They don't change tags / errors, so no event to subscribers for them.
 *
 * Events caused by our own crud commands arrive here too - the state is already in sync then, nothing happens.
 */

use std::collections::BTreeSet;
use std::path::PathBuf;
use std::sync::mpsc;
use std::sync::Arc;
use std::thread;
use std::time::Duration;

use notify::{Event, RecommendedWatcher, RecursiveMode, Watcher};

use crate::handler;
use crate::log;
use crate::server::Shared;

// events closer to each other than this are handled together
const DEBOUNCE: Duration = Duration::from_millis(50);

/**
 * Starts watching. The returned watcher has to be kept alive by the caller - dropping it stops watching.
 */
pub fn start(shared: Arc<Shared>) -> notify::Result<RecommendedWatcher> {
    let (dir, projects_dir) = {
        let state = shared.state();

        (state.dir.clone(), state.projects.dir.clone())
    };

    let (tx, rx) = mpsc::channel::<notify::Result<Event>>();

    let mut watcher = notify::recommended_watcher(tx)?;

    watcher.watch(&dir, RecursiveMode::Recursive)?;

    if let Some(projects_dir) = &projects_dir {
        watcher.watch(projects_dir, RecursiveMode::NonRecursive)?;
    }

    thread::spawn(move || loop {
        let first = match rx.recv() {
            Ok(first) => first,
            // watcher was dropped
            Err(_) => break,
        };

        let mut batch = vec![first];

        while let Ok(next) = rx.recv_timeout(DEBOUNCE) {
            batch.push(next);
        }

        let mut paths: BTreeSet<PathBuf> = BTreeSet::new();

        // paths inside of AGENTS_MD_MATCHER_DIR/projects
        let mut project_paths: BTreeSet<PathBuf> = BTreeSet::new();

        // true = events can't be trusted, read the whole directory again
        let mut full = false;

        for result in batch {
            match result {
                Ok(event) => {
                    // somebody only opened / read a file
                    if event.kind.is_access() {
                        continue;
                    }

                    if event.need_rescan() {
                        full = true;
                    }

                    for path in event.paths {
                        if projects_dir.as_ref().is_some_and(|p| path.starts_with(p)) {
                            project_paths.insert(path);
                        } else if path.starts_with(&dir) {
                            paths.insert(path);
                        } else {
                            full = true;
                        }
                    }
                }
                Err(e) => {
                    log(&format!("watcher error: {}", e));

                    full = true;
                }
            }
        }

        let mut event: Option<String> = None;

        {
            let mut state = shared.state();

            let before = state.version;

            if full {
                state.sync_all();
                state.projects.sync_all();
            } else {
                for path in &paths {
                    state.sync_path(path);

                    // something was removed / moved away outside of matcher: the directories it has left empty
                    // go too, up to (never including) the snippets dir - the same as after cmd "delete"
                    if !path.exists() {
                        if let Some(parent) = path.parent() {
                            crate::crud::remove_empty_dirs(&dir, parent);
                        }
                    }
                }
            }

            let mut projects_changed = false;

            for path in &project_paths {
                if state.projects.sync_path(path) {
                    projects_changed = true;
                }
            }

            if projects_changed {
                log(&format!("watcher: projects changed, {} projects in memory", state.projects.len()));
            }

            if state.version != before {
                log(&format!("watcher: state changed, {} files in memory", state.len()));

                event = Some(handler::changed_event(&state));
            }
        }

        // lock of the state is released here
        if let Some(event) = event {
            shared.publish(&event);
        }
    });

    Ok(watcher)
}
