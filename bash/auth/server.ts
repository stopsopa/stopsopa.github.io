/**
 * Simplest possible static server for the demo: serves only auth.html from the root of the project
 * (the landing page lives there to have the shortest possible url after release to github pages).
 * It stands in for any static hosting (like github pages) - it has no logic related to passwords.
 * Don't call directly, use the wrapper server.sh.
 *
 * Executed directly by node (native type stripping) - only erasable typescript syntax allowed here.
 *
 * Examples:
 *   node server.ts                       # http://localhost:8765/auth.html
 *   AUTH_DEMO_PORT=9000 node server.ts   # http://localhost:9000/auth.html
 */
import http, { type IncomingMessage, type ServerResponse } from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const dir: string = path.dirname(fileURLToPath(import.meta.url));

const port: number = parseInt(process.env.AUTH_DEMO_PORT || "8765", 10);

const server = http.createServer((req: IncomingMessage, res: ServerResponse) => {
  const pathname: string = (req.url || "/").split("?")[0];

  if (req.method === "GET" && (pathname === "/" || pathname === "/auth.html")) {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });

    // read on every request, so edits of auth.html are visible without restart
    res.end(fs.readFileSync(path.join(dir, "..", "..", "auth.html")));

    return;
  }

  res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });

  res.end("404");
});

server.on("error", (e: Error) => {
  process.stderr.write(`server.ts error: ${e.message}\n`);

  process.exit(1);
});

server.listen(port, "127.0.0.1", () => {
  console.log(`server.ts: landing page http://localhost:${port}/auth.html (ctrl+c to stop)`);
});
