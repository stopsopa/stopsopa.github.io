/**
 * onDemandSocket - reusable library for "process behind unix socket, started on demand".
 *
 * Why: some process is expensive to start (loads a lot of state), so we want it to live and answer many requests,
 * but nobody wants to manage its lifecycle. So: whoever wants to talk to it (client) starts it when it is not
 * running, and the process stops itself after KEEP_ALIVE_SEC without incoming messages.
 * Theory: bash/socket/WORKING_WITH_SOCKETS.md, demo and reasoning: SERVER_AND_PROCESS.md in this directory.
 *
 * Only dependency: lib/cli.ts (wrapper of child_process.spawn) - the process is started with cli().
 * Both sides in this one file:
 *
 * 1. createClient() - for the consumer (e.g. express server). Never fails only because the process is not running.
 *
 *      import { createClient, sub } from "./onDemandSocket.ts";
 *
 *      const client = createClient({
 *        socket: "var/my.sock",
 *        // what to run when nobody listens on the socket. These three are passed as they are to
 *        // cli(program, args, options) from lib/cli.ts - everything described there works here
 *        spawn: {
 *          program: process.execPath,
 *          args: ["path/to/process.ts"],
 *          options: {
 *            env: { SOCKET: "var/my.sock", KEEP_ALIVE_SEC: "60", NODE_OPTIONS: undefined }, // undefined = removed
 *            onStdout: (chunk) => process.stdout.write(chunk), // live output of the process
 *            onStderr: (chunk) => process.stderr.write(chunk),
 *          },
 *          // optional: result of cli() every time an instance of the process ends
 *          onExit: ({ code, signal, stdout, stderr }) => {},
 *        },
 *        timeoutMs: 10000, // total time for one request(), with all retries
 *        backoff: { initialMs: 25, maxMs: 1000, factor: 2 }, // pause between attempts: 25, 50, 100 ... 1000
 *      });
 *
 *      const data = await client.request({ any: "json" }); // throws after timeoutMs or on error from the process
 *
 *      const unsubscribe = client.subscribe((event) => console.log(event)); // process can talk to us
 *
 *    More of cli() in spawn (each start of the process gets it again):
 *
 *      // find snippets -name '*.md' | matcher --serve var/my.sock --config <(echo '{"a":1}')
 *      spawn: {
 *        program: "matcher",
 *        args: ["--serve", "var/my.sock", "--config", sub(JSON.stringify({ a: 1 }))], // process substitution
 *        options: {
 *          stdin: listOfSnippets, // string written to stdin of the process
 *          pwd: "/some/dir", // working directory of the process
 *          env: { PATH: "/usr/bin" },
 *          inheritEnv: false, // ONLY given env
 *        },
 *      }
 *
 *    NOTICE: the process is a regular child of the consumer (that is how cli() works: its stdout / stderr are
 *            pipes to the consumer, it is in the same process group). So it does NOT outlive the consumer cleanly:
 *            ctrl+c in the terminal stops both, and after a restart of the consumer alone the old process dies
 *            on its first write to stdout / stderr (broken pipe). Nothing is lost then either: the rule below
 *            (no response -> spawn, send again) covers it, the process just loses its state.
 *    NOTICE: cli() keeps whole stdout and stderr of the process in memory until it ends (it returns them),
 *            so a process which prints a lot should have reasonable KEEP_ALIVE_SEC.
 *
 * 2. serve() - for the process, when it is written in node. Process in other language (rust ...) has to
 *    implement the same lifecycle and protocol (both described below) - then createClient() works with it as is.
 *
 *      import { serve } from "./onDemandSocket.ts";
 *
 *      const server = await serve({
 *        socket: process.env.SOCKET,
 *        keepAliveSec: 60,
 *        onRequest: async (data) => ({ echo: data }), // returned value = response, throw = error for the client
 *      });
 *      if (!server) process.exit(0); // other instance already runs
 *      server.publish({ any: "json" }); // to all subscribers
 *
 * Protocol (lines of json, "\n" terminated):
 *   request:    client connects, sends {"type":"request","data":...}
 *               process replies {"ok":true,"data":...} or {"ok":false,"error":"..."} and closes the connection.
 *               One request per connection.
 *   subscribe:  client connects, sends {"type":"subscribe"}, connection stays open,
 *               every line from the process is one event (any json).
 *
 * Why no request is lost - one rule in the client:
 *   request is done only when complete response arrived, anything else -> make sure the process runs, send again.
 *   WARNING: so a request can be delivered more than once (process died after handling, before responding).
 *            Requests have to be idempotent. If they are not, set retryAfterSent: false - then only attempts
 *            which failed before anything was sent are retried.
 *
 * Lifecycle of the process, serve() ("Safe startup sequence of a server" from WORKING_WITH_SOCKETS.md):
 *   1. take exclusive non blocking lock (`${socket}.lock`). Taken -> other instance lives -> return null
 *   2. remove socket file (we hold the lock, so it is stale), bind + listen
 *   3. every incoming message restarts keepAliveSec countdown
 *   4. countdown fires:
 *        a) remove socket file and release the lock (always together: lock held = socket file is ours)
 *           - new clients get ENOENT and spawn new instance which can start at once
 *        b) for GRACE_MS still accept connections made just before a)
 *        c) close subscribers, stop listening, wait for responses in progress, onStop() (default: process.exit(0))
 *   Crash / kill -9: socket file stays (stale), lock is released by the kernel -> next instance cleans up in 2.
 *
 * Lock: node has no flock(). macOS / BSD: open() with O_EXLOCK - real flock taken atomically on open.
 *       Linux: bind of abstract socket (not tested). Both are released by the kernel when the process dies.
 */
