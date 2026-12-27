# Server and process behind a socket on demand

| file                                   | what it is                                                                                                   |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `onDemandSocket.ts`                    | **the reusable library**, uses `lib/cli.ts`. `createClient()` + `serve()`                                    |
| `onDemandSocket.sh`                    | shell equivalent of `createClient().request()`: json on stdin -> process -> one line out                     |
| `demoServer.ts`                        | consumer: http server, talks to the process only through `createClient()`                                    |
| `demoProcess.ts`                       | the process behind the socket, built with `serve()`. Stops after `KEEP_ALIVE_SEC`                            |
| `demoDashboard.html`                   | page served by `demoServer.ts`: live state of the process + buttons to send requests                         |
| `pages/ai/xx/agents_md/cli/matcher.sh` | like onDemandSocket.ts spawns one instance, makes a request and leaves matcher running for soncecutive calls |

# mental model - livecycle

```
curl -> demoServer.ts (lives long) --- unix socket ---> demoProcess.ts (lives only when needed)
           createClient()                                  serve()
```

- server never starts the process explicitly and never asks "is it running?". It just calls `client.request(data)`
- `request()` tries to connect. Nobody listens -> library spawns the process (with `cli()` from `lib/cli.ts`) and tries again
  with exponential backoff (25, 50, 100 ... max 1000 ms) until the response arrives or `timeoutMs` passes
- process takes a lock for the whole time its socket exists, so only one instance can live, no matter how many
  were spawned at the same moment
- every incoming message restarts `KEEP_ALIVE_SEC` countdown in the process. After that long silence it removes
  the socket and exits. The server doesn't know and doesn't care - next `request()` starts it again
- process can also talk to the server: `server.publish(data)` -> `client.subscribe(onEvent)`

# how to run the demo

```bash

# terminal 1: the server. Only this one we start by hand
NODE_OPTIONS= SOCKET=var/server_and_process.sock KEEP_ALIVE_SEC=10 PORT=8089 node --watch bash/socket/socket_on_demand/demoServer.ts

# browser: open the dashboard
open http://localhost:8089/
  # red box "process is NOT RUNNING" - nothing was started yet

# terminal 2: independent live check if the process is alive
# [d] trick: grep doesn't match itself. Empty screen = not running
watch -n 1 "ps aux | grep '[d]emoProcess.ts'"
  # watch is not preinstalled on macOS: brew install watch

# terminal 3 (optional): log of the process (its start / stop messages and handled requests)
# -F: file doesn't have to exist yet
tail -F var/server_and_process.sock.log

```

Now in the dashboard:

1. click **send request** - the process starts: box turns green, terminal 2 shows the process.
   The line in the log is bold = slow request, it includes start of the process
2. click again a few times - the same pid, count grows, requests take ~1 ms, countdown bar is refilled by each one
3. stop clicking and watch the bar - after `KEEP_ALIVE_SEC` (10) box turns red, terminal 2 is empty again
4. click **send request** again - new process: new pid, count from 1. Nothing was lost, the request was only slower
5. switch on **Send request automatically** (every 3 sec) - the process lives as long as the checkbox is on.
   Switch it off - it stops 10 sec later
6. **request which throws in the process** - error comes back, no retry, the process stays alive
7. **crash the process (kill -9)** - box turns red at once, stale socket file stays
   (`ls -la var/server_and_process.sock`). Next request: new process takes the lock, removes the stale file, binds
8. wait until the process stops, click **20 parallel requests** - all answered by one pid
9. restart the server (ctrl+c in terminal 1, start again) - the process is a child of the server (started with
   `cli()` from `lib/cli.ts`), so it stops together with it. Next request starts new one

Json both ways:

10. **Send json** - edit the textarea, send. In the log: `sent` line (browser added `addedByBrowser`) and
    `received` line: the same object with `addedByServer`, `addedByProcess`, `addedByServerOnTheWayBack`,
    `addedByBrowserOnTheWayBack`. Everybody on the way decodes json, adds own key, encodes again
11. blue `from process` lines - the process talks on its own every 4 sec (`server.publish()` -> `client.subscribe()`
    -> SSE -> browser), also decoded and extended by the server (`addedByServer`) and the browser (`addedByBrowser`)
12. don't send anything and watch: blue lines keep coming, but the countdown bar goes down and the process stops.
    Messages **from** the process don't restart `KEEP_ALIVE_SEC`, only messages **to** it do

The same without the browser:

