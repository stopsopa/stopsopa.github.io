/**
 * Delivers values typed (or autofilled by a password manager extension like Bitwarden)
 * in the browser to the stdout of this process.
 *
 * Reason: to reuse the browser integration of the password manager from cli scripts,
 * without any backend - the landing page is just a static html file (see auth.html).
 * Don't call directly, use the wrapper auth.sh.
 *
 * Executed directly by node (native type stripping) - only erasable typescript syntax allowed here.
 *
 * Steps:
 *   1. start temporary http listener on 127.0.0.1 on random free port
 *   2. generate one-time random "state" (nonce)
 *   3. open the browser on "<url>#<port>.<state>.<field>,<field>,..."
 *      (fragment is never sent to the server hosting the page, the page builds one input per field)
 *   4. the page asks for optional html to show above the fields: GET http://127.0.0.1:<port>/html?state=<state>
 *   5. the page sends all fields + state with fetch() POST to http://127.0.0.1:<port>/
 *      (when the browser blocks fetch, the page falls back to regular form POST - top level navigation)
 *   6. when state matches: print the values to stdout, respond 200 and exit 0
 *      (then the page runs its onDelivered() which closes the tab)
 *
 *   Meanwhile the page keeps GET http://127.0.0.1:<port>/wait?state=<state> open. When this process ends
 *   without receiving the values (Ctrl+C, timeout, kill) that connection breaks and the page
 *   runs its onCancelled() which closes the tab too.
 *   It works also the other way: when the tab is closed (or reloaded) before the values were sent,
 *   the same connection breaks on this side and this process ends with an error (exit 1).
 *
 * --html     read html from stdin and show it on the page above the fields.
 *            It is a flag (stdin is not read without it) on purpose: reading stdin always
 *            would hang or steal the input of the calling script when stdin is not a terminal.
 *            <script> tags in that html (inline and with src) are executed by the page.
 *
 * Only the values go to stdout, everything else goes to stderr.
 *
 * Output modes:
 *   (default)                        one field "password", printed as is
 *   --json <field> [<field> ...]     one line of json: {"<field>":"<value>", ...}
 *   --map <field> <ENV> [...]        pairs: name of the field + name of env var, printed as lines
 *                                      ENV='value'
 *                                    safe to source in bash (single quotes, ' escaped as '\'')
 *                                    so it can be saved to a file and passed to bash/exportsource.sh
 *
 * Field names: only a-z A-Z 0-9 _ ("state" is reserved).
 * Field with "pass", "secret" or "token" in the name is rendered as masked input (type="password").
 *
 * Examples:
 *   node auth.ts "http://localhost:8765/auth.html"
 *   node auth.ts "http://localhost:8765/auth.html" --browser Firefox
 *   BROWSER=firefox node auth.ts "http://localhost:8765/auth.html"
 *   AUTH_TIMEOUT=30 node auth.ts "http://localhost:8765/auth.html"     # give up after 30 sec (default 120)
 *   node auth.ts "http://localhost:8765/auth.html" --json username password extra_data
 *   node auth.ts "http://localhost:8765/auth.html" --map username MY_USER password MY_PASS
 *   node auth.ts "http://localhost:8765/auth.html" --browser Firefox --json username password
 *   echo "<h2>Production database</h2>" | node auth.ts "http://localhost:8765/auth.html" --html --json username password
 *
 * Terminal mode: env var CLIAUTH_NO_BROWSER=true (only the exact value "true") - for pure terminal
 * environment (ssh, no browser). No listener, no browser:
 *   1. print the url which would be opened in the browser and the name of the login item in Bitwarden
 *      (query string of the url) - to stderr, stdout is only for the values
 *   2. ask for each field in the terminal, one by one (read from /dev/tty: works inside $(...) and
 *      when stdin is taken by --html). Field with "pass", "secret" or "token" in the name is not echoed.
 *   3. print the values to stdout in the same format as usual and exit 0
 * --html, --browser, AUTH_TIMEOUT and AUTH_PORT are ignored in this mode. Ctrl+C: exit 1.
 *   CLIAUTH_NO_BROWSER=true node auth.ts "http://localhost:8765/auth.html?p=github.com/a/b&s=x.sh" --json username password
 *
 * Exit codes: 0 - values printed, 1 - error or timeout
 */
