# Node server talking to a daemon behind a socket on demand

Design notes. Generic implementation of option A (library + demo): [/viewer.html?file=%2Fbash%2Fsocket%2Fsocket_on_demand%2FSERVER_AND_PROCESS.md](/viewer.html?file=%2Fbash%2Fsocket%2Fsocket_on_demand%2FSERVER_AND_PROCESS.md).
The rust side is not implemented.

## The case

- **consumer**: our node server (`server.ts` -> `pages/ai/xx/agents_md/express/index.ts`), lives long
- **daemon**: program expensive to start (rust `matcher` reads the whole library of snippets on every execution).
  We want it to load once, keep the state in memory and answer many requests
- both always on the same machine -> no http, unix socket
- nobody manages lifecycle of the daemon: it is started by the first request and stops itself after `KEEP_ALIVE_SEC`
  without requests. Next request starts it again
- **no request can be lost**, also the one which hits the daemon just when it is stopping or not running

Short answer: feasible, the same technique as `send.sh` + `server.ts` in this directory
(theory: "Socket on demand", technique 2 in [../WORKING_WITH_SOCKETS.md](../WORKING_WITH_SOCKETS.md)).
It is even simpler and safer than the shell version, for two reasons described below:
node sees exact connect errors, and request/response gives us an ack.

## Can node "just try to connect"?

Yes - and that is exactly the right thing to do. There is no separate "is the daemon running?" step.
The connection attempt is the check:

1. `net.connect(SOCKET)`
2. connected -> send the request
3. `ENOENT` (no file) / `ECONNREFUSED` (stale file, nobody listens) -> nothing was sent, so nothing is lost ->
   spawn the daemon detached -> wait a moment -> go to 1

What is different from `send.sh`:

|                          | `send.sh` (nc)                   | node                                              |
| ------------------------ | -------------------------------- | ------------------------------------------------- |
| connect failed?          | guess from exit code of `nc`     | exact error code, before any byte is written      |
| was the message handled? | unknown, one way stream          | known: response arrived = handled (ack)           |
| safe to send again?      | no (could duplicate log lines)   | yes, matcher only reads - requests are idempotent |
| many callers at once     | many processes, redundant spawns | one process, spawn can be shared                  |

## Why no request is lost

One rule on the client side covers every case:

> **Request is done only when the complete response arrived. Anything else -> make sure the daemon runs, send again.**

It is safe because requests to matcher change nothing (idempotent), so sending the same one twice is harmless.

| what happens                                            | client sees                            | result                          |
| ------------------------------------------------------- | -------------------------------------- | ------------------------------- |
| daemon not running, no socket file                      | `ENOENT`                               | spawn, retry                    |
| daemon crashed earlier, stale socket file               | `ECONNREFUSED`                         | spawn, retry                    |
| daemon is just starting (other request spawned it)      | `ENOENT` / `ECONNREFUSED` for a moment | retry                           |
| daemon is stopping (`KEEP_ALIVE_SEC` just passed)       | `ENOENT`, or EOF without response      | spawn, retry                    |
| daemon crashed in the middle of our request             | EOF / `ECONNRESET` without response    | spawn, retry                    |
| daemon answered with an application error (`ok: false`) | complete response                      | **no retry**, pass the error up |

So the first request after a long silence is not special: it fails to connect, starts the daemon, is sent again.
The only visible effect is that it takes longer (start + loading of files).

Limit number of retries / total time (e.g. 3 attempts or 10 sec), then return an error to the http client -
otherwise a daemon which crashes on start means an endless loop.

## Protocol

Simplest thing which gives an ack: **one request per connection, one line of json each way**.

```
client: connect
client: {"id":"1","cmd":"match","md_file":"/abs/AGENTS.md","min_similarity":50}\n
daemon: {"id":"1","ok":true,"result":{ ...what matcher prints today... }}\n
daemon: close
```