```bash

# process is not running - this request starts it
curl "localhost:8089/ask?msg=hello"
  # {"tookMs":150,"response":{"msg":"hello","addedByServer":{...},"addedByProcess":{"pid":1234,"count":1,"uptimeSec":0},"addedByServerOnTheWayBack":{...}}}

# any json object: POST
curl -X POST -d '{"msg":"hello","items":[1,2,3]}' "localhost:8089/ask"
  # tookMs: includes start of the process
  # terminal 3: "[process 1234] ... listening on ..."
  # terminal 1: "spawning: ...", "subscribed (process is alive)"

# again within 10 sec - the same process (the same pid, count grows = state lives), tookMs ~1
curl "localhost:8089/ask?msg=hello"

# is the process running?
ls -la var/server_and_process.sock*
ps aux | grep socket_on_demand/demoProcess.ts | grep -v grep

# keep talking - process lives as long as requests keep coming (each one restarts the countdown)
for i in $(seq 1 15); do curl "localhost:8089/ask?msg=${i}"; sleep 1; done

# wait 10 sec
  # terminal 3: "idle for 10 sec", "stopping", "stopped"
  # terminal 1: "subscription closed (process stopped)"
  # socket file is gone, process is gone, the server still runs

# first request after the stop - new process (new pid, count from 1), nothing lost, only tookMs is bigger
curl "localhost:8089/ask?msg=after_stop"

# error thrown by the handler in the process - http 500 with "fromProcess":true, no retry, process stays alive
curl "localhost:8089/ask?msg=error"

# process dies like after kill -9 (after sending the response): stale socket file stays, lock is released by kernel
curl "localhost:8089/ask?msg=crash"
ls -la var/server_and_process.sock
# next request: connect is refused (stale file) -> spawn -> new process takes the lock, removes stale file, binds
curl "localhost:8089/ask?msg=after_crash"

# 20 parallel requests while the process is not running (wait 10 sec first) - all answered by one pid
for i in $(seq 1 20); do curl -s "localhost:8089/ask?msg=parallel_${i}" & done; wait

# only one instance can live: start second one by hand while the first runs - it exits at once
curl "localhost:8089/ask?msg=hello"
NODE_OPTIONS= SOCKET=var/server_and_process.sock KEEP_ALIVE_SEC=10 node bash/socket/socket_on_demand/demoProcess.ts
  # "[process ...] lock=>var/server_and_process.sock.lock< is taken, other instance runs"

# drop test: 100 requests with pauses around KEEP_ALIVE_SEC, so they hit all stop / start races
# restart the server (terminal 1) with KEEP_ALIVE_SEC=1 first. Should print 100
for i in $(seq 1 100); do
  curl -s "localhost:8089/ask?msg=drop_test_${i}"
  sleep "0.$((RANDOM % 10))"; sleep 0.6
done | grep -c '"response"'

# restart of the server (ctrl+c in terminal 1, start it again) stops also the process - it is its child.
#   -> next request starts new one

```

# how to reason about it

## Why no request is lost

One rule in `request()`:

> request is done only when the complete response arrived. Anything else -> make sure the process runs, send again

| what happens                                     | what `request()` sees            | what it does          |
| ------------------------------------------------ | -------------------------------- | --------------------- |
| process not running, no socket file              | `ENOENT`, nothing was sent       | spawn, backoff, again |
| stale socket file after crash                    | `ECONNREFUSED`, nothing was sent | spawn, backoff, again |
| process just starting (spawned by other request) | `ENOENT` for a moment            | backoff, again        |
| process is stopping (`KEEP_ALIVE_SEC` passed)    | `ENOENT`                         | spawn, backoff, again |
| process died in the middle of the request        | closed without response          | spawn, backoff, again |
| handler in the process threw                     | complete response `ok: false`    | throws, **no retry**  |
| nothing works for `timeoutMs`                    | -                                | throws                |

WARNING: "send again" means the process can get the same request twice (died after handling, before responding).
Requests should be idempotent. If they are not: `retryAfterSent: false` - then only attempts which failed before
anything was sent are repeated, the rest throws.

## Lock: who is allowed to own the socket

The library spawns without any coordination (20 parallel requests, two different servers...). Safety is on the
process side, in `serve()`:

1. take exclusive non blocking lock on `${socket}.lock`. Taken -> other instance lives -> exit
2. we have the lock -> nobody is alive -> socket file (if any) is stale -> remove it, bind, listen
3. hold the lock as long as the socket file exists

The lock is released by the kernel when the process dies (also `kill -9`), so unlike the socket file it can't go
stale. This is "Safe startup sequence of a server" from [../WORKING_WITH_SOCKETS.md](../WORKING_WITH_SOCKETS.md).

