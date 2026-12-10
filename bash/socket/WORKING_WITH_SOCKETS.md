# go back

[/viewer.html?file=bash/socket/README_REALLY_START_HERE.md](/viewer.html?file=bash/socket/README_REALLY_START_HERE.md)

# Working with unix sockets

Compact notes about unix domain sockets (`AF_UNIX`), focused on lifecycle and usage from shell scripts.

## Mental model

- Socket file on disk is **only an address** (a name), not a storage. No data ever lands in that file.
- Data lives in kernel buffers of an **established connection** between two live processes.
- No server process listening = nothing behind the path = nothing can be sent.

## What is created first: socket or server?

Server creates the socket. There is no separate "create socket" step.

1. server: `socket()` - gets file descriptor
2. server: `bind(path)` - **this creates the socket file**
3. server: `listen()` - from now on clients can connect (kernel queues them in backlog)
4. server: `accept()` - picks connections one by one
5. client: `connect(path)` - needs existing file **and** live listening process

Requirements: parent directory must exist, path max ~104 bytes on macOS (~108 on Linux) - keep paths short.

## Do we need to remove the path first?

Yes. `bind()` fails with `EADDRINUSE` when anything exists under that path, also leftover socket file of dead server.
Kernel never removes the file on its own - not on `close()`, not on crash.

Blind `rm -f "$SOCK"` before bind is common but steals the address from a running server (it keeps running, nobody can
reach it anymore). So removing has to be guarded.

### Who does it: server, not client

Whole procedure below belongs to the **server**. Server owns the socket file: creates it, removes stale one, cleans up
on exit.

Client never creates and never removes the socket file. Client only connects, and on `ENOENT` / `ECONNREFUSED` it
retries, fails, or (lazy spawn, see "Socket on demand") starts the server - and then the started server runs this
procedure itself. Client doesn't need the lock at all.

### Reserve a directory per server

Good idea: one private directory (`0700`) per server, everything of that server inside:

```
~/.cache/myapp/
  lock      # lock file, never removed
  sock      # the socket
  log       # stderr of the server
```

Lock a **file inside** the directory (`lock`), not the socket and not the directory itself: socket file is removed and
recreated, lock file stays forever so everybody always locks the same inode.

### Safe startup sequence of a server

1. `mkdir -p` the directory
2. take exclusive, non blocking `flock` on `lock` file
   - not acquired: other server is starting or running - exit
   - acquired: **never release it**, hold it for the whole life of the server
3. remove `sock` if it exists - we hold the lock, so no server is alive, so whatever is there is stale
4. `bind` + `listen`
5. on exit (`trap ... EXIT`) remove `sock`. Lock needs no cleanup - kernel releases it when the process dies

The lock is the "server is alive" signal:

- held = server alive (or just starting) - second server exits at once, touches nothing
- free = no server - `sock` is garbage, safe to remove

Works because kernel releases `flock` exactly when the process dies, also on crash and `kill -9` - lock can't go
stale, unlike the socket file. No connect probe needed, no guessing.

Non blocking is important: blocking `flock` would make second server wait until the first one dies (sometimes used
on purpose as cheap hot standby - second server takes over after crash of the first).

```bash
DIR="${HOME}/.cache/myapp"
mkdir -p "${DIR}"

# fd 9 stays open until the script exits = lock held for whole life of the server
exec 9>"${DIR}/lock"
flock -n 9 || { echo "server already running"; exit 1; }

rm -f "${DIR}/sock"
trap 'rm -f "${DIR}/sock"' EXIT

# ... bind + listen on "${DIR}/sock"
```

NOTICE: the lock belongs to the open file, and child processes inherit open files. Child which outlives the server
(background job, detached handler) keeps the lock held and blocks next server from starting. Close the descriptor
for such children: `./child.sh 9>&- &`.

### Which lock

