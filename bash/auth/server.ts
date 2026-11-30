/**
 * Simplest possible static server for the demo: serves only index.html from this directory.
 * It stands in for any static hosting (like github pages) - it has no logic related to passwords.
 * Don't call directly, use the wrapper server.sh.
 *
 * Executed directly by node (native type stripping) - only erasable typescript syntax allowed here.
 *
 * Examples:
 *   node server.ts                       # http://localhost:8765/index.html
 *   AUTH_DEMO_PORT=9000 node server.ts   # http://localhost:9000/index.html
 */
import http, { type IncomingMessage, type ServerResponse } from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const dir: string = path.dirname(fileURLToPath(import.meta.url));

const port: number = parseInt(process.env.AUTH_DEMO_PORT || "8765", 10);

const server = http.createServer((req: IncomingMessage, res: ServerResponse) => {
  const pathname: string = (req.url || "/").split("?")[0];

  if (req.method === "GET" && (pathname === "/" || pathname === "/index.html")) {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });

    // read on every request, so edits of index.html are visible without restart
    res.end(fs.readFileSync(path.join(dir, "index.html")));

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
  console.log(`server.ts: landing page http://localhost:${port}/index.html (ctrl+c to stop)`);
});
