/**
 * The only way express talks to matcher (../../matcher/MATCHER.md): json over a unix socket to the matcher
 * process, through createClient() of /bash/socket/socket_on_demand/onDemandSocket.ts.
 *
 * Why: matcher keeps all snippets of AGENTS_MD_SNIPPETS_DIR parsed in memory (and in sync with the disk),
 * so nothing is read again on every request like it was with a cli command executed per request.
 * Nobody manages the process: the library starts the binary when nobody listens on the socket,
 * the process stops itself after AGENTS_MD_MATCHER_KEEP_ALIVE_SEC without requests. Next request starts it again.
 *
 *   import { matcherRequest } from "./lib/matcherClient.ts";
 *
 *   const { tags, errors } = await matcherRequest({ cmd: "tags" });
 *   const { list, tags, errors } = await matcherRequest({ cmd: "search", query: { tags: ["css"] } });
 *   const { md_file, list, tags, errors } = await matcherRequest({ cmd: "match", file: "/abs/AGENTS.md" });
 *   const { meta, body, tags, errors } = await matcherRequest({ cmd: "get", file: "css/nesting.md" });
 *   const { threshold, projects } = await matcherRequest({ cmd: "projects" });   // sync of md files of projects
 *   const { snippets } = await matcherRequest({ cmd: "snippets" });   // snippets exactly the same in md files listing them
 *   const { list } = await matcherRequest({ cmd: "projects_search", query: { name: "play app" } });   // fuzzy search of projects
 *
 * Every answer of matcher has "tags" (all tags of all snippets, current) and "errors" (invalid snippets of the
 * library) - handlers pass both to the browser.
 *
 * Added here to every answer (also to the one with "error"): "left_sec" - seconds to the idle stop of the process.
 * The request just restarted its countdown, so it is the whole AGENTS_MD_MATCHER_KEEP_ALIVE_SEC (60 when not set).
 * The UI counts down from the last one it got instead of asking /matcher/status again and again.
 *
 * Throws:
 *   - HttpError(status of matcher) when matcher answered with "error" (wrong parameter, not found ...),
 *     "tags" and "errors" of that answer go to the response too (see sendError() in snippetFile.ts)
 *   - Error (-> 500): env vars not configured, binary not compiled, no response from the process
 *
 * Where the files of the process are - env vars (.env of the project), the matcher binary and
 * ../../matcher/request.sh read the very same ones, so everybody agrees:
 *
 * ALL of them are required, there are no defaults (./envCheck.ts - checked when server.ts starts, the process
 * checks them again on its start):
 *
 *   AGENTS_MD_MATCHER_SOCKET - unix socket
 *   AGENTS_MD_MATCHER_LOCK   - lock file of the process
 *   AGENTS_MD_MATCHER_LOG    - log of the process: start / stop, invalid snippets, watcher
 *   AGENTS_MD_MATCHER_CONFIG - config.json of agents_md read by the process, relative to the root of
 *                              the project (the process is always started with pwd = root of the project)
 *   AGENTS_MD_PROJECTS_DIR, AGENTS_MD_WORKDIR - (./projectFile.ts) passed to the process resolved (absolute), it keeps
 *                              json files of projects in memory for cmd "projects"
 *   AGENTS_MD_REPORTS_DIR    - (./projectFile.ts getReportsDir()) passed resolved: reports of changed snippets
 *                              (cmd "update" with "propagate") and journal.json
 *   AGENTS_MD_MATCHER_KEEP_ALIVE_SEC - how many seconds the process lives after the
 *                              last request. Passed to the process only when it is started, so a new value
 *                              needs: restart of server.ts + stop of the running process
 *
 * Relative values are relative to the working directory of server.ts (root of the project) - the process is
 * started with the same one. Keep the path of the socket short: the system limits it to ~100 characters.
 * Like AGENTS_MD_SNIPPETS_DIR they are read on every request: missing value fails only requests (500).
 *
 * NOTICE: after "xx compile" in ../../matcher the running process is still the old binary.
 *         Wait AGENTS_MD_MATCHER_KEEP_ALIVE_SEC or stop it:
 *         echo '{"cmd":"stop"}' | /bin/bash pages/ai/xx/agents_md/matcher/request.sh   (with the same env vars)
 */
import fs from "node:fs";
import net from "node:net";
import path from "node:path";

import { fileURLToPath } from "node:url";

import { createClient, type Client } from "../../../../../../bash/socket/socket_on_demand/onDemandSocket.ts";

import { HttpError } from "./snippetFile.ts";

import { getSnippetsDir, SNIPPETS_DIR_ENV } from "./snippetsDir.ts";

import {
  getProjectsDir,
  getReportsDir,
  getWorkdir,
  PROJECTS_DIR_ENV,
  REPORTS_DIR_ENV,
  WORKDIR_ENV,
} from "./projectFile.ts";

const SOCKET_ENV = "AGENTS_MD_MATCHER_SOCKET";
const LOCK_ENV = "AGENTS_MD_MATCHER_LOCK";
const LOG_ENV = "AGENTS_MD_MATCHER_LOG";