- `flock` (syscall, or `flock` cli on Linux) - released by kernel on process death. This is what the procedure needs.
  NOTICE: `flock` cli is not preinstalled on macOS (`brew install flock`). Python has it builtin
  (`fcntl.flock(fd, LOCK_EX | LOCK_NB)`), node needs native package (e.g. `fs-ext`).
- lock dir (`mkdir "$DIR/lock.d"` - atomic, portable, pure shell) - **not** released on crash, goes stale the same way
  as the socket file. Can't be held for whole life, so it works only with the alternative below.

### Alternative: lock only during startup (not used in this document)

Described only because it is common in the wild. Lock is released right after `listen`, so it can't tell if a server
is alive. The listening socket becomes the "alive" signal and has to be probed:

1. take the lock
2. try to connect to `sock`
   - connected: other server is alive - release lock, exit
   - `ECONNREFUSED`: stale file - remove it
   - `ENOENT`: nothing there - fine
3. `bind` + `listen`
4. release the lock

Second server started later: gets the lock (it is free), connects successfully, exits. Safe - but only thanks to the
probe. Lock protects just the short "check + remove + bind" window against two servers starting at the same moment.

Why it is worse:

- release **and** no probe = second server removes `sock` of living server. First one keeps running but is
  unreachable - the same damage as blind `rm -f`
- probe can be wrong: alive but overloaded server (full backlog) may refuse or time out the connect and is taken
  for dead
- more steps, more code

Use it only when the lock can't be held for long, e.g. `mkdir` lock dir.

## What happens when server crashes?

- socket file stays (stale)
- connected clients: read gets EOF or `ECONNRESET`, write gets `EPIPE` (+ `SIGPIPE`)
- new clients: `ECONNREFUSED` (file exists, nobody listens) or `ENOENT` (no file)
- everything in kernel buffers and not yet processed is **lost**

Continuity is not given by the socket, it has to be built:

- supervisor restarts the server (launchd, systemd, `while true` loop)
- client retries connect with backoff and timeout
- request/response protocol with explicit ack - client treats request as done only after ack, otherwise resends
- requests idempotent (or with id), so resend is harmless
- when work can't be lost: server persists it to disk before sending ack

## Socket on demand (server started when client starts talking)

Three techniques:

1. **Socket activation** - supervisor owns the listening socket, starts the server on first connection and hands the
   socket over. Client connects always successfully, kernel holds the connection until server is up. Server can crash
   or exit when idle - socket stays alive in the supervisor.
   - macOS: launchd, `Sockets` key in plist (`man launchd.plist`)
   - Linux: systemd `.socket` + `.service` units, `systemd-socket-activate` for testing
2. **Client spawns the server lazily** - no supervisor needed. Used by tmux, `ssh -o ControlMaster=auto`, gpg-agent,
   `emacsclient -a ''`.
   1. client tries to connect
   2. on `ENOENT` / `ECONNREFUSED`: start server detached (`nohup ... &`). No lock on client side - server takes
      its own lock, so when many clients spawn it at once, all but one server exit immediately
   3. retry connect in a loop until it works or timeout
   4. server optionally exits itself after idle time
3. **inetd style** - small generic listener forks a handler per connection:
   `socat UNIX-LISTEN:/tmp/my.sock,fork,unlink-early EXEC:./handler.sh`. Listener runs all the time, but your logic
   runs only on demand, handler talks via stdin/stdout.

Sketch of technique 2 (not tested):

```bash
SOCK="/tmp/my.sock"

# true when something accepts connections on the socket
function alive {
  [ -S "${SOCK}" ] && nc -U "${SOCK}" </dev/null >/dev/null 2>&1
}

if ! alive; then
  nohup ./server.sh "${SOCK}" >>/tmp/my.server.log 2>&1 &
  for i in $(seq 1 50); do
    alive && break
    sleep 0.1
  done
fi

echo "request" | nc -U "${SOCK}"
```

Notice: the probe opens and closes empty connection - server has to tolerate that. Many clients starting at the same
time need no extra locking - lock held by the server (see "Safe startup sequence of a server") lets only one survive.

