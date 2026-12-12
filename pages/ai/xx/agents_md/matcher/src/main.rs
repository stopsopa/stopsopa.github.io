/*
 * matcher - process which keeps a library of snippets (directory AGENTS_MD_SNIPPETS_DIR) in memory and answers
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
 *   export AGENTS_MD_SNIPPETS_DIR=snippets
 *   export AGENTS_MD_MATCHER_SOCKET=var/matcher.sock
 *
 *   echo '{"cmd":"tags"}' | /bin/bash request.sh
 *     -> {"ok":true,"data":{"tags":["css","node"],"errors":[]}}
 *
 * For debugging it can be started directly, no arguments, only env vars (the same ones express and request.sh
 * read, so all three agree where the files are):
 *
 *   AGENTS_MD_MATCHER_SOCKET=var/matcher.sock AGENTS_MD_SNIPPETS_DIR=snippets AGENTS_MD_MATCHER_KEEP_ALIVE_SEC=600 target/release/matcher
 *
 *   AGENTS_MD_SNIPPETS_DIR           - (required) directory with snippets
 *   AGENTS_MD_MATCHER_SOCKET         - (required) path of the unix socket
 *   AGENTS_MD_MATCHER_LOCK           - (default `${AGENTS_MD_MATCHER_SOCKET}.lock`) lock file, taken before the socket is bound
 *   AGENTS_MD_MATCHER_LOG            - (optional) log file, lines are appended. Not set: log goes to stderr
 *   AGENTS_MD_MATCHER_KEEP_ALIVE_SEC - (default 60) stops that many seconds after the last incoming message
 *   AGENTS_MD_MATCHER_CONFIG         - (required) config.json of agents_md (config.rs), e.g. pages/ai/xx/agents_md/config.json.
 *                                      Relative to the root of the project, so start the process there
 *   AGENTS_MD_PROJECTS_DIR           - (optional) directory with json files of projects (projects.rs), kept in memory
 *                                      for cmd "projects". Relative to AGENTS_MD_WORKDIR. Not set: not tracked
 *   AGENTS_MD_WORKDIR                - (optional, absolute, default: cwd) base of relative AGENTS_MD_PROJECTS_DIR and
 *                                      of relative "project_dir" of projects
 *
 * Relative paths are resolved against the current working directory. Missing directories of the three files
 * are created.
 *
 * The only argument: --flag <label>. The value is ignored by the process - it is a label visible in the list of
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
 *   search.rs    cmd "search"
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
mod json;
mod matching;
mod projects;
mod projects_search;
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

// env var with the directory of snippets, "snippet" in every answer is relative to it
const SNIPPETS_DIR_ENV: &str = "AGENTS_MD_SNIPPETS_DIR";

// env vars with locations of files of the process, the same ones are read by express and request.sh
const SOCKET_ENV: &str = "AGENTS_MD_MATCHER_SOCKET";
const LOCK_ENV: &str = "AGENTS_MD_MATCHER_LOCK";
const LOG_ENV: &str = "AGENTS_MD_MATCHER_LOG";

// optional: directory with json files of projects (projects.rs) + base of relative paths of projects
const PROJECTS_DIR_ENV: &str = "AGENTS_MD_PROJECTS_DIR";
const WORKDIR_ENV: &str = "AGENTS_MD_WORKDIR";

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
 * Reads AGENTS_MD_SNIPPETS_DIR and returns its canonical path (absolute, symlinks resolved).
 * Relative value is resolved against the current working directory.
 * On any problem adds a message to `problems` and returns None.
 */
fn snippets_dir(problems: &mut Vec<String>) -> Option<PathBuf> {
    let value = match env_value(SNIPPETS_DIR_ENV) {
        Some(value) => value,
        None => {
            problems.push(format!("env var {} is not set (directory with snippets)", SNIPPETS_DIR_ENV));
            return None;
        }
    };

    match fs::canonicalize(&value) {
        Ok(dir) if dir.is_dir() => Some(dir),
        Ok(_) => {
            problems.push(format!("{} is not a directory: >{}<", SNIPPETS_DIR_ENV, value));
            None
        }
        Err(e) => {
            problems.push(format!("{} doesn't exist: >{}< ({})", SNIPPETS_DIR_ENV, value, e));
            None
        }
    }
}