// seconds the process lives after the last request, validated by the process itself
const KEEP_ALIVE_ENV = "AGENTS_MD_MATCHER_KEEP_ALIVE_SEC";

const th = (msg: string) => new Error(`agents_md matcherClient.ts error: ${msg}`);

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// pages/ai/xx/agents_md
const agentsMdDir = path.resolve(__dirname, "..", "..");

// root of the project: working directory of the matcher process, relative AGENTS_MD_MATCHER_* paths point from here
const projectRoot = path.resolve(agentsMdDir, "..", "..", "..", "..");

// config.json of agents_md read by the process (../../matcher/src/config.rs), relative to the root of the project
const CONFIG_ENV = "AGENTS_MD_MATCHER_CONFIG";

const matcherBinary = path.join(agentsMdDir, "matcher", "target", "release", "matcher");

/**
 * The process is started as "matcher --flag matcher85884". The value is ignored by matcher - it is a label in the
 * list of processes, to find it with ps by something short and unique instead of the long path of the binary
 * (command of the modal of ../../ui/MatcherStatus.tsx). ../../matcher/request.sh starts it with the same one.
 */
const MATCHER_FLAG = "matcher85884";

// trimmed value of an env var, undefined when not set or empty
function env(name: string): string | undefined {
  const value = (process.env[name] ?? "").trim();

  return value === "" ? undefined : value;
}

// one client per socket path (in practice one: the env var doesn't change while the server runs)
const clients = new Map<string, Client>();

function getClient(snippetsDir: string): Client {
  const socket = env(SOCKET_ENV);

  if (socket === undefined) {
    throw th(`env var ${SOCKET_ENV} is not set (path to the unix socket of the matcher process)`);
  }

  const config = env(CONFIG_ENV);

  if (config === undefined) {
    throw th(
      `env var ${CONFIG_ENV} is not set (path to config.json of agents_md relative to the root of the project, e.g. pages/ai/xx/agents_md/config.json)`
    );
  }

  let client = clients.get(socket);

  if (client === undefined) {
    const log = env(LOG_ENV);

    if (log === undefined) {
      throw th(`env var ${LOG_ENV} is not set (path to the log file of the matcher process)`);
    }

    const lock = env(LOCK_ENV);

    if (lock === undefined) {
      throw th(`env var ${LOCK_ENV} is not set (path to the lock file of the matcher process)`);
    }

    const keepAlive = env(KEEP_ALIVE_ENV);

    if (keepAlive === undefined) {
      throw th(`env var ${KEEP_ALIVE_ENV} is not set (seconds the matcher process lives after the last request)`);
    }

    fs.mkdirSync(path.dirname(log), { recursive: true });

    // the process writes its log to `log` itself, here only what it prints outside of it (problems on start, panics)
    const append = (chunk: any) => fs.appendFileSync(log, chunk);

    // projects tracked by the process (cmd "projects") and reports of changed snippets: required, these throw
    // (-> 500) when an env var is missing
    const projectsDir = getProjectsDir();
    const reportsDir = getReportsDir();
    const workdir = getWorkdir();

    client = createClient({
      socket,
      spawn: {
        program: matcherBinary,
        // only a label for ps, see MATCHER_FLAG
        args: ["--flag", MATCHER_FLAG],
        options: {
          // always the root of the project, no matter where the server was started: relative paths in env vars
          // below (AGENTS_MD_MATCHER_CONFIG especially) are relative to it
          pwd: projectRoot,
          // all nine AGENTS_MD_* env vars: the process doesn't start without any of them
          env: {
            [SOCKET_ENV]: socket,
            [LOCK_ENV]: lock,
            [LOG_ENV]: log,
            [SNIPPETS_DIR_ENV]: snippetsDir,
            [KEEP_ALIVE_ENV]: keepAlive,
            [CONFIG_ENV]: config,
            [PROJECTS_DIR_ENV]: projectsDir,
            [REPORTS_DIR_ENV]: reportsDir,
            [WORKDIR_ENV]: workdir,
          },
          onStdout: append,
          onStderr: append,
        },
      },
      timeoutMs: 10000,
    });

    clients.set(socket, client);
  }

  return client;
}

/**
 * Is the matcher process running in the background right now? Used by GET /agents_md/matcher/status.
 *
 * Connects to the socket directly (not through createClient()) and sends {"type":"status"}
 * (../../matcher/MATCHER.md "Protocol"). So unlike matcherRequest():
 *   - it never starts the process
 *   - it doesn't restart the AGENTS_MD_MATCHER_KEEP_ALIVE_SEC countdown ("status" is the only message
 *     which doesn't), so asking about the status doesn't keep the process alive
 *
 *   const { running, socket, binary, flag, keep_alive_sec, left_sec, pid } = await matcherStatus();
 *
 * running        - somebody listens on the socket
 * binary         - path of the matcher binary express starts
 * flag           - label the process is started with ("matcher --flag matcher85884"), to find the process with ps
 * keep_alive_sec - running: value the process was started with. Not running: what a process started by express
 *                  gets (env var, 60 = default of the process when not set)
 * left_sec       - seconds to the idle stop of the process, null when not running
 * pid            - of the process, null when not running
 *
 * Throws Error (-> 500) when AGENTS_MD_MATCHER_SOCKET is not set.
 */