- error: `{"id":"1","ok":false,"error":"matcher error: ..."}\n` - replaces exit code `1` + stderr of the cli
- complete response = buffer ends with `\n` and parses as json. Connection closed before that = no response = retry
- connecting to unix socket costs microseconds, so no need for a persistent connection, pool or multiplexing.
  One connection per request is the easiest to recover: broken connection = exactly one broken request
- useful extra commands: `ping` (health check), `shutdown` (see "Things to remember")
- paths in requests should be absolute: working directory of the daemon is whatever it was when it was spawned

HTTP over the socket would work the same way (lifecycle is identical), but it needs http library on the rust side
only to get framing and status which two lines above already give.

## Daemon side (rust)

Add a mode to the existing binary, e.g. `matcher --serve var/matcher.sock`. The cli modes stay as they are.

Startup - the "Safe startup sequence of a server" from ../WORKING_WITH_SOCKETS.md, rust can do it fully
(`flock` is available: `File::try_lock()` in std of new rust, or `libc::flock`):

1. take exclusive non blocking lock on `var/matcher.lock`. Not acquired -> other daemon lives -> exit `0`
2. remove `var/matcher.sock` (we hold the lock, so it is stale)
3. `bind` + `listen`
4. **only now** load the library (the slow part)
5. accept loop: read line, handle, write line, close

Point 4 after point 3 is important: clients can connect as soon as the socket listens, their requests wait in
the kernel (backlog + buffer) and are answered when loading is done. Client doesn't have to poll for 5 seconds,
it just waits for the response a bit longer.

Idle stop: timestamp of the last request, checked by a timer (or accept with timeout).
After `KEEP_ALIVE_SEC` of silence:

1. remove the socket file - new clients get `ENOENT` from now
2. accept everything which is still in the backlog and answer it
3. exit (lock is released by the kernel)

Even when this sequence is done carelessly (exit with requests in the backlog), the rule from
"Why no request is lost" covers it: client gets EOF without response and sends again. Graceful stop only saves
that one retry.

Between 1 and 3 the old daemon still holds the lock, so a freshly spawned one exits at once. That is fine:
client keeps retrying (and respawning once per second), the window is milliseconds.

### State of the files

The price of living long: the daemon has to notice that snippets changed. Options, from the simplest:

- per request: `stat` all known files + list the directory, reload only what has different mtime / size.
  Thousands of `stat` calls are still far cheaper than reading and parsing everything. Start with this
- our express `snippet` CRUD endpoints send `{"cmd":"invalidate","snippet":"..."}` after every change -
  covers only changes made through our server, not manual edits
- file watcher (crate `notify`) - the most efficient, the most code, one more dependency

## Node side

Sketch (not tested). One helper, the rest of express code just calls `request()`:

```ts
import net from "node:net";
import fs from "node:fs";
import { spawn } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";

const SOCKET = "var/matcher.sock";
const BIN = "pages/ai/xx/agents_md/matcher/target/release/matcher";

// one attempt: connect, send one line, read one line. Rejects when there is no complete response
function attempt(req: object): Promise<any> {
  return new Promise((resolve, reject) => {
    let buf = "";
    const c = net.connect(SOCKET);
    c.setTimeout(30_000, () => c.destroy(new Error("timeout")));
    c.on("connect", () => c.write(JSON.stringify(req) + "\n"));
    c.on("data", (d) => (buf += d));
    c.on("end", () => {
      try {
        if (!buf.endsWith("\n")) throw new Error("connection closed without response");
        resolve(JSON.parse(buf));
      } catch (e) {
        reject(e);
      }
    });
    c.on("error", reject);
  });
}

// detached + unref + no shared stdio = daemon survives restart of the node server
function spawnDaemon() {
  const log = fs.openSync("var/matcher.log", "a");
  spawn(BIN, ["--serve", SOCKET], {
    detached: true,
    stdio: ["ignore", log, log],
    env: { ...process.env, KEEP_ALIVE_SEC: "60" },
  }).unref();
  fs.closeSync(log);
}

let lastSpawn = 0;

export async function request(req: object) {
  const deadline = Date.now() + 10_000;
  while (true) {
    try {
      return await attempt(req); // also { ok: false } lands here - application error, no retry
    } catch (e) {
      if (Date.now() > deadline) throw e;
      // module level lastSpawn = 20 parallel requests spawn one daemon, not 20
      if (Date.now() - lastSpawn > 1000) {
        lastSpawn = Date.now();
        spawnDaemon();
      }
      await sleep(50);
    }
  }
}
```

