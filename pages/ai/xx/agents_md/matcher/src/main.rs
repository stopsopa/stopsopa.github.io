/*
 * matcher - process which keeps a library of snippets (directory AGENTS_MD_MATCHER_DIR/snippets) in memory and answers
 * requests about it on a unix socket: which snippets are present in a given *.md file (AGENTS.md, CLAUDE.md ...),
 * search, tags, and create / update / delete of snippets. Full spec: MATCHER.md, algorithms: ../TOOLS.md
 *
 * Why a process and not a command: reading and parsing of the whole library on every call is the expensive part.
 * Here it is done once, then the state in memory is kept in sync with the disk (own writes + filesystem watcher).
 *
 * Not meant to be started by hand: whoever wants to talk to it starts it when nobody listens on the socket
 *   - node:  createClient() of bash/socket/socket_on_demand/onDemandSocket.ts (express endpoints do that)
 *   - shell: request.sh next to this directory's Cargo.toml (through bash/socket/socket_on_demand/onDemandSocket.sh)
 * and it stops itself after AGENTS_MD_MATCHER_KEEP_ALIVE_SEC without incoming messages.
 *
 *   export AGENTS_MD_MATCHER_DIR=/abs/agents_md_data
 *   export AGENTS_MD_MATCHER_SOCKET=var/matcher.sock
 *
 *   echo '{"cmd":"tags"}' | /bin/bash request.sh
 *     -> {"ok":true,"data":{"tags":["css","node"],"errors":[]}}
 *
 * For debugging it can be started directly, no arguments, only env vars (the same ones express and request.sh
 * read, so all three agree where the files are). ALL of them are required and have to make sense, there are no
 * defaults - with a missing / wrong one the process doesn't start and lists all the problems
 * (../CHANGE_SNIPPET_CONTENT.md "Env vars"):
 *
 *   AGENTS_MD_MATCHER_SOCKET         - path of the unix socket
 *   AGENTS_MD_MATCHER_LOCK           - lock file, taken before the socket is bound
 *   AGENTS_MD_MATCHER_LOG            - log file, lines are appended
 *   AGENTS_MD_MATCHER_KEEP_ALIVE_SEC - number > 0: stops that many seconds after the last incoming message
 *   AGENTS_MD_MATCHER_DIR            - existing data directory of agents_md, relative to AGENTS_MD_WORKDIR. Fixed layout:
 *                                        config.json - (required) config of agents_md (config.rs)
 *                                        snippets/   - existing directory with snippets
 *                                        projects/   - json files of projects (projects.rs), kept in memory for
 *                                                      cmd "projects", created when missing
 *                                        reports/    - reports of changed snippets (propagate.rs) and journal.json
 *                                                      (journal.rs), created when missing
 *   AGENTS_MD_WORKDIR                - absolute path of an existing directory: base of relative AGENTS_MD_MATCHER_DIR
 *                                      and of relative "project_dir" of projects
 *
 * Relative paths are resolved against the current working directory. Missing directories of the three files
 * are created.
 *
 * Template mode (src/render.rs), no env vars, no socket - renders and exits:
 *
 *   echo '{"name":"x"}' | target/release/matcher --template /abs/templates/basics.tpl
 *     -> rendered text on stdout, exit 0. Error of the template (with the line) on stderr, exit 1
 *
 * Otherwise the only argument: --flag <label>. The value is ignored by the process - it is a label visible in the list of
 * processes, to find matcher with ps no matter where the binary is. Express and request.sh always start it with
 * "--flag matcher85884" (the UI shows a command which watches the process by that label, ../ui/MatcherStatus.tsx):
 *
 *   target/release/matcher --flag matcher85884
 *   ps -axo pid,command | grep '[m]atcher85884'
 *
 * Modules and data flow (details in MATCHER.md "Implementation"):
 *
 *   main.rs      env vars, log()
 *   server.rs    lock, socket, connections, idle stop           request line -> handler -> response line
 *   handler.rs   "cmd" of a request -> one of the modules below, adds "tags" + "errors" to every answer
 *   matching.rs  cmd "match"
 *   projects.rs  json files of projects in memory, cmd "projects" (are md files in sync with their "snippets")
 *   propagate.rs changed body of a snippet -> md files of projects which list it, report (update.sh), cmd "update_from_snippet"
 *   journal.rs   journal.json: a save with "propagate" delivered twice is executed once
 *   search.rs    cmd "search"
 *   render.rs    template engine (minijinja, <% %> syntax): "matcher --template <path>" + json on stdin -> text
 *   dirs.rs      cmd "dirs"
 *   crud.rs      cmd "get" / "create" / "update" / "delete": writes files, then refreshes the state
 *   state.rs     all snippets in memory + methods which bring it in sync with the disk
 *   snippet.rs   one file <-> Snippet (metadata is yaml)
 *   watcher.rs   filesystem events -> state
 *   json.rs      json parser + writer helpers
 *   clock.rs     local time
 */

