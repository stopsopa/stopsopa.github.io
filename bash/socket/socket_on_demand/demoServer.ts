/**
 * Demo of the consumer: http server which talks to demoProcess.ts through onDemandSocket.ts,
 * see SERVER_AND_PROCESS.md
 *
 * Run from the root of the project:
 *
 *   NODE_OPTIONS= SOCKET=var/server_and_process.sock KEEP_ALIVE_SEC=10 PORT=8089 node bash/socket/socket_on_demand/demoServer.ts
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
 *   GET /ask?msg=hello  - sends { msg } to the process, returns its response and how long it took
 *                         msg=error and msg=crash: see demoProcess.ts
 *
 * Events published by the process are printed to stdout of this server.
 */
import http from "node:http";
import path from "node:path";

import { createClient } from "./onDemandSocket.ts";

const SOCKET = process.env.SOCKET || "var/server_and_process.sock";
const KEEP_ALIVE_SEC = process.env.KEEP_ALIVE_SEC || "60";
const PORT = Number(process.env.PORT || 8089);

const client = createClient({
  socket: SOCKET,
  spawn: {
    command: process.execPath,
    args: [path.join(import.meta.dirname, "demoProcess.ts")],
    env: { SOCKET, KEEP_ALIVE_SEC, NODE_OPTIONS: "" },
    log: `${SOCKET}.log`,
  },
  timeoutMs: 10000,
  backoff: { initialMs: 25, maxMs: 1000, factor: 2 },
});

client.subscribe((event) => console.log(`event: ${JSON.stringify(event)}`), {
  onConnect: () => console.log(`subscribed`),
  onDisconnect: () => console.log(`subscription closed (process stopped), waiting for the next one`),
});

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://localhost");

  if (url.pathname !== "/ask") {
    res.writeHead(404, { "Content-Type": "text/plain" }).end(`use /ask?msg=hello\n`);
    return;
  }

  const start = Date.now();
  try {
    const response = await client.request({ msg: url.searchParams.get("msg") ?? "" });
    res
      .writeHead(200, { "Content-Type": "application/json" })
      .end(JSON.stringify({ tookMs: Date.now() - start, response }) + "\n");
  } catch (e: any) {
    res
      .writeHead(500, { "Content-Type": "application/json" })
      .end(JSON.stringify({ tookMs: Date.now() - start, error: e.message, fromProcess: e.remote === true }) + "\n");
  }
});

server.listen(PORT, () => {
  console.log(`listening on http://localhost:${PORT}/ask?msg=hello SOCKET=>${SOCKET}< KEEP_ALIVE_SEC=>${KEEP_ALIVE_SEC}<`);
});