## How much can be sent? Can I send before server starts?

- Before server starts: **no**. `connect()` fails, there is nowhere to write. Socket is not a queue.
- After server's `listen()` but before `accept()`: yes - connection waits in backlog, data waits in kernel buffer.
- Stream socket (`SOCK_STREAM`): total amount unlimited. Kernel buffer is small (macOS ~8 KB, Linux ~200 KB), when it
  is full `write` **blocks** until server reads (backpressure). Nothing is dropped.
- Stream has no message boundaries: one `write` can arrive as many `read`s and the other way. Define framing: newline
  delimited (e.g. one JSON per line) or length prefix.
- Datagram socket (`SOCK_DGRAM`): boundaries kept, but max message size (macOS ~2 KB by default), no connection,
  send fails when nobody is bound.
- Need "send now, process later when server is up"? Socket is wrong tool - use spool directory, file with append, or
  real queue.

## Error handling

Log file is not the only way. Layers:

- **connect errors** - client sees them directly: exit code of `nc` / `socat` / `curl`. `ENOENT` and `ECONNREFUSED` =
  server down.
- **application errors** - put them in the protocol: server replies with status (`OK ...` / `ERR message`), client maps
  it to exit code. This is the main channel, client should never need to read server log.
- **server internal errors** - stderr, captured by supervisor or redirected to file / syslog.
- **hangs** - always use timeouts on client (`nc -w 5`, `socat -t 5`, `curl --max-time 5`).
- **peer gone** - handle `EPIPE` / EOF, in shell remember about `SIGPIPE` killing the script.

## Good practices

- socket in private directory with `0700` (`$XDG_RUNTIME_DIR`, `~/.cache/app/`), not world writable `/tmp` -
  permissions of directory and file are the access control
- short path (104 bytes limit)
- `flock` held for whole life of the server, stale socket removed under that lock, cleanup on exit (see above)
- run server under supervisor, prefer socket activation - removes stale file and startup race problems altogether
- simple text protocol, line based, with version and explicit status in response
- one request per connection unless performance matters - simplest to debug and to recover
- timeouts on both sides, server closes idle connections
- idempotent requests, client retries
- health check request (`ping` -> `pong`)
- debug by hand: `nc -U "$SOCK"`, `socat - UNIX-CONNECT:"$SOCK"`; list listeners: `lsof -U` (macOS), `ss -xl` (Linux)

## Helpers for shell

Bash has no builtin for unix sockets (`/dev/tcp/host/port` is TCP only). People use small tools, nobody goes raw:

| tool                          | use                                                                           |
| ----------------------------- | ----------------------------------------------------------------------------- |
| `nc -U path`                  | client, `nc -lU path` simple one connection server (preinstalled on macOS)    |
| `socat`                       | swiss army knife: client, forking server (`fork EXEC:`), proxy socket <-> tcp |
| `curl --unix-socket path url` | when server speaks HTTP over the socket (docker does)                         |
| `zsocket` (zsh/net/socket)    | zsh builtin module, client and server                                         |
| `systemd-socket-activate`     | Linux, run command with socket activation without unit files                  |
| launchd / systemd             | supervision + socket activation                                               |

Common pattern: shell is the **client** (`nc` / `socat` / `curl`), shell handler behind `socat ... fork EXEC:` for
simple servers. Server with state or concurrency: write it in node / python / go, shell is poor at it.

HTTP over unix socket is popular design choice (docker, podman): ready protocol with status codes, framing and
tooling (`curl`) for free.

## Guides

- Beej's Guide to Unix IPC, chapter "Unix Sockets" - fundamentals
- `man 4 unix` (macOS), `man 7 unix` (Linux) - exact semantics
- `man socat` + examples section - most of shell recipes
- `man launchd.plist` (`Sockets`), `man systemd.socket` - socket activation
- "systemd for Developers I" (Lennart Poettering, 0pointer.de) - why and how of socket activation