mod clock;
mod config;
mod crud;
mod dirs;
mod handler;
mod journal;
mod json;
mod matching;
mod projects;
mod projects_search;
mod propagate;
mod render;
mod search;
mod server;
mod snippet;
mod state;
mod watcher;

use std::env;
use std::fs::{self, File, OpenOptions};
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::process;
use std::sync::{Mutex, OnceLock};
use std::time::Duration;

// data directory of agents_md, fixed layout inside (the same names express uses, express/lib/projectFile.ts):
//   snippets/ - "snippet" in every answer is relative to it
//   projects/ - json files of projects (projects.rs)
//   reports/  - reports of changed snippets (propagate.rs) and journal.json (journal.rs)
//   config.json (config.rs)
const MATCHER_DIR_ENV: &str = "AGENTS_MD_MATCHER_DIR";
const SNIPPETS_DIR_NAME: &str = "snippets";
const PROJECTS_DIR_NAME: &str = "projects";
const REPORTS_DIR_NAME: &str = "reports";
const CONFIG_FILE_NAME: &str = "config.json";

// env vars with locations of files of the process, the same ones are read by express and request.sh
const SOCKET_ENV: &str = "AGENTS_MD_MATCHER_SOCKET";
const LOCK_ENV: &str = "AGENTS_MD_MATCHER_LOCK";
const LOG_ENV: &str = "AGENTS_MD_MATCHER_LOG";

// base of relative AGENTS_MD_MATCHER_DIR and of relative paths of projects
const WORKDIR_ENV: &str = "AGENTS_MD_WORKDIR";

const KEEP_ALIVE_ENV: &str = "AGENTS_MD_MATCHER_KEEP_ALIVE_SEC";

// log file (AGENTS_MD_MATCHER_LOG), not set = log to stderr
static LOG_FILE: OnceLock<Mutex<File>> = OnceLock::new();

/**
 * One line of the log: appended to the file from AGENTS_MD_MATCHER_LOG, or to stderr when it is not set
 * (then who started the process decides where it lands).
 * Result of the write is ignored on purpose: when the consumer which started us is gone, stderr is a broken
 * pipe - that is not a reason to die (eprintln!() would panic).
 */
pub fn log(message: &str) {
    let line = format!("[matcher {}] {} {}", process::id(), clock::now(), message);

    match LOG_FILE.get() {
        Some(file) => {
            let mut file = file.lock().unwrap_or_else(|poisoned| poisoned.into_inner());

            let _ = writeln!(file, "{}", line);
        }
        None => {
            let _ = writeln!(io::stderr(), "{}", line);
        }
    }
}

// trimmed value of an env var, None when not set or empty
fn env_value(name: &str) -> Option<String> {
    env::var(name).ok().map(|v| v.trim().to_string()).filter(|v| !v.is_empty())
}

// creates the directory a file is going to be created in
fn create_parent(path: &Path) {
    if let Some(parent) = path.parent() {
        if !parent.as_os_str().is_empty() {
            let _ = fs::create_dir_all(parent);
        }
    }
}