import net from "node:net";
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { setTimeout as sleep } from "node:timers/promises";

import { cli, type CliOptions, type CliResult, type Substitution } from "../../../lib/cli.ts";

// so the consumer needs only this one import
export { sub } from "../../../lib/cli.ts";
export type { CliOptions, CliResult, Substitution } from "../../../lib/cli.ts";

// how long serve() still accepts connections after its socket file was removed
const GRACE_MS = 200;
// serve(): connection which is not a subscriber and is silent that long is closed
const IDLE_CONNECTION_MS = 30000;

export type ServeConfig = {
  socket: string;
  // default `${socket}.lock`
  lock?: string;
  // default 60
  keepAliveSec?: number;
  // returned value (or resolved value of the promise) is the response, exception is the error for the client
  onRequest: (data: any) => any;
  // called when the process stopped after keepAliveSec, default: process.exit(0)
  onStop?: () => void;
  log?: (msg: string) => void;
};

export type Served = {
  // send event to all subscribers
  publish: (data: any) => void;
  // graceful stop, the same as after keepAliveSec
  stop: () => void;
  // how many ms are left to the idle stop (0 when already stopping) - e.g. to show a countdown
  remainingMs: () => number;
};

export type ClientConfig = {
  socket: string;
  // program, args and options go as they are to cli(program, args, options) from lib/cli.ts
  spawn: {
    program: string;
    // sub("content") = process substitution, see lib/cli.ts
    args?: (string | Substitution)[];
    // env, inheritEnv, pwd, stdin, onStdout, onStderr - see CliOptions in lib/cli.ts
    options?: CliOptions;
    // called with the result of cli() every time an instance of the process ends
    onExit?: (result: CliResult) => void;
  };
  // total time for one request() including all retries, default 10000
  timeoutMs?: number;
  // pause between attempts, defaults: initialMs 25, maxMs 1000, factor 2
  backoff?: { initialMs?: number; maxMs?: number; factor?: number };
  // don't spawn more often than that, default 1000
  spawnIntervalMs?: number;
  // default true, see WARNING at the top
  retryAfterSent?: boolean;
  log?: (msg: string) => void;
};

export type Client = {
  request: (data?: any) => Promise<any>;
  // returns function to unsubscribe
  subscribe: (
    onEvent: (data: any) => void,
    hooks?: { onConnect?: () => void; onDisconnect?: () => void }
  ) => () => void;
};