Node has no `flock()`, so: macOS / BSD - `open()` with `O_EXLOCK` flag (real flock, taken on open),
Linux - bind of abstract socket (not tested). `${socket}.lock` file is never removed.

## Stop after KEEP_ALIVE_SEC without losing anything

1. remove socket file **and** release the lock - new clients get `ENOENT` and spawn new instance,
   which can start at once
2. for 200 ms still accept connections which were made just before 1.
3. close subscribers, stop listening, finish responses in progress, exit

For a moment two instances can live: the old one finishing its last responses and the new one already serving.
That is fine - the old one doesn't own anything on disk anymore.

Even without points 2 and 3 nothing would be lost (the rule above: no response -> send again),
they only save that retry.

## Subscription is passive

`client.subscribe()` never spawns the process - otherwise the process would never stop.
Process gone -> subscriber quietly tries to reconnect (one failed connect per second at most) and reconnects
at once after any successful `request()`. Events published while nobody is subscribed are gone - it is a live
stream, not a queue. Need an answer for sure -> use `request()`.

## Exponential backoff

Pause between attempts of one `request()`: `initialMs`, then `* factor`, up to `maxMs` (default 25, 50, 100, 200,
400, 800, 1000, 1000 ...). Process which starts fast is reached fast, broken one is not hammered.
Spawning is limited separately: not more often than once per `spawnIntervalMs` (default 1000) for the whole client.

# using the library

Consumer:

```ts
import { createClient } from "./onDemandSocket.ts";

const client = createClient({
  socket: "var/my.sock",
  // program, args, options: passed as they are to cli() from lib/cli.ts - everything from there works
  // (env, inheritEnv, pwd, stdin, sub() in args, onStdout, onStderr)
  spawn: {
    program: "path/to/binary", // anything: node, rust binary, shell script
    args: ["--serve", "var/my.sock"],
    options: {
      env: { KEEP_ALIVE_SEC: "60" }, // merged over process.env, undefined value = removed
      onStdout: (chunk) => process.stdout.write(chunk),
      onStderr: (chunk) => process.stderr.write(chunk),
    },
    onExit: ({ code, signal, stdout, stderr }) => {}, // result of cli() when an instance ends
  },
  timeoutMs: 10000,
  backoff: { initialMs: 25, maxMs: 1000, factor: 2 },
});

const data = await client.request({ any: "json" });

const unsubscribe = client.subscribe((event) => console.log(event));
```

Process in node:

```ts
import { serve } from "./onDemandSocket.ts";

const server = await serve({
  socket: process.env.SOCKET,
  keepAliveSec: 60,
  onRequest: async (data) => ({ echo: data }), // throw = error for the client
});

if (server) {
  server.publish({ any: "json" });
} else {
  process.exit(0); // other instance runs
}
```

Process in other language (rust ...): implement the lifecycle (lock, stale socket removal, idle stop) and the
protocol below, then `createClient()` works with it as it is.
Real example: `pages/ai/xx/agents_md/matcher/src/server.rs` (described in `MATCHER.md` next to it).

Consumer in shell: `onDemandSocket.sh` - the same idea as `client.request()` (no response -> start the process,
send again with backoff), one request per call. Json of the request on stdin, command which starts the process
as arguments, the response line (`{"ok":true,"data":...}`) on stdout, exit code `0` only for `"ok":true`:

```bash
echo '{"msg":"hello"}' | SOCKET=var/server_and_process.sock KEEP_ALIVE_SEC=10 NODE_OPTIONS= \
  /bin/bash bash/socket/socket_on_demand/onDemandSocket.sh node bash/socket/socket_on_demand/demoProcess.ts
  # {"ok":true,"data":{"msg":"hello","addedByProcess":{"pid":1234,"count":1,"uptimeSec":0}}}
```

Differences to `createClient()`: needs `nc`, the process is started detached (`nohup`, it outlives the script,
output appended to `${SOCKET}.log`), no subscribe. Details at the top of the script.

## Protocol

Lines of json, `\n` terminated.

```
request (one per connection):
  client:  {"type":"request","data":...}
  process: {"ok":true,"data":...}          or  {"ok":false,"error":"message"}
  process closes the connection

subscribe (connection stays open):
  client:  {"type":"subscribe"}
  process: any json, one event per line, whenever it wants
```

By hand:

```bash
echo '{"type":"request","data":{"msg":"by hand"}}' | nc -U var/server_and_process.sock
echo '{"type":"subscribe"}' | nc -U var/server_and_process.sock
```

NOTICE: `nc` doesn't start the process - that is the job of `createClient()`. And both count as incoming
messages, so they restart the countdown.
