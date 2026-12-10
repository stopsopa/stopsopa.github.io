/**
 * Socket on demand - server side.
 * Technique 2 ("client spawns the server lazily") from bash/socket/WORKING_WITH_SOCKETS.md
 *
 * Not meant to be started by hand - send.sh starts it (detached) when nobody listens on SOCKET.
 * Can be started by hand for debugging though:
 *
 *   NODE_OPTIONS= SOCKET=var/socket_on_demand.sock KEEP_ALIVE_SEC=10 node bash/socket/socket_on_demand/server.ts
 *
 * Env vars:
 *   SOCKET          - (required) path to unix socket
 *   KEEP_ALIVE_SEC  - (default 60) server stops that many seconds after the last incoming message
 *
 * What it does with messages: prints every received line to stdout (send.sh redirects it to the log file).
 * That is the place to plug real logic in - see handleLine().
 *
 * Lifecycle:
 *   1. probe SOCKET: something accepts connections -> other server is alive -> exit
 *                    file exists but nobody listens -> stale -> remove
 *   2. bind + listen (EADDRINUSE = other server won the startup race -> exit)
 *   3. every received line restarts the KEEP_ALIVE_SEC timer
 *   4. timer fires -> shutdown without dropping messages:
 *        a) remove socket file - from now on no new client can reach us,
 *           clients get ENOENT and spawn new server (which can bind at once, the path is free)
 *        b) keep accepting for GRACE_MS - picks up clients which connected just before a)
 *        c) stop listening, wait until all open connections are read to the end, exit
 *
 * NOTICE: no flock here (node has no builtin flock). Known gap: two servers started at the very same moment
 *         while stale socket file exists (after crash / kill -9) may both bind. Both still handle everything
 *         they receive, so no message is dropped, and each removes only its own socket file (inode check).
 */
import net from "node:net";
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";

const SOCKET = process.env.SOCKET || "";
const KEEP_ALIVE_SEC = Number(process.env.KEEP_ALIVE_SEC ?? 60);
const GRACE_MS = 200;

const log = (msg: string) => console.error(`[server ${process.pid}] ${new Date().toISOString()} ${msg}`);

if (SOCKET === "") {
  log(`error: SOCKET env var is not defined`);
  process.exit(1);
}

if (!(KEEP_ALIVE_SEC > 0)) {
  log(`error: KEEP_ALIVE_SEC=>${process.env.KEEP_ALIVE_SEC}< should be a number > 0`);
  process.exit(1);
}

// inode of the socket file we have created - to never remove socket file of another server
let ownIno: number | null = null;
let timer: NodeJS.Timeout | null = null;
let stopping = false;

// This is the place for real logic. Here: just print the message.
function handleLine(line: string) {
  console.log(line);
}

/**
 * Checks what is behind SOCKET path:
 *   alive - something accepts connections
 *   none  - no file
 *   stale - file exists but nobody listens
 */
function probe(): Promise<"alive" | "none" | "stale"> {
  return new Promise((resolve) => {
    const c = net.connect(SOCKET);
    c.on("connect", () => {
      c.destroy();
      resolve("alive");
    });
    c.on("error", (e: NodeJS.ErrnoException) => resolve(e.code === "ENOENT" ? "none" : "stale"));
  });
}

// removes socket file only when it is still the one created by this process
function removeOwnSocket() {
  try {
    if (ownIno !== null && fs.statSync(SOCKET).ino === ownIno) {
      fs.unlinkSync(SOCKET);
    }
  } catch (e) {
    // already gone
  }
  ownIno = null;
}

// (re)starts idle countdown - called on start and on every incoming message
function armTimer() {
  if (stopping) {
    return;
  }
  if (timer) {
    clearTimeout(timer);
  }
  timer = setTimeout(shutdown, KEEP_ALIVE_SEC * 1000);
}

// graceful stop - see "Lifecycle" point 4 at the top
function shutdown() {
  stopping = true;
  log(`idle for ${KEEP_ALIVE_SEC} sec - stopping`);
  removeOwnSocket();
  setTimeout(() => {
    // callback fires when all open connections are closed
    server.close(() => {
      log(`stopped`);
      process.exit(0);
    });
  }, GRACE_MS);
}

const server = net.createServer((socket) => {
  socket.on("error", () => {});
  // readline emits also the last line without trailing newline
  const lines = readline.createInterface({ input: socket });
  // readline re-emits errors of the socket - unhandled would crash the server
  lines.on("error", () => {});
  lines.on("line", (line) => {
    handleLine(line);
    armTimer();
  });
});

server.on("error", (e: NodeJS.ErrnoException) => {
  if (e.code === "EADDRINUSE") {
    log(`other server won the startup race - exit`);
    process.exit(0);
  }
  log(`error: ${e}`);
  process.exit(1);
});

for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.on(sig, () => {
    removeOwnSocket();
    process.exit(0);
  });
}

const state = await probe();

if (state === "alive") {
  log(`other server already listens on SOCKET=>${SOCKET}< - exit`);
  process.exit(0);
}

if (state === "stale") {
  log(`removing stale socket file SOCKET=>${SOCKET}<`);
  fs.rmSync(SOCKET, { force: true });
}

fs.mkdirSync(path.dirname(SOCKET), { recursive: true });

server.listen(SOCKET, () => {
  ownIno = fs.statSync(SOCKET).ino;
  log(`listening on SOCKET=>${SOCKET}< KEEP_ALIVE_SEC=>${KEEP_ALIVE_SEC}<`);
  armTimer();
});