import http, { type IncomingMessage, type ServerResponse } from "node:http";
import crypto from "node:crypto";
import fs from "node:fs";
import { spawn } from "node:child_process";
import type { AddressInfo } from "node:net";
import tty from "node:tty";
import readline from "node:readline";
import { Writable } from "node:stream";

type Mode = "plain" | "json" | "map";

type Args = {
  url: string | undefined;
  browser: string;
  mode: Mode;
  // names of the fields to render in the browser
  fields: string[];
  // only for mode "map": names of env vars, the same order as fields
  envs: string[];
  // true: read html from stdin and show it on the page above the fields
  html: boolean;
};

const MAX_BODY_BYTES: number = 64 * 1024;

const FIELD_REG = /^[a-zA-Z0-9_]+$/;

const ENV_REG = /^[a-zA-Z_][a-zA-Z0-9_]*$/;

const log = (msg: string): void => {
  process.stderr.write(`auth.ts: ${msg}\n`);
};

function fail(msg: string): never {
  process.stderr.write(`auth.ts error: ${msg}\n`);
  process.exit(1);
}

/**
 * Extracts url, optional browser and output mode from cli arguments.
 * --json and --map collect all following arguments up to the next argument starting with "--".
 * Browser priority: --browser argument, then BROWSER env var, then system default.
 */
function parseArgs(argv: string[]): Args {
  let url: string | undefined;
  let browser: string = process.env.BROWSER || "";
  let mode: Mode = "plain";
  let html = false;
  // what the currently processed argument belongs to
  let collecting: "none" | "json" | "map" = "none";

  const list: string[] = [];

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];

    if (arg === "--browser") {
      i += 1;
      browser = argv[i] || "";
      collecting = "none";
    } else if (arg === "--html") {
      html = true;
      collecting = "none";
    } else if (arg === "--json" || arg === "--map") {
      if (mode !== "plain") {
        fail("--json and --map can be used only once and not together");
      }

      mode = arg === "--json" ? "json" : "map";
      collecting = mode;
    } else if (arg.startsWith("--")) {
      fail(`unknown argument >${arg}<`);
    } else if (collecting === "none") {
      // second value which is not a flag and not a value of a flag - most likely arguments
      // of the calling script passed here by mistake ("${@}")
      if (url !== undefined) {
        fail(`unexpected argument >${arg}<, the url of the landing page is already given >${url}<`);
      }

      url = arg;
    } else {
      list.push(arg);
    }
  }

  let fields: string[] = ["password"];
  let envs: string[] = [];

  if (mode === "json") {
    fields = list;
  }

  if (mode === "map") {
    if (list.length % 2 !== 0) {
      fail(`--map expects pairs: <field> <ENV> [<field> <ENV> ...], got ${list.length} values`);
    }

    fields = list.filter((_, i) => i % 2 === 0);
    envs = list.filter((_, i) => i % 2 === 1);
  }

  if (fields.length === 0) {
    fail(`--${mode} expects at least one field`);
  }

  for (const field of fields) {
    if (!FIELD_REG.test(field) || field === "state") {
      fail(`invalid name of the field >${field}<, allowed characters: a-z A-Z 0-9 _ ("state" is reserved)`);
    }
  }

  if (new Set(fields).size !== fields.length) {
    fail(`names of the fields have to be unique: ${fields.join(", ")}`);
  }

  for (const env of envs) {
    if (!ENV_REG.test(env)) {
      fail(`invalid name of env var >${env}<`);
    }
  }

  return { url, browser, mode, fields, envs, html };
}

/**
 * Builds what will be printed to stdout, depending on the mode:
 *   plain: value of the only field
 *   json:  {"field":"value",...}
 *   map:   ENV='value' lines, safe to source in bash
 */
function formatOutput(args: Args, values: string[]): string {
  if (args.mode === "json") {
    return JSON.stringify(Object.fromEntries(args.fields.map((field, i) => [field, values[i]])));
  }

  if (args.mode === "map") {
    // single quotes, each ' in the value replaced with '\'' - nothing in the value is interpreted by bash
    return args.envs.map((env, i) => `${env}='${values[i].replaceAll("'", "'\\''")}'`).join("\n");
  }

  return values[0];
}