Notes:

- no lock and no pid file in node. Extra spawns are harmless, the lock inside the daemon lets only one live
- `detached: true` + `.unref()` + stdio not shared with the parent: `node --watch` restarts our server on every
  change, the daemon keeps running with its loaded state. That is the main reason to use a socket here at all
  (see option B below)
- `KEEP_ALIVE_SEC` matters only for the call which really starts the daemon

## Options compared

| option                                                                     | lifecycle managed by  | request lost when daemon is down?                                  | verdict                                                   |
| -------------------------------------------------------------------------- | --------------------- | ------------------------------------------------------------------ | --------------------------------------------------------- |
| **A. lazy spawn by the client + retry** (above)                            | nobody (self managed) | no - connect fails before send, ack + retry for the rest           | **recommended**                                           |
| B. child process of node, talk via stdin / stdout                          | node server           | no - node knows when the child is dead                             | simplest, but dies with every restart of node             |
| C. socket activation (launchd / systemd)                                   | OS supervisor         | no - kernel holds the connection until daemon is up                | the most robust, but config per OS outside of the project |
| D. node owns the listening socket, passes it to the daemon as inherited fd | node server           | no - connections wait in the backlog of the socket node keeps open | C done by hand: a lot of code, no gain over A             |
| E. http server (tcp port or unix socket)                                   | the same as A         | the same as A                                                      | A with heavier protocol, needs http stack in rust         |
| F. status quo: cli per request                                             | -                     | -                                                                  | reads everything every time - the problem we solve        |

### B in more detail - worth considering, because there is no socket at all

`spawn(BIN, ["--serve-stdio"])` and the same lines of json through stdin / stdout of the child.

- pros: no socket file, no stale file, no lock, no retry on connect. Child gets EOF on stdin when node dies,
  so it never leaks. Node sees `exit` event, respawns on the next request
- cons:
  - child dies on every restart of node (`--watch` in dev = on every saved file) -> the expensive loading again
    and again. With a socket the daemon survives
  - one pipe = requests have to be matched with responses by `id` (or queued one at a time)
  - only this one node process can talk to it. With a socket also cli, other scripts, `nc -U` for debugging

When the node server is restarted rarely, B is less code. In this project (`node --watch`) A wins.

## Things to remember

- **new binary, old daemon**: after `xx compile` the old daemon still runs for up to `KEEP_ALIVE_SEC`.
  Fix: `compile.sh` sends `{"cmd":"shutdown"}` (ignore failure), or the daemon compares mtime of its own binary
  on every request and exits when it changed (client then retries and starts the new one)
- **env of the daemon is frozen at spawn**: `AGENTS_MD_SNIPPETS_DIR` and the like. Better send them inside
  every request than rely on env - the daemon can then serve many directories and never has stale config
- **socket path max ~104 bytes** on macOS - `var/matcher.sock` relative to the project root is fine, deep absolute
  path may not be
- **timeouts**: per attempt (hung daemon) and total (crash loop), both in the sketch
- **stderr of the daemon** goes to a log file, client never needs it - errors come back in the response
- **tests**: `KEEP_ALIVE_SEC=1` + requests in a loop with pauses around 1 sec hits all stop / start races quickly
  (the same idea as "drop test" in README.md of this directory)
