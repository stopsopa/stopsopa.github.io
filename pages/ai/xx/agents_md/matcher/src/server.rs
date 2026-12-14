/*
 * The process behind a unix socket: rust implementation of the process side of
 * bash/socket/socket_on_demand/onDemandSocket.ts (lifecycle and protocol of its serve(), described at the top
 * of that file and in SERVER_AND_PROCESS.md next to it). createClient() from there and onDemandSocket.sh
 * work with it as it is. Matcher specific description: MATCHER.md "Process".
 *
 * Protocol (lines of json, "\n" terminated):
 *   request:    client connects, sends {"type":"request","data":...}
 *               process replies {"ok":true,"data":...} or {"ok":false,"error":"..."} and closes the connection.
 *   subscribe:  client connects, sends {"type":"subscribe"}, connection stays open,
 *               every line from the process is one event.
 *   status:     client connects, sends {"type":"status"}  (matcher only, not part of onDemandSocket.ts)
 *               process replies {"ok":true,"data":{"pid":..,"idle_ms":..,"keep_alive_ms":..,"left_ms":..}}
 *               and closes the connection. Doesn't restart the countdown.
 *   kill:       client connects, sends {"type":"kill"}  (matcher only, not part of onDemandSocket.ts)
 *               process replies {"ok":true,"data":{"pid":..}}, closes the connection and stops
 *               the same way as in 5. below, but with exit 1 (stopped by hand, not by itself)
 *
 * Lifecycle:
 *   1. exclusive non blocking flock on the lock file (AGENTS_MD_MATCHER_LOCK, default `${socket}.lock`).
 *      Taken -> other instance lives -> exit 0
 *   2. remove stale socket file, bind + listen
 *   3. load all snippets into memory (connections made in the meantime wait in the backlog), start the watcher
 *   4. one thread per connection, every incoming line (except "status") restarts the AGENTS_MD_MATCHER_KEEP_ALIVE_SEC countdown
 *   5. countdown fires (or cmd "stop"):
 *        a) remove the socket file (only when it is still ours) and release the lock
 *        b) for GRACE still accept connections made just before a)
 *        c) close subscribers, wait for responses in progress, exit 0 (exit 1 after {"type":"kill"})
 *   SIGINT / SIGTERM: remove the socket file, exit 0.
 *   Crash / kill -9: socket file stays (stale), lock is released by the kernel -> next instance cleans up in 2.
 */