/**
 * Opens given url in the browser, without waiting for the browser process.
 *   macOS:   open [-a <browser>] <url>
 *   windows: rundll32 url.dll,FileProtocolHandler <url>   (or "<browser> <url>")
 *   other:   xdg-open <url>                               (or "<browser> <url>")
 */
function openBrowser(url: string, browser: string): void {
  let cmd: string;
  let args: string[];

  if (process.platform === "darwin") {
    cmd = "open";
    args = browser ? ["-a", browser, url] : [url];
  } else if (browser) {
    cmd = browser;
    args = [url];
  } else if (process.platform === "win32") {
    cmd = "rundll32";
    args = ["url.dll,FileProtocolHandler", url];
  } else {
    cmd = "xdg-open";
    args = [url];
  }

  const child = spawn(cmd, args, { stdio: "ignore", detached: true });

  // not fatal: user can still open the url printed to stderr manually
  child.on("error", (e: Error) => log(`can't launch the browser (${cmd}): ${e.message} - open the url above manually`));

  child.unref();
}

function respond(res: ServerResponse, status: number, text: string): void {
  res.writeHead(status, {
    "Content-Type": "text/html; charset=utf-8",
    "Access-Control-Allow-Origin": origin,
    Connection: "close",
  });
  res.end(
    `<!doctype html><meta charset="utf-8"><title>auth</title><body style="font-family: sans-serif"><h3>${text}</h3>`
  );
}

const args: Args = parseArgs(process.argv.slice(2));

const { url, browser } = args;

if (!url) {
  fail(
    "url of the landing page not specified, usage: node auth.ts <url> [--browser <name>] [--html] [--json <field> ... | --map <field> <ENV> ...]"
  );
}

/**
 * Origin of the landing page: the only origin allowed (CORS) to read responses of the listener,
 * the page talks to the listener with fetch().
 */
let origin: string;

try {
  origin = new URL(url).origin;
} catch {
  fail(`invalid url of the landing page >${url}<`);
}

// terminal mode (see the top comment): no listener, no browser, the values are typed in the terminal
const noBrowser: boolean = process.env.CLIAUTH_NO_BROWSER === "true";

/**
 * Terminal mode: prints what the user needs to find the values in the password manager manually,
 * asks for each field in the terminal and prints the values to stdout in the usual format.
 * Always ends the process: exit 0 after the last field, exit 1 on Ctrl+C or when the terminal is closed.
 */
const terminal = async (): Promise<void> => {
  const target = url as string;

  /**
   * Input: the terminal itself (/dev/tty), not stdin - stdin might be the html for --html
   * or a pipe, and stdout is usually captured by $(...).
   * Where there is no /dev/tty (windows) stdin is used, if it is a terminal.
   */
  const openInput = (): NodeJS.ReadableStream => {
    try {
      return new tty.ReadStream(fs.openSync("/dev/tty", "r"));
    } catch {
      if (process.stdin.isTTY) {
        return process.stdin;
      }

      return fail(
        "CLIAUTH_NO_BROWSER=true needs a terminal to ask for the values: can't open /dev/tty and stdin is not a terminal"
      );
    }
  };

  // true: nothing typed is shown (masked fields). Everything visible goes to stderr
  let muted = false;

  const output = new Writable({
    write(chunk, _encoding, callback) {
      if (!muted) {
        process.stderr.write(chunk);
      }

      callback();
    },
  });

  const rl = readline.createInterface({ input: openInput(), output, terminal: true });

  // true: the process is ending on purpose - "close" of readline is not an error then
  let finished = false;

  // readline takes over Ctrl+C in the terminal - without this handler it would be ignored
  rl.on("SIGINT", () => {
    finished = true;

    // restores the terminal (echo, line mode)
    rl.close();

    process.stderr.write("\n");

    fail("cancelled with Ctrl+C");
  });

  rl.on("close", () => {
    if (!finished) {
      fail("the terminal was closed before all values were provided");
    }
  });

  // one field: prompt on stderr, masked field is not echoed
  const ask = (field: string): Promise<string> =>
    new Promise((resolve) => {
      if (/pass|secret|token/i.test(field)) {
        process.stderr.write(`  ${field} (not echoed): `);

        muted = true;

        rl.question("", (value: string) => {
          muted = false;

          process.stderr.write("\n");

          resolve(value);
        });
      } else {
        rl.question(`  ${field}: `, resolve);
      }
    });

  // query string exactly as given in the url (not decoded) = name of the login item in Bitwarden
  const withoutHash: string = target.split("#")[0];

  const queryIndex: number = withoutHash.indexOf("?");

  const item: string = queryIndex === -1 ? "(no query string in the url)" : withoutHash.slice(queryIndex);

  process.stderr.write(
    [
      "",
      "auth.ts: CLIAUTH_NO_BROWSER=true - terminal mode: no listener, no browser",
      "",
      `  url (would be opened in the browser):  ${target}`,
      `  name of the login item in Bitwarden:   ${item}`,
      "",
      "  provide the values (Ctrl+C to cancel):",
      "",
      "",
    ].join("\n")
  );

  const values: string[] = [];

  for (const field of args.fields) {
    let value: string = await ask(field);

    // the same rule as in the browser: default mode doesn't accept empty password
    while (args.mode === "plain" && value === "") {
      log("empty password - try again");

      value = await ask(field);
    }

    values.push(value);
  }

  finished = true;

  rl.close();

  process.stderr.write("\n");

  process.stdout.write(`${formatOutput(args, values)}\n`, () => process.exit(0));
};