export type MatcherStatus = {
  running: boolean;
  socket: string;
  binary: string;
  flag: string;
  keep_alive_sec: number;
  left_sec: number | null;
  pid: number | null;
};

export function matcherStatus(): Promise<MatcherStatus> {
  const socket = env(SOCKET_ENV);

  if (socket === undefined) {
    throw th(`env var ${SOCKET_ENV} is not set (path to the unix socket of the matcher process)`);
  }

  const stopped: MatcherStatus = {
    running: false,
    socket,
    binary: matcherBinary,
    flag: MATCHER_FLAG,
    keep_alive_sec: Number(env(KEEP_ALIVE_ENV)),
    left_sec: null,
    pid: null,
  };

  return new Promise((resolve) => {
    const connection = net.connect(socket);

    let buffer = "";

    const done = (status: MatcherStatus) => {
      connection.destroy();

      resolve(status);
    };

    connection.setTimeout(1000, () => done(stopped));

    connection.once("connect", () => connection.write('{"type":"status"}\n'));

    connection.on("data", (chunk) => {
      buffer += chunk;

      const end = buffer.indexOf("\n");

      if (end === -1) {
        return;
      }

      // somebody answered = running, also when the answer is not what we expect
      const running: MatcherStatus = { ...stopped, running: true };

      try {
        const data = JSON.parse(buffer.slice(0, end))?.data;

        if (typeof data?.left_ms === "number") {
          running.keep_alive_sec = data.keep_alive_ms / 1000;
          running.left_sec = data.left_ms / 1000;
          running.pid = data.pid;
        }
      } catch (e) {}

      done(running);
    });

    // no socket file (ENOENT) or nobody listens on it (ECONNREFUSED, stale file after a crash)
    connection.once("error", () => done(stopped));

    // connection closed without an answer (process is stopping)
    connection.once("close", () => done(stopped));
  });
}

/**
 * Stops the matcher process now, it ends with exit 1. Used by POST /agents_md/matcher/stop ("stop" in the UI).
 *
 * Like matcherStatus() it connects to the socket directly and sends {"type":"kill"}
 * (../../matcher/MATCHER.md "Protocol"), so it never starts the process only to stop it.
 *
 *   const { stopped, pid } = await matcherKill();
 *
 * stopped - true: the process answered and is stopping. false: nobody listens on the socket (nothing to stop)
 * pid     - of the stopped process, null when it was not running
 *
 * Throws Error (-> 500) when AGENTS_MD_MATCHER_SOCKET is not set.
 */
export type MatcherKill = {
  stopped: boolean;
  pid: number | null;
};

export function matcherKill(): Promise<MatcherKill> {
  const socket = env(SOCKET_ENV);

  if (socket === undefined) {
    throw th(`env var ${SOCKET_ENV} is not set (path to the unix socket of the matcher process)`);
  }

  return new Promise((resolve) => {
    const connection = net.connect(socket);

    let buffer = "";

    const done = (result: MatcherKill) => {
      connection.destroy();

      resolve(result);
    };

    const nothing: MatcherKill = { stopped: false, pid: null };

    connection.setTimeout(1000, () => done(nothing));

    connection.once("connect", () => connection.write('{"type":"kill"}\n'));

    connection.on("data", (chunk) => {
      buffer += chunk;

      const end = buffer.indexOf("\n");

      if (end === -1) {
        return;
      }

      let pid: number | null = null;

      try {
        pid = JSON.parse(buffer.slice(0, end))?.data?.pid ?? null;
      } catch (e) {}

      done({ stopped: true, pid });
    });

    // no socket file (ENOENT) or nobody listens on it (ECONNREFUSED): not running
    connection.once("error", () => done(nothing));

    connection.once("close", () => done(nothing));
  });
}

export async function matcherRequest(data: Record<string, unknown>): Promise<any> {
  // realpath, throws (-> 500) when AGENTS_MD_SNIPPETS_DIR is not configured properly
  const snippetsDir = getSnippetsDir();

  // clear message at once instead of a timeout of the library
  if (!fs.existsSync(matcherBinary)) {
    throw th(`matcher binary not found: ${matcherBinary} - compile it: 'xx compile' in ${agentsMdDir}/matcher`);
  }

  const answer = await getClient(snippetsDir).request(data);

  // the process got a message right now = its countdown starts from the beginning
  const left_sec = Number(env(KEEP_ALIVE_ENV));

  if (typeof answer?.error === "string") {
    throw new HttpError(Number(answer.status) || 500, answer.error, {
      tags: answer.tags,
      errors: answer.errors,
      left_sec,
    });
  }

  return { ...answer, left_sec };
}
