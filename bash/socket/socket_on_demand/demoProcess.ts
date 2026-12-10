/**
 * Demo of the process behind the socket (the thing which is expensive to start), see SERVER_AND_PROCESS.md
 *
 * Not meant to be started by hand - demoServer.ts starts it through onDemandSocket.ts when nobody listens.
 * For debugging:
 *
 *   NODE_OPTIONS= SOCKET=var/server_and_process.sock KEEP_ALIVE_SEC=10 node bash/socket/socket_on_demand/demoProcess.ts
 *
 * Env vars:
 *   SOCKET          - (required) path to unix socket
 *   KEEP_ALIVE_SEC  - (default 60) stops that many seconds after the last incoming message
 *
 * Requests ({ msg: string }):
 *   "error"       - handler throws -> client gets an error (no retry, the process stays alive)
 *   "crash"       - responds and then dies without cleanup (like kill -9): stale socket file stays
 *   anything else - responds with { pid, count, uptimeSec, echo }. pid + count show that the state lives
 *                   between requests as long as it is the same instance
 *
 * Every 0.5 sec publishes an event to subscribers (with countdown to the idle stop).
 */
import { serve } from "./onDemandSocket.ts";

const started = Date.now();
// the "expensive state" of this demo
let count = 0;

const uptimeSec = () => Math.round((Date.now() - started) / 1000);

const server = await serve({
  socket: process.env.SOCKET || "",
  keepAliveSec: Number(process.env.KEEP_ALIVE_SEC ?? 60),
  onRequest: async (data) => {
    count += 1;
    console.log(`[process ${process.pid}] request ${count}: ${JSON.stringify(data)}`);
    if (data?.msg === "error") {
      throw new Error(`demo error from process ${process.pid}`);
    }
    if (data?.msg === "crash") {
      setTimeout(() => process.kill(process.pid, "SIGKILL"), 50);
    }
    return { pid: process.pid, count, uptimeSec: uptimeSec(), echo: data };
  },
});

if (server) {
  setInterval(
    () =>
      server.publish({
        event: "tick",
        pid: process.pid,
        count,
        uptimeSec: uptimeSec(),
        // countdown to the idle stop, for the dashboard
        stopsInSec: Math.ceil(server.remainingMs() / 1000),
      }),
    500,
  );
} else {
  // other instance already runs
  process.exit(0);
}