// html to show on the page above the fields - the page fetches it from the listener (GET /html)
// (not read in terminal mode: there is no page to show it on)
const html: string = args.html && !noBrowser ? fs.readFileSync(0, "utf8") : "";

const timeoutSec: number = parseInt(process.env.AUTH_TIMEOUT || "120", 10);

// one-time secret: only the page opened by this process knows it
const state: string = crypto.randomBytes(16).toString("hex");

// true: correct values were received - closing of the tab after that is expected, not an error (see GET /wait)
let delivered = false;

const server = http.createServer((req: IncomingMessage, res: ServerResponse) => {
  const reqUrl = new URL(req.url || "/", "http://127.0.0.1");

  /**
   * CORS preflight. Needed when the landing page is hosted on public https domain (e.g. github pages):
   * browsers can ask with OPTIONS before a request from public site to local address.
   * "Access-Control-Allow-Private-Network" is the answer for Chrome "Private Network Access" preflight.
   * Only the origin of the landing page is allowed.
   */
  if (req.method === "OPTIONS") {
    res.writeHead(204, {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": req.headers["access-control-request-headers"] || "content-type",
      "Access-Control-Allow-Private-Network": "true",
      "Access-Control-Max-Age": "600",
      Connection: "close",
    });

    res.end();

    return;
  }

  // GET /html?state=<state> - html passed through stdin (--html), empty when not passed
  if (req.method === "GET" && reqUrl.pathname === "/html") {
    if (reqUrl.searchParams.get("state") === state) {
      res.writeHead(200, {
        "Content-Type": "text/html; charset=utf-8",
        "Access-Control-Allow-Origin": origin,
        Connection: "close",
      });

      res.end(html);
    } else {
      respond(res, 403, "Wrong state - request rejected");
    }

    return;
  }

  /**
   * GET /wait?state=<state> - the way the page finds out that this process is gone without receiving
   * the values (Ctrl+C in the terminal, timeout, kill), to close its tab.
   * The response is started (headers + first bytes) and never finished: it stays open as long as this process
   * lives. When the process ends - no matter how - the system closes the connection, the page sees the end
   * of the response and calls its onCancelled(). No signal handlers needed here.
   */
  if (req.method === "GET" && reqUrl.pathname === "/wait") {
    if (reqUrl.searchParams.get("state") === state) {
      res.writeHead(200, {
        "Content-Type": "text/plain; charset=utf-8",
        "Access-Control-Allow-Origin": origin,
        "Cache-Control": "no-store",
      });

      // sent straight away, so fetch() in the page resolves and the page knows the connection is established
      res.write("waiting\n");

      /**
       * The same connection in the other direction: this response is never finished by us, so "close" means
       * that the page is gone - the user closed the tab (or reloaded it, or the browser was closed).
       * Nobody is going to send the values anymore: end with an error instead of waiting for the timeout.
       */
      res.on("close", () => {
        if (!delivered) {
          fail("the tab of the browser was closed (or reloaded) before the values were sent");
        }
      });
    } else {
      respond(res, 403, "Wrong state - request rejected");
    }

    return;
  }

  if (req.method !== "POST") {
    respond(res, 405, "Only POST is allowed");

    return;
  }

  let body = "";

  req.on("data", (chunk: Buffer) => {
    body += chunk;

    if (body.length > MAX_BODY_BYTES) {
      req.destroy();
    }
  });

  req.on("end", () => {
    const params = new URLSearchParams(body);

    if (params.get("state") !== state) {
      log("request with wrong state rejected");

      respond(res, 403, "Wrong state - request rejected");

      return;
    }

    const values: string[] = args.fields.map((field) => params.get(field) || "");

    // in other modes empty values are allowed - it is up to the caller to validate them
    if (args.mode === "plain" && values[0] === "") {
      respond(res, 400, "Empty password - go back and try again");

      return;
    }

    /**
     * The body of this response is visible only in the fallback path: when the browser blocked fetch()
     * and the page sent the values with regular form POST (top level navigation), so the browser shows
     * this response instead of auth.html.
     * Then onDelivered() from auth.html is not reachable from here (it is another document), so instead
     * of defining it second time we go back to auth.html with the hash "#delivered":
     * auth.html sees that hash and calls its own onDelivered().
     * (when the values were sent with fetch() the body is ignored and auth.html calls onDelivered() itself)
     */
    const deliveredUrl: string = JSON.stringify(`${url.split("#")[0]}#delivered`).replaceAll("<", "\\u003c");

    delivered = true;

    respond(
      res,
      200,
      `Delivered to the CLI. You can close this tab.<script>location.replace(${deliveredUrl})</script>`
    );

    // exit only after response and stdout are flushed
    res.on("finish", () => {
      process.stdout.write(`${formatOutput(args, values)}\n`, () => process.exit(0));
    });
  });
});