/**
 * AGENTS_MD_MATCHER_DIR (required), relative to AGENTS_MD_WORKDIR (absolute value is taken as it is):
 * canonical path (absolute, symlinks resolved) of an existing directory.
 * On any problem adds a message to `problems` and returns None.
 */
fn matcher_dir(workdir: &Path, problems: &mut Vec<String>) -> Option<PathBuf> {
    let value = match env_value(MATCHER_DIR_ENV) {
        Some(value) => value,
        None => {
            problems.push(format!(
                "env var {} is not set (data directory of agents_md: config.json, snippets, projects, reports)",
                MATCHER_DIR_ENV
            ));
            return None;
        }
    };

    match fs::canonicalize(workdir.join(&value)) {
        Ok(dir) if dir.is_dir() => Some(dir),
        Ok(_) => {
            problems.push(format!("{} is not a directory: >{}<", MATCHER_DIR_ENV, value));
            None
        }
        Err(e) => {
            problems.push(format!("{} doesn't exist: >{}< ({})", MATCHER_DIR_ENV, value, e));
            None
        }
    }
}

/**
 * ${AGENTS_MD_MATCHER_DIR}/snippets: canonical path of an existing directory.
 * On any problem adds a message to `problems` and returns None.
 */
fn snippets_dir(matcher_dir: &Path, problems: &mut Vec<String>) -> Option<PathBuf> {
    let path = matcher_dir.join(SNIPPETS_DIR_NAME);

    match fs::canonicalize(&path) {
        Ok(dir) if dir.is_dir() => Some(dir),
        Ok(_) => {
            problems.push(format!("{}/{} is not a directory: >{}<", MATCHER_DIR_ENV, SNIPPETS_DIR_NAME, path.display()));
            None
        }
        Err(e) => {
            problems.push(format!(
                "{}/{} doesn't exist: >{}< ({})",
                MATCHER_DIR_ENV,
                SNIPPETS_DIR_NAME,
                path.display(),
                e
            ));
            None
        }
    }
}

/**
 * AGENTS_MD_WORKDIR (required): absolute path of an existing directory.
 * Base of relative AGENTS_MD_MATCHER_DIR and of relative "project_dir" of every project
 * (the same as express).
 */
fn workdir(problems: &mut Vec<String>) -> PathBuf {
    match env_value(WORKDIR_ENV) {
        Some(value) if Path::new(&value).is_absolute() => {
            if !Path::new(&value).is_dir() {
                problems.push(format!("{}=>{}< is not a directory", WORKDIR_ENV, value));
            }

            PathBuf::from(value)
        }
        Some(value) => {
            problems.push(format!("{}=>{}< has to be an absolute path", WORKDIR_ENV, value));

            PathBuf::new()
        }
        None => {
            problems.push(format!("env var {} is not set (absolute path, base of relative paths)", WORKDIR_ENV));

            PathBuf::new()
        }
    }
}

/**
 * Directory `name` inside of AGENTS_MD_MATCHER_DIR: canonical path, created when missing (express does the same).
 * Used for projects/ and reports/.
 */
fn directory(matcher_dir: &Path, name: &str, problems: &mut Vec<String>) -> Option<PathBuf> {
    let path = matcher_dir.join(name);

    let _ = fs::create_dir_all(&path);

    match fs::canonicalize(&path) {
        Ok(dir) if dir.is_dir() => Some(dir),
        _ => {
            problems.push(format!(
                "{}/{}=>{}< is not a directory and can't be created",
                MATCHER_DIR_ENV,
                name,
                path.display()
            ));

            None
        }
    }
}

