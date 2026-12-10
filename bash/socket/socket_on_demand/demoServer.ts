/**
 * Demo of the consumer: http server with a dashboard, which talks to demoProcess.ts through onDemandSocket.ts,
 * see SERVER_AND_PROCESS.md
 *
 * Run from the root of the project:
 *
 *   NODE_OPTIONS= SOCKET=var/server_and_process.sock KEEP_ALIVE_SEC=10 PORT=8089 node bash/socket/socket_on_demand/demoServer.ts
 *
 *   and open http://localhost:8089/ in the browser, or without the browser:
 *
 *   curl "localhost:8089/ask?msg=hello"
 *
 * This server never starts the process explicitly and never checks if it runs. It just calls client.request(),
 * the library starts the process when needed.
 *
 * Env vars:
 *   SOCKET          - (default var/server_and_process.sock) path to unix socket
 *   KEEP_ALIVE_SEC  - (default 60) passed to the process when it is spawned
 *   PORT            - (default 8089)
 *
 * Endpoints:
 *   GET /               - dashboard (demoDashboard.html)
 *   GET /ask?msg=hello  - sends { msg } to the process, returns its response and how long it took
 *                         msg=error and msg=crash: see demoProcess.ts
 *   POST /ask           - the same, but the body is any json object (used by the dashboard).
 *                         Json both ways: the server decodes it, adds `addedByServer`, sends to the process,
 *                         the process adds `addedByProcess`, the server adds `addedByServerOnTheWayBack`
 *   GET /events         - Server-Sent Events for the dashboard: state of the subscription to the process
 *                         ({type: "config" | "subscribed" | "unsubscribed"}) and events published by the process
 *                         ({type: "event", data})
 */
import http from "node:http";
import fs from "node:fs";
import path from "node:path";

import { createClient } from "./onDemandSocket.ts";

const SOCKET = process.env.SOCKET || "var/server_and_process.sock";
const KEEP_ALIVE_SEC = process.env.KEEP_ALIVE_SEC || "60";
const PORT = Number(process.env.PORT || 8089);

// stdout + stderr of the process land here (tail -F it), through onStdout / onStderr of cli()
const LOG = `${SOCKET}.log`;

fs.mkdirSync(path.dirname(LOG), { recursive: true });

const client = createClient({
  socket: SOCKET,
  // passed to cli(program, args, options) from lib/cli.ts
  spawn: {
    program: process.execPath,
    args: [path.join(import.meta.dirname, "demoProcess.ts")],
    options: {
      // undefined = removed from env of the process
      env: { SOCKET, KEEP_ALIVE_SEC, NODE_OPTIONS: undefined },
      onStdout: (chunk) => fs.appendFileSync(LOG, chunk),
      onStderr: (chunk) => fs.appendFileSync(LOG, chunk),
    },
    onExit: ({ code, signal }) => console.log(`process ended: code=>${code}< signal=>${signal}<`),
  },
  timeoutMs: 10000,
  backoff: { initialMs: 25, maxMs: 1000, factor: 2 },
});

// open /events connections of dashboards
const dashboards = new Set<http.ServerResponse>();
// true = our subscription to the process is open = the process is alive
let subscribed = false;

function sse(res: http.ServerResponse, data: object) {
  res.write(`data: ${JSON.stringify(data)}\n\n`);
}

function broadcast(data: object) {
  for (const res of dashboards) {
    sse(res, data);
  }
}

/**
 * Process talks to us on its own: `event` is already decoded json. Ticks are forwarded as they are,
 * to "message" the server adds something before it goes (encoded again) to the browsers.
 */
function onProcessEvent(event: any) {
  if (event?.event === "message") {
    broadcast({ type: "event", data: { ...event, addedByServer: { serverPid: process.pid } } });
  } else {
    broadcast({ type: "event", data: event });
  }
}

client.subscribe(onProcessEvent, {
  onConnect: () => {
    subscribed = true;
    console.log(`subscribed (process is alive)`);
    broadcast({ type: "subscribed" });
  },
  onDisconnect: () => {
    subscribed = false;
    console.log(`subscription closed (process stopped)`);
    broadcast({ type: "unsubscribed" });
  },
});

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://localhost");

  if (url.pathname === "/") {
    // read on every request: edit of the html is visible after refresh
    res
      .writeHead(200, { "Content-Type": "text/html; charset=utf-8" })
      .end(fs.readFileSync(path.join(import.meta.dirname, "demoDashboard.html")));
    return;
  }

  if (url.pathname === "/events") {
    res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" });
    dashboards.add(res);
    req.on("close", () => dashboards.delete(res));
    sse(res, { type: "config", socket: SOCKET, keepAliveSec: Number(KEEP_ALIVE_SEC) });
    sse(res, { type: subscribed ? "subscribed" : "unsubscribed" });
    return;
  }

  if (url.pathname === "/ask") {
    const start = Date.now();

    // browser: POST with json body. curl: GET ?msg=hello is enough
    let fromBrowser: any = { msg: url.searchParams.get("msg") ?? "" };
    if (req.method === "POST") {
      try {
        let body = "";
        for await (const chunk of req) {
          body += chunk;
        }
        fromBrowser = JSON.parse(body);
      } catch (e: any) {
        res
          .writeHead(400, { "Content-Type": "application/json" })
          .end(JSON.stringify({ tookMs: 0, error: `body is not a valid json: ${e.message}` }) + "\n");
        return;
      }
    }

    try {
      // decoded json from the browser -> server adds something -> process (the library encodes / decodes)
      const fromProcess = await client.request({
        ...fromBrowser,
        addedByServer: { serverPid: process.pid, direction: "browser -> process" },
      });
      // ... and on the way back the same
      const response = { ...fromProcess, addedByServerOnTheWayBack: { direction: "process -> browser" } };
      res
        .writeHead(200, { "Content-Type": "application/json" })
        .end(JSON.stringify({ tookMs: Date.now() - start, response }) + "\n");
    } catch (e: any) {
      res
        .writeHead(500, { "Content-Type": "application/json" })
        .end(JSON.stringify({ tookMs: Date.now() - start, error: e.message, fromProcess: e.remote === true }) + "\n");
    }
    return;
  }

  res.writeHead(404, { "Content-Type": "text/plain" }).end(`use / or /ask?msg=hello\n`);
});

server.listen(PORT, () => {
  console.log(`dashboard: http://localhost:${PORT}/   SOCKET=>${SOCKET}< KEEP_ALIVE_SEC=>${KEEP_ALIVE_SEC}<`);
});
