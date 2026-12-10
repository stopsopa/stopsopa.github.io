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
 * Json both ways:
 *   incoming: request is any json object (already decoded by the library). The process adds `addedByProcess`
 *             to it and sends the whole object back (the library encodes it again).
 *             Special values of `msg` in the object:
 *               "error" - handler throws -> client gets an error (no retry, the process stays alive)
 *               "crash" - responds and then dies without cleanup (like kill -9): stale socket file stays
 *   outgoing: the process talks on its own, nobody asked:
 *               every 0.5 sec {event: "tick"}    - state + countdown to the idle stop (for the status box)
 *               every 4 sec   {event: "message"} - "occasional" message from the process
 *             Outgoing messages do NOT restart KEEP_ALIVE_SEC countdown - only incoming ones do.
 *
 * pid + count in `addedByProcess` show that the state lives between requests as long as it is the same instance.
 */
import { serve } from "./onDemandSocket.ts";

const started = Date.now();
// the "expensive state" of this demo
let count = 0;
// number of messages the process sent on its own
let said = 0;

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
    // decoded object in -> something added -> object out
    return { ...data, addedByProcess: { pid: process.pid, count, uptimeSec: uptimeSec() } };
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

  // the process talks on its own
  setInterval(() => {
    said += 1;
    server.publish({ event: "message", text: `process says hello ${said}`, fromProcess: { pid: process.pid, said } });
  }, 4000);
} else {
  // other instance already runs
  process.exit(0);
}