fn main() {
    // all problems are collected and printed together, nothing is started when there is at least one
    let mut problems: Vec<String> = Vec::new();

    let args: Vec<String> = env::args().skip(1).collect();

    // "--template <path>": json data on stdin -> rendered text on stdout, then exit (src/render.rs)
    if args.first().map(|a| a.as_str()) == Some("--template") {
        process::exit(render::cli(&args[1..]));
    }

    // "--flag <label>" is allowed and ignored: only a label to find the process with ps (see the top comment)
    let only_flag = args.len() == 2 && args[0] == "--flag";

    if !args.is_empty() && !only_flag {
        problems.push(format!(
            "matcher takes no arguments except '--flag <label>' or '--template <path>' (it is configured with env vars {}, {}, {}, {}, {}, {}), got: {}",
            MATCHER_DIR_ENV,
            SOCKET_ENV,
            LOCK_ENV,
            LOG_ENV,
            KEEP_ALIVE_ENV,
            WORKDIR_ENV,
            args.join(" ")
        ));
    }

    let workdir = workdir(&mut problems);

    let matcher_dir = matcher_dir(&workdir, &mut problems);

    let (dir, projects_dir, reports_dir) = match &matcher_dir {
        Some(matcher_dir) => {
            let dir = snippets_dir(matcher_dir, &mut problems);

            let projects_dir = directory(matcher_dir, PROJECTS_DIR_NAME, &mut problems);

            let reports_dir = directory(matcher_dir, REPORTS_DIR_NAME, &mut problems);

            // config.json has to be there and valid before anything is started
            config::init(matcher_dir.join(CONFIG_FILE_NAME), &mut problems);

            (dir, projects_dir, reports_dir)
        }
        // the problem is already on the list
        None => (None, None, None),
    };

    let socket = env_value(SOCKET_ENV);

    if socket.is_none() {
        problems.push(format!("env var {} is not set (path of the unix socket)", SOCKET_ENV));
    }

    let lock = env_value(LOCK_ENV);

    if lock.is_none() {
        problems.push(format!("env var {} is not set (path of the lock file)", LOCK_ENV));
    }

    let keep_alive_raw = env_value(KEEP_ALIVE_ENV);

    // required, no default
    let keep_alive = keep_alive_raw
        .as_ref()
        .and_then(|raw| raw.parse::<f64>().ok())
        .filter(|v| v.is_finite() && *v > 0.0);

    if keep_alive.is_none() {
        problems.push(match &keep_alive_raw {
            Some(raw) => format!("{}=>{}< should be a number > 0", KEEP_ALIVE_ENV, raw),
            None => format!("env var {} is not set (number > 0, seconds)", KEEP_ALIVE_ENV),
        });
    }

    match env_value(LOG_ENV) {
        Some(path) => {
            create_parent(Path::new(&path));

            match OpenOptions::new().create(true).append(true).open(&path) {
                Ok(file) => {
                    let _ = LOG_FILE.set(Mutex::new(file));
                }
                Err(e) => problems.push(format!("{}=>{}< can't be opened for writing ({})", LOG_ENV, path, e)),
            }
        }
        None => problems.push(format!("env var {} is not set (path of the log file)", LOG_ENV)),
    }

    if let (true, Some(dir), Some(socket), Some(lock), Some(keep_alive), Some(projects_dir), Some(reports_dir)) = (
        problems.is_empty(),
        dir,
        socket,
        lock,
        keep_alive,
        projects_dir,
        reports_dir,
    ) {
        create_parent(Path::new(&socket));
        create_parent(Path::new(&lock));

        process::exit(server::run(server::Config {
            socket: PathBuf::from(socket),
            lock: PathBuf::from(lock),
            keep_alive: Duration::from_secs_f64(keep_alive),
            dir,
            projects_dir: Some(projects_dir),
            workdir,
            reports_dir,
        }));
    }

    eprintln!(
        "matcher error: {} problem{} found:",
        problems.len(),
        if problems.len() == 1 { "" } else { "s" }
    );

    for problem in &problems {
        eprintln!("  {}", problem);

        // also to the log file, when there is one: stderr of a process started on demand is easy to miss
        if LOG_FILE.get().is_some() {
            log(&format!("error: {}", problem));
        }
    }

    process::exit(1);
}