server.on("error", (e: Error) => fail(`listener failed: ${e.message}`));

/**
 * Port of the listener:
 *   default (AUTH_PORT not set): port 0 = the system picks a free port itself, in the moment of binding.
 *     Collision with existing server is not possible: we never choose the number, so there is nothing to collide.
 *   AUTH_PORT=<number>: exactly that port. When it is taken by another server binding fails (EADDRINUSE)
 *     and the script ends with an error (see server.on("error") above) - it never shares or takes over a port.
 */
const listenPort: number = parseInt(process.env.AUTH_PORT || "0", 10);

if (Number.isNaN(listenPort) || listenPort < 0 || listenPort > 65535) {
  fail(`invalid port in env var AUTH_PORT=>${process.env.AUTH_PORT}<`);
}

// called when the listener is bound to its port: builds the final url and opens the browser
const onListening = (): void => {
  const { port } = server.address() as AddressInfo;

  /**
   * The url can have its own hash: "<base>#<own hash>". There can be only one hash in the url,
   * so it is moved behind our part, after a slash:
   *   <base>#<port>.<state>.<fields>/<own hash>
   * The page restores "<base>#<own hash>" in the address bar after reading our part.
   */
  const hashIndex = url.indexOf("#");

  const base = hashIndex === -1 ? url : url.slice(0, hashIndex);

  const ownHash = hashIndex === -1 ? "" : `/${url.slice(hashIndex + 1)}`;

  const target = `${base}#${port}.${state}.${args.fields.join(",")}${ownHash}`;

  log(`listener launched on http://127.0.0.1:${port}/ (timeout ${timeoutSec} sec)`);

  // every way of ending this process (values delivered, timeout, error) goes through process.exit()
  // and the listener lives exactly as long as this process
  process.on("exit", (code: number) => log(`listener on http://127.0.0.1:${port}/ closed (exit code ${code})`));
  log(`opening ${target}`);

  openBrowser(target, browser);
};

if (noBrowser) {
  // terminal mode: the listener is never started, no timeout - the user types as long as needed
  terminal();
} else {
  server.listen(listenPort, "127.0.0.1", onListening);

  setTimeout(() => fail(`timeout: no values received in ${timeoutSec} sec`), timeoutSec * 1000);
}