/**
 * Exclusive, non blocking lock released by the kernel when the process dies.
 * Returns function which releases the lock, or null when the lock is taken by other process.
 */
async function acquireLock(file: string): Promise<(() => void) | null> {
  if (process.platform === "linux") {
    // no O_EXLOCK on linux. Name in abstract namespace can be bound by one process only and vanishes with it
    const holder = net.createServer();
    try {
      await new Promise<void>((resolve, reject) => {
        holder.once("error", reject);
        holder.listen("\0" + path.resolve(file), resolve);
      });
    } catch (e: any) {
      if (e.code === "EADDRINUSE") {
        return null;
      }
      throw e;
    }
    return () => holder.close();
  }

  // O_EXLOCK is not in fs.constants, value is the same on macOS and BSDs
  const O_EXLOCK = 0x20;
  try {
    const fd = fs.openSync(
      file,
      fs.constants.O_RDWR | fs.constants.O_CREAT | fs.constants.O_NONBLOCK | O_EXLOCK,
      0o600
    );
    return () => fs.closeSync(fd);
  } catch (e: any) {
    if (e.code === "EAGAIN" || e.code === "EWOULDBLOCK") {
      return null;
    }
    throw e;
  }
}

/**
 * Process side. Resolves when the socket listens. Resolves with null when other instance holds the lock.
 * Lifecycle is described at the top of this file.
 */
export async function serve(config: ServeConfig): Promise<Served | null> {
  const socketPath = config.socket;
  const lockPath = config.lock ?? `${socketPath}.lock`;
  const keepAliveMs = (config.keepAliveSec ?? 60) * 1000;
  const log = config.log ?? ((msg) => console.error(`[process ${process.pid}] ${new Date().toISOString()} ${msg}`));
  const onStop = config.onStop ?? (() => process.exit(0));

  if (!socketPath) {
    throw new Error(`onDemandSocket serve error: socket is not defined`);
  }

  if (!(keepAliveMs > 0)) {
    throw new Error(`onDemandSocket serve error: keepAliveSec=>${config.keepAliveSec}< should be a number > 0`);
  }

  fs.mkdirSync(path.dirname(socketPath), { recursive: true });

  let release = await acquireLock(lockPath);

  if (!release) {
    log(`lock=>${lockPath}< is taken, other instance runs`);
    return null;
  }

  // we hold the lock = no other instance is alive = whatever is there is stale
  fs.rmSync(socketPath, { force: true });

  const subscribers = new Set<net.Socket>();
  let timer: NodeJS.Timeout | undefined;
  let stopping = false;
  // when the idle countdown fires, only for remainingMs()
  let deadline = 0;

  // socket file and lock always go together, safe to call many times
  function freeAddress() {
    if (release) {
      fs.rmSync(socketPath, { force: true });
      release();
      release = null;
    }
  }

  // (re)starts idle countdown - called on start and on every incoming message
  function touch() {
    if (stopping) {
      return;
    }
    clearTimeout(timer);
    deadline = Date.now() + keepAliveMs;
    timer = setTimeout(() => {
      log(`idle for ${keepAliveMs / 1000} sec`);
      stop();
    }, keepAliveMs);
  }

  // graceful stop - point 4 of the lifecycle at the top of this file
  function stop() {
    if (stopping) {
      return;
    }
    stopping = true;
    clearTimeout(timer);
    log(`stopping`);
    freeAddress();
    setTimeout(() => {
      for (const s of subscribers) {
        s.end();
      }
      // callback fires when all connections are closed = all responses were sent
      server.close(() => {
        log(`stopped`);
        onStop();
      });
    }, GRACE_MS);
  }

  const server = net.createServer((socket) => {
    let subscribed = false;
    socket.on("error", () => {});
    socket.on("close", () => subscribers.delete(socket));
    socket.setTimeout(IDLE_CONNECTION_MS, () => {
      if (!subscribed) {
        socket.destroy();
      }
    });
    const lines = readline.createInterface({ input: socket });
    // readline re-emits errors of the socket - unhandled would crash the process
    lines.on("error", () => {});
    lines.on("line", async (line) => {
      touch();
      let msg: any;
      try {
        msg = JSON.parse(line);
      } catch (e) {
        socket.end(JSON.stringify({ ok: false, error: "invalid json" }) + "\n");
        return;
      }
      if (msg?.type === "subscribe") {
        if (stopping) {
          socket.end();
          return;
        }
        subscribed = true;
        subscribers.add(socket);
        return;
      }
      let res: any;
      try {
        res = { ok: true, data: await config.onRequest(msg?.data) };
      } catch (e: any) {
        res = { ok: false, error: String(e?.message ?? e) };
      }
      socket.end(JSON.stringify(res) + "\n");
    });
  });

  try {
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(socketPath, resolve);
    });
  } catch (e) {
    freeAddress();
    throw e;
  }

  for (const sig of ["SIGINT", "SIGTERM"] as const) {
    process.on(sig, () => {
      freeAddress();
      process.exit(0);
    });
  }

  log(`listening on socket=>${socketPath}< keepAliveSec=>${keepAliveMs / 1000}<`);
  touch();

  return {
    publish(data) {
      const line = JSON.stringify(data) + "\n";
      for (const s of subscribers) {
        s.write(line);
      }
    },
    stop,
    remainingMs() {
      if (stopping) {
        return 0;
      }
      return Math.max(0, deadline - Date.now());
    },
  };
}

