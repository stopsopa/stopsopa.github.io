/**
 * The only way express talks to matcher (../../matcher/MATCHER.md): json over a unix socket to the matcher
 * process, through createClient() of /bash/socket/socket_on_demand/onDemandSocket.ts.
 *
 * Why: matcher keeps all snippets of AGENTS_MD_SNIPPETS_DIR parsed in memory (and in sync with the disk),
 * so nothing is read again on every request like it was with a cli command executed per request.
 * Nobody manages the process: the library starts the binary when nobody listens on the socket,
 * the process stops itself after KEEP_ALIVE_SEC without requests. Next request starts it again.
 *
 *   import { matcherRequest } from "./lib/matcherClient.ts";
 *
 *   const { tags, errors } = await matcherRequest({ cmd: "tags" });
 *   const { list, tags, errors } = await matcherRequest({ cmd: "search", query: { tags: ["css"] } });
 *   const { md_file, list, tags, errors } = await matcherRequest({ cmd: "match", file: "/abs/AGENTS.md" });
 *   const { meta, body, tags, errors } = await matcherRequest({ cmd: "get", file: "css/nesting.md" });
 *
 * Every answer of matcher has "tags" (all tags of all snippets, current) and "errors" (invalid snippets of the
 * library) - handlers pass both to the browser.
 *
 * Throws:
 *   - HttpError(status of matcher) when matcher answered with "error" (wrong parameter, not found ...),
 *     "tags" and "errors" of that answer go to the response too (see sendError() in snippetFile.ts)
 *   - Error (-> 500): env vars not configured, binary not compiled, no response from the process
 *
 * Where the files of the process are - env vars (.env of the project), the matcher binary and
 * ../../matcher/request.sh read the very same ones, so everybody agrees:
 *
 *   AGENTS_MD_MATCHER_SOCKET - (required) unix socket
 *   AGENTS_MD_MATCHER_LOCK   - (default `${AGENTS_MD_MATCHER_SOCKET}.lock`) lock file of the process
 *   AGENTS_MD_MATCHER_LOG    - (default `${AGENTS_MD_MATCHER_SOCKET}.log`) log of the process: start / stop,
 *                              invalid snippets, watcher
 *
 * Relative values are relative to the working directory of server.ts (root of the project) - the process is
 * started with the same one. Keep the path of the socket short: the system limits it to ~100 characters.
 * Like AGENTS_MD_SNIPPETS_DIR they are read on every request: missing value fails only requests (500).
 *
 * NOTICE: after "xx compile" in ../../matcher the running process is still the old binary.
 *         Wait KEEP_ALIVE_SEC or stop it:
 *         echo '{"cmd":"stop"}' | /bin/bash pages/ai/xx/agents_md/matcher/request.sh   (with the same env vars)
 */
import fs from "node:fs";
import path from "node:path";

import { fileURLToPath } from "node:url";

import { createClient, type Client } from "../../../../../../bash/socket/socket_on_demand/onDemandSocket.ts";

import { HttpError } from "./snippetFile.ts";

import { getSnippetsDir, SNIPPETS_DIR_ENV } from "./snippetsDir.ts";

const SOCKET_ENV = "AGENTS_MD_MATCHER_SOCKET";
const LOCK_ENV = "AGENTS_MD_MATCHER_LOCK";
const LOG_ENV = "AGENTS_MD_MATCHER_LOG";

const th = (msg: string) => new Error(`agents_md matcherClient.ts error: ${msg}`);

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// pages/ai/xx/agents_md
const agentsMdDir = path.resolve(__dirname, "..", "..");

const matcherBinary = path.join(agentsMdDir, "matcher", "target", "release", "matcher");

// the process stops that long after the last request
const KEEP_ALIVE_SEC = "300";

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

  let client = clients.get(socket);

  if (client === undefined) {
    const log = env(LOG_ENV) ?? `${socket}.log`;

    fs.mkdirSync(path.dirname(log), { recursive: true });

    // the process writes its log to `log` itself, here only what it prints outside of it (problems on start, panics)
    const append = (chunk: any) => fs.appendFileSync(log, chunk);

    client = createClient({
      socket,
      spawn: {
        program: matcherBinary,
        options: {
          // undefined = removed from env of the process: it uses its default then
          env: {
            [SOCKET_ENV]: socket,
            [LOCK_ENV]: env(LOCK_ENV),
            [LOG_ENV]: log,
            [SNIPPETS_DIR_ENV]: snippetsDir,
            KEEP_ALIVE_SEC,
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

export async function matcherRequest(data: Record<string, unknown>): Promise<any> {
  // realpath, throws (-> 500) when AGENTS_MD_SNIPPETS_DIR is not configured properly
  const snippetsDir = getSnippetsDir();

  // clear message at once instead of a timeout of the library
  if (!fs.existsSync(matcherBinary)) {
    throw th(`matcher binary not found: ${matcherBinary} - compile it: 'xx compile' in ${agentsMdDir}/matcher`);
  }

  const answer = await getClient(snippetsDir).request(data);

  if (typeof answer?.error === "string") {
    throw new HttpError(Number(answer.status) || 500, answer.error, { tags: answer.tags, errors: answer.errors });
  }

  return answer;
}