/**
 * AGENTS_MD_WORKDIR (absolute) or the current working directory when not set.
 * Base of relative AGENTS_MD_PROJECTS_DIR and of relative "project_dir" of every project (the same as express).
 */
fn workdir(problems: &mut Vec<String>) -> PathBuf {
    match env_value(WORKDIR_ENV) {
        Some(value) if Path::new(&value).is_absolute() => PathBuf::from(value),
        Some(value) => {
            problems.push(format!("{}=>{}< has to be an absolute path", WORKDIR_ENV, value));

            PathBuf::new()
        }
        None => env::current_dir().unwrap_or_default(),
    }
}

/**
 * AGENTS_MD_PROJECTS_DIR (optional): canonical path, created when missing (express does the same).
 * Not set: None - projects are not tracked, cmd "projects" answers 500.
 */
fn projects_dir(workdir: &Path, problems: &mut Vec<String>) -> Option<PathBuf> {
    let value = env_value(PROJECTS_DIR_ENV)?;

    let path = workdir.join(&value);

    let _ = fs::create_dir_all(&path);

    match fs::canonicalize(&path) {
        Ok(dir) if dir.is_dir() => Some(dir),
        _ => {
            problems.push(format!("{}=>{}< is not a directory and can't be created", PROJECTS_DIR_ENV, value));

            None
        }
    }
}

fn main() {
    // all problems are collected and printed together, nothing is started when there is at least one
    let mut problems: Vec<String> = Vec::new();

    let args: Vec<String> = env::args().skip(1).collect();

    // "--flag <label>" is allowed and ignored: only a label to find the process with ps (see the top comment)
    let only_flag = args.len() == 2 && args[0] == "--flag";

    if !args.is_empty() && !only_flag {
        problems.push(format!(
            "matcher takes no arguments except '--flag <label>' (it is configured with env vars {}, {}, {}, {}, {}, AGENTS_MD_MATCHER_KEEP_ALIVE_SEC), got: {}",
            SNIPPETS_DIR_ENV,
            SOCKET_ENV,
            LOCK_ENV,
            LOG_ENV,
            config::CONFIG_ENV,
            args.join(" ")
        ));
    }

    let dir = snippets_dir(&mut problems);

    let workdir = workdir(&mut problems);

    let projects_dir = projects_dir(&workdir, &mut problems);

    // config.json has to be there and valid before anything is started
    config::init(&mut problems);

    let socket = env_value(SOCKET_ENV);

    if socket.is_none() {
        problems.push(format!("env var {} is not set (path of the unix socket)", SOCKET_ENV));
    }

    let keep_alive_raw = env_value("AGENTS_MD_MATCHER_KEEP_ALIVE_SEC");

    let keep_alive = match &keep_alive_raw {
        Some(raw) => raw.parse::<f64>().ok().filter(|v| v.is_finite() && *v > 0.0),
        None => Some(60.0),
    };

    if keep_alive.is_none() {
        problems.push(format!(
            "AGENTS_MD_MATCHER_KEEP_ALIVE_SEC=>{}< should be a number > 0",
            keep_alive_raw.unwrap_or_default()
        ));
    }

    if let Some(path) = env_value(LOG_ENV) {
        create_parent(Path::new(&path));

        match OpenOptions::new().create(true).append(true).open(&path) {
            Ok(file) => {
                let _ = LOG_FILE.set(Mutex::new(file));
            }
            Err(e) => problems.push(format!("{}=>{}< can't be opened for writing ({})", LOG_ENV, path, e)),
        }
    }

    if let (true, Some(dir), Some(socket), Some(keep_alive)) = (problems.is_empty(), dir, socket, keep_alive) {
        let lock = env_value(LOCK_ENV).unwrap_or_else(|| format!("{}.lock", socket));

        create_parent(Path::new(&socket));
        create_parent(Path::new(&lock));

        process::exit(server::run(server::Config {
            socket: PathBuf::from(socket),
            lock: PathBuf::from(lock),
            keep_alive: Duration::from_secs_f64(keep_alive),
            dir,
            projects_dir,
            workdir,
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