/**
 * Consumer side. Creates nothing and connects to nothing until request() / subscribe() is called.
 */
export function createClient(config: ClientConfig): Client {
  const socketPath = config.socket;
  const timeoutMs = config.timeoutMs ?? 10000;
  const initialMs = config.backoff?.initialMs ?? 25;
  const maxMs = config.backoff?.maxMs ?? 1000;
  const factor = config.backoff?.factor ?? 2;
  const spawnIntervalMs = config.spawnIntervalMs ?? 1000;
  const retryAfterSent = config.retryAfterSent ?? true;
  const log = config.log ?? ((msg) => console.error(`[onDemandSocket client] ${msg}`));

  let lastSpawn = 0;
  // why the last instance of the process failed (couldn't start / not zero exit code) - for the timeout error
  let spawnError: string | null = null;
  // functions which end pauses of subscribers earlier, see wakeableWait()
  const wakers = new Set<() => void>();

  /**
   * Starts the process with cli() from lib/cli.ts and doesn't wait for it: the promise of cli() settles when
   * that instance ends (idle stop, crash, extra instance which lost the lock).
   * No lock here: extra instances exit themselves (lock inside the process). Rate limit only saves resources,
   * e.g. 20 parallel requests to not running process spawn one instance, not 20.
   */
  function spawnProcess() {
    if (Date.now() - lastSpawn < spawnIntervalMs) {
      return;
    }
    lastSpawn = Date.now();
    const { program, args = [], options, onExit } = config.spawn;
    log(`spawning: ${program} ${args.map((a) => (typeof a === "string" ? a : "<(...)")).join(" ")}`);
    cli(program, args, options).then(
      (result) => {
        if (result.code === 0) {
          spawnError = null;
        } else {
          // last lines of stderr usually say why
          spawnError = `exit code=>${result.code}< signal=>${result.signal}< stderr: ${result.stderr
            .trim()
            .slice(-500)}`;
          log(`process ended: ${spawnError}`);
        }
        onExit?.(result);
      },
      // e.g. program not found
      (e) => {
        spawnError = String(e?.message ?? e);
        log(`spawn error: ${spawnError}`);
      }
    );
  }

  /**
   * One attempt: connect, send one line, read one line.
   * Rejects when there is no complete response. Error has `sent`: false = failed before anything was sent.
   */
  function attempt(data: any, attemptTimeoutMs: number): Promise<any> {
    return new Promise((resolve, reject) => {
      let buf = "";
      let sent = false;
      let done = false;
      function fail(e: any) {
        if (done) {
          return;
        }
        done = true;
        e.sent = sent;
        c.destroy();
        reject(e);
      }
      const c = net.connect(socketPath);
      c.setEncoding("utf8");
      c.setTimeout(attemptTimeoutMs, () => fail(new Error(`no response in ${attemptTimeoutMs} ms`)));
      c.on("connect", () => {
        sent = true;
        c.write(JSON.stringify({ type: "request", data }) + "\n");
      });
      c.on("data", (d) => (buf += d));
      c.on("error", fail);
      c.on("close", () => {
        if (done) {
          return;
        }
        if (!buf.endsWith("\n")) {
          fail(new Error(`connection closed without response`));
          return;
        }
        let res: any;
        try {
          res = JSON.parse(buf);
        } catch (e) {
          fail(e);
          return;
        }
        done = true;
        resolve(res);
      });
    });
  }

  // pause which can be ended earlier by wakeAll()
  function wakeableWait(ms: number): Promise<void> {
    return new Promise((resolve) => {
      function done() {
        clearTimeout(t);
        wakers.delete(done);
        resolve();
      }
      const t = setTimeout(done, ms);
      wakers.add(done);
    });
  }

  function wakeAll() {
    for (const w of [...wakers]) {
      w();
    }
  }

  /**
   * Sends request and returns `data` of the response.
   * Not running process is not an error: it is spawned and the request is sent again (exponential backoff).
   * Throws: no complete response in timeoutMs, or error returned by the process (then error.remote === true).
   */
  async function request(data?: any): Promise<any> {
    const deadline = Date.now() + timeoutMs;
    let delay = initialMs;
    let res: any;
    while (true) {
      try {
        res = await attempt(data, Math.max(1, deadline - Date.now()));
        break;
      } catch (e: any) {
        if (e.sent && !retryAfterSent) {
          throw e;
        }
        if (Date.now() + delay > deadline) {
          const spawnInfo = spawnError ? `, last spawn error: ${spawnError}` : "";
          throw new Error(
            `onDemandSocket error: no response from socket=>${socketPath}< in ${timeoutMs} ms, last error: ${e.message}${spawnInfo}`
          );
        }
        spawnProcess();
        await sleep(delay);
        delay = Math.min(delay * factor, maxMs);
      }
    }
    // process is alive for sure - let subscribers reconnect now
    wakeAll();
    if (res?.ok) {
      return res.data;
    }
    const err: any = new Error(String(res?.error ?? "unknown error"));
    err.remote = true;
    throw err;
  }

  /**
   * Keeps subscription open: every line from the process -> onEvent(json).
   * Passive on purpose: it never spawns the process (otherwise the process would live forever).
   * When the process is gone it tries to reconnect with backoff (cheap: one failed connect per maxMs),
   * and reconnects at once after any successful request().
   */
  function subscribe(
    onEvent: (data: any) => void,
    hooks: { onConnect?: () => void; onDisconnect?: () => void } = {}
  ): () => void {
    let active = true;
    let current: net.Socket | null = null;

    (async () => {
      let delay = initialMs;
      while (active) {
        const connected = await new Promise<boolean>((resolve) => {
          let was = false;
          const c = net.connect(socketPath);
          current = c;
          c.on("connect", () => {
            was = true;
            c.write(JSON.stringify({ type: "subscribe" }) + "\n");
            hooks.onConnect?.();
          });
          const lines = readline.createInterface({ input: c });
          // readline re-emits errors of the socket (e.g. ENOENT on connect) - unhandled would crash the consumer
          lines.on("error", () => {});
          lines.on("line", (line) => {
            let data: any;
            try {
              data = JSON.parse(line);
            } catch (e) {
              return;
            }
            onEvent(data);
          });
          c.on("error", () => {});
          c.on("close", () => {
            if (was) {
              hooks.onDisconnect?.();
            }
            resolve(was);
          });
        });
        if (active) {
          delay = connected ? initialMs : Math.min(delay * factor, maxMs);
          await wakeableWait(delay);
        }
      }
    })();

    return () => {
      active = false;
      current?.destroy();
      wakeAll();
    };
  }

  return { request, subscribe };
}