use std::fs::{self, File, OpenOptions};
use std::io::{BufRead, BufReader, Write};
use std::net::Shutdown;
use std::os::raw::c_int;
use std::os::unix::fs::MetadataExt;
use std::os::unix::io::AsRawFd;
use std::os::unix::net::{UnixListener, UnixStream};
use std::panic::{self, AssertUnwindSafe};
use std::path::{Path, PathBuf};
use std::process;
use std::sync::atomic::{AtomicBool, AtomicI32, AtomicU64, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use std::thread;
use std::time::{Duration, Instant};

use crate::handler;
use crate::json::{self, Json};
use crate::log;
use crate::projects::Projects;
use crate::state::State;
use crate::watcher;

// how long connections are still accepted after the socket file was removed
const GRACE: Duration = Duration::from_millis(200);
// connection which is not a subscriber and is silent that long is closed
const IDLE_CONNECTION: Duration = Duration::from_secs(30);
// slow subscriber can't block the others longer than that
const PUBLISH_TIMEOUT: Duration = Duration::from_secs(1);
// how long the stop waits for responses in progress
const STOP_WAIT: Duration = Duration::from_secs(5);

// flock() of libc: no dependency only for that. Values are the same on macOS and Linux
const LOCK_EX: c_int = 2;
const LOCK_NB: c_int = 4;
const SIGINT: c_int = 2;
const SIGTERM: c_int = 15;

extern "C" {
    fn flock(fd: c_int, operation: c_int) -> c_int;
    fn signal(signum: c_int, handler: usize) -> usize;
}

// set by the signal handler (nothing else is safe to do there), read by the timer thread
static SIGNALED: AtomicBool = AtomicBool::new(false);

extern "C" fn on_signal(_signum: c_int) {
    SIGNALED.store(true, Ordering::SeqCst);
}

pub struct Config {
    pub socket: PathBuf,
    // lock file, taken before the socket is bound
    pub lock: PathBuf,
    pub keep_alive: Duration,
    // canonical path of AGENTS_MD_MATCHER_DIR/snippets
    pub dir: PathBuf,
    // canonical path of AGENTS_MD_MATCHER_DIR/projects, None = projects are not tracked
    pub projects_dir: Option<PathBuf>,
    // AGENTS_MD_WORKDIR: base of relative "project_dir" of projects
    pub workdir: PathBuf,
    // canonical path of AGENTS_MD_MATCHER_DIR/reports
    pub reports_dir: PathBuf,
}

// everything threads share
pub struct Shared {
    state: Mutex<State>,
    // open subscribe connections, id is only to remove the right one
    subscribers: Mutex<Vec<(u64, UnixStream)>>,
    next_id: AtomicU64,
    // moment of the last incoming line
    last_touch: Mutex<Instant>,
    // AGENTS_MD_MATCHER_KEEP_ALIVE_SEC, here only to answer {"type":"status"}
    keep_alive: Duration,
    stopping: AtomicBool,
    // set after cmd "stop" was answered
    stop_requested: AtomicBool,
    // exit code of the stop: 0, or 1 after {"type":"kill"}
    exit_code: AtomicI32,
    // requests being handled right now
    in_flight: AtomicUsize,
}

// a panic in one request must not block all the next ones
fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

impl Shared {
    pub fn state(&self) -> MutexGuard<'_, State> {
        lock(&self.state)
    }

    // (re)starts the idle countdown - called on every incoming line
    fn touch(&self) {
        *lock(&self.last_touch) = Instant::now();
    }

    // sends one event (json, without the new line) to all subscribers, broken connections are dropped
    pub fn publish(&self, event: &str) {
        let line = format!("{}\n", event);

        lock(&self.subscribers).retain_mut(|(_, stream)| stream.write_all(line.as_bytes()).is_ok());
    }
}

// (device, inode) of the socket file - to know later if the file under that path is still the one we created
fn identity(path: &Path) -> Option<(u64, u64)> {
    fs::symlink_metadata(path).ok().map(|m| (m.dev(), m.ino()))
}

/**
 * Removes the socket file, but only when it is the file this process created. After the lock is released
 * (or when somebody removed our files by hand) another instance can own that path already.
 */
fn remove_socket(path: &Path, owned: Option<(u64, u64)>) {
    if owned.is_some() && identity(path) == owned {
        let _ = fs::remove_file(path);
    }
}

// one line of the response, errors of the write don't matter: the client will send the request again
fn respond(stream: &mut UnixStream, line: &str) {
    let _ = stream.write_all(format!("{}\n", line).as_bytes());
}

// one connection: one request, or a subscription which lives until the client closes it
fn connection(mut stream: UnixStream, shared: &Shared) {
    let _ = stream.set_read_timeout(Some(IDLE_CONNECTION));

    let mut reader = match stream.try_clone() {
        Ok(clone) => BufReader::new(clone),
        Err(_) => return,
    };

    let mut line = String::new();

    match reader.read_line(&mut line) {
        Ok(0) | Err(_) => return,
        Ok(_) => {}
    }

    let parsed = json::parse(line.trim());

    /*
     * {"type":"status"}: how long the process is idle and how long it is going to live.
     * The only message which doesn't restart the countdown: asking about the status must not keep the
     * process alive (the UI polls it). Answered here, without the state: it never waits for a request in progress.
     */
    let is_status = match &parsed {
        Ok(message) => message.get("type").and_then(|v| v.as_str()) == Some("status"),
        Err(_) => false,
    };

    if is_status {
        let idle = lock(&shared.last_touch).elapsed();

        respond(
            &mut stream,
            &format!(
                "{{\"ok\":true,\"data\":{{\"pid\":{},\"idle_ms\":{},\"keep_alive_ms\":{},\"left_ms\":{}}}}}",
                process::id(),
                idle.as_millis(),
                shared.keep_alive.as_millis(),
                shared.keep_alive.saturating_sub(idle).as_millis()
            ),
        );

        return;
    }

    /*
     * {"type":"kill"}: stop now, with exit 1 ("stop" button of the UI). Like "status" it is answered here,
     * without the state, and it is sent straight to the socket: on demand clients would start the process
     * only to stop it. The stop itself is the normal one (thread in run()): responses in progress are finished.
     */
    let is_kill = match &parsed {
        Ok(message) => message.get("type").and_then(|v| v.as_str()) == Some("kill"),
        Err(_) => false,
    };

    if is_kill {
        log("kill requested");

        respond(&mut stream, &format!("{{\"ok\":true,\"data\":{{\"pid\":{}}}}}", process::id()));

        shared.exit_code.store(1, Ordering::SeqCst);

        shared.stop_requested.store(true, Ordering::SeqCst);

        return;
    }

    shared.touch();

    let message = match parsed {
        Ok(message) => message,
        Err(_) => {
            respond(&mut stream, "{\"ok\":false,\"error\":\"invalid json\"}");

            return;
        }
    };

    if message.get("type").and_then(|v| v.as_str()) == Some("subscribe") {
        if shared.stopping.load(Ordering::SeqCst) {
            return;
        }

        let id = shared.next_id.fetch_add(1, Ordering::SeqCst);

        if let Ok(clone) = stream.try_clone() {
            let _ = clone.set_write_timeout(Some(PUBLISH_TIMEOUT));

            lock(&shared.subscribers).push((id, clone));
        }

        // nothing is expected from a subscriber, reading only detects the end of the connection
        let _ = stream.set_read_timeout(None);

        loop {
            line.clear();

            match reader.read_line(&mut line) {
                Ok(0) | Err(_) => break,
                Ok(_) => shared.touch(),
            }
        }

        lock(&shared.subscribers).retain(|(subscriber, _)| *subscriber != id);

        return;
    }

    shared.in_flight.fetch_add(1, Ordering::SeqCst);

    let null = Json::Null;

    let data = message.get("data").unwrap_or(&null);

    // (answer, event for subscribers when the state changed, stop requested)
    let result = panic::catch_unwind(AssertUnwindSafe(|| {
        let mut state = shared.state();

        let before = state.version;

        let answer = handler::handle(&mut state, data);

        let event = if state.version == before {
            None
        } else {
            Some(handler::changed_event(&state))
        };

        (answer, event, state.stop_requested)
    }));

    match result {
        Ok((answer, event, stop)) => {
            respond(&mut stream, &format!("{{\"ok\":true,\"data\":{}}}", answer));

            if let Some(event) = event {
                shared.publish(&event);
            }

            if stop {
                shared.stop_requested.store(true, Ordering::SeqCst);
            }
        }
        Err(_) => {
            log(&format!("error: request panicked: {}", line.trim()));

            respond(&mut stream, "{\"ok\":false,\"error\":\"internal error of matcher, see its log\"}");
        }
    }

    shared.in_flight.fetch_sub(1, Ordering::SeqCst);
}

/**
 * Runs the whole lifecycle described at the top. Returns only when the process should exit with an error
 * (the message is already in the log), otherwise the process ends inside with exit code 0.
 */
pub fn run(config: Config) -> i32 {
    let socket = config.socket;

    // ---- 1. lock
    let lock_path = config.lock;

    let lock_file: File = match OpenOptions::new().read(true).write(true).create(true).open(&lock_path) {
        Ok(file) => file,
        Err(e) => {
            log(&format!("error: can't open lock=>{}<: {}", lock_path.display(), e));

            return 1;
        }
    };

    if unsafe { flock(lock_file.as_raw_fd(), LOCK_EX | LOCK_NB) } != 0 {
        log(&format!("lock=>{}< is taken, other instance runs", lock_path.display()));

        return 0;
    }

    // dropping the file releases the lock
    let lock_file: Arc<Mutex<Option<File>>> = Arc::new(Mutex::new(Some(lock_file)));

    // ---- 2. socket. We hold the lock = no other instance is alive = whatever is there is stale
    let _ = fs::remove_file(&socket);

    let listener = match UnixListener::bind(&socket) {
        Ok(listener) => listener,
        Err(e) => {
            log(&format!("error: can't bind socket=>{}<: {}", socket.display(), e));

            return 1;
        }
    };

    let owned = identity(&socket);

    // ---- 3. state
    let shared = Arc::new(Shared {
        state: Mutex::new(State::new(
            config.dir.clone(),
            Projects::new(config.projects_dir.clone(), config.workdir.clone()),
            config.reports_dir.clone(),
        )),
        subscribers: Mutex::new(Vec::new()),
        next_id: AtomicU64::new(1),
        last_touch: Mutex::new(Instant::now()),
        keep_alive: config.keep_alive,
        stopping: AtomicBool::new(false),
        stop_requested: AtomicBool::new(false),
        exit_code: AtomicI32::new(0),
        in_flight: AtomicUsize::new(0),
    });

    {
        let started = Instant::now();

        let mut state = shared.state();

        // directories of the snippets dir left empty by something else than matcher (crud.rs sweep_empty_dirs())
        let removed = crate::crud::sweep_empty_dirs(&config.dir);

        if removed > 0 {
            log(&format!("{} empty directories removed from >{}<", removed, config.dir.display()));
        }

        state.sync_all();

        log(&format!(
            "loaded {} files ({} invalid) from >{}< in {} ms",
            state.len(),
            state.errors().len(),
            config.dir.display(),
            started.elapsed().as_millis()
        ));

        match &config.projects_dir {
            Some(projects_dir) => {
                state.projects.sync_all();

                log(&format!(
                    "loaded {} projects from >{}<, workdir >{}<",
                    state.projects.len(),
                    projects_dir.display(),
                    config.workdir.display()
                ));
            }
            None => log("AGENTS_MD_MATCHER_DIR not set: projects are not tracked, cmd \"projects\" answers 500"),
        }
    }

    // has to live as long as the process: dropping it stops watching
    let _watcher = match watcher::start(shared.clone()) {
        Ok(watcher) => Some(watcher),
        Err(e) => {
            log(&format!(
                "error: can't watch >{}< ({}), changes made outside of matcher need cmd \"sync\"",
                config.dir.display(),
                e
            ));

            None
        }
    };

    unsafe {
        signal(SIGINT, on_signal as extern "C" fn(c_int) as usize);
        signal(SIGTERM, on_signal as extern "C" fn(c_int) as usize);
    }

    log(&format!(
        "listening on socket=>{}< keepAliveSec=>{}<",
        socket.display(),
        config.keep_alive.as_secs_f64()
    ));

    shared.touch();

    // ---- 5. timer thread: signals, idle stop, cmd "stop"
    {
        let shared = shared.clone();
        let socket = socket.clone();
        let lock_file = lock_file.clone();
        let keep_alive = config.keep_alive;

        thread::spawn(move || loop {
            thread::sleep(Duration::from_millis(100));

            if SIGNALED.load(Ordering::SeqCst) {
                log("signal received, stopping");

                remove_socket(&socket, owned);

                process::exit(0);
            }

            let idle = lock(&shared.last_touch).elapsed() >= keep_alive;

            if !idle && !shared.stop_requested.load(Ordering::SeqCst) {
                continue;
            }

            if idle {
                log(&format!("idle for {} sec", keep_alive.as_secs_f64()));
            }

            log("stopping");

            shared.stopping.store(true, Ordering::SeqCst);

            // socket file and lock always go together
            remove_socket(&socket, owned);

            *lock(&lock_file) = None;

            thread::sleep(GRACE);

            for (_, stream) in lock(&shared.subscribers).drain(..) {
                let _ = stream.shutdown(Shutdown::Both);
            }

            let waiting = Instant::now();

            while shared.in_flight.load(Ordering::SeqCst) > 0 && waiting.elapsed() < STOP_WAIT {
                thread::sleep(Duration::from_millis(10));
            }

            log("stopped");

            process::exit(shared.exit_code.load(Ordering::SeqCst));
        });
    }

    // ---- 4. connections
    for stream in listener.incoming() {
        match stream {
            Ok(stream) => {
                let shared = shared.clone();

                thread::spawn(move || connection(stream, &shared));
            }
            Err(e) => log(&format!("error: accept failed: {}", e)),
        }
    }

    0
}
