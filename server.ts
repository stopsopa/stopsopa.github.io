/**
 * Local development server (Express + HTTPS/HTTP).
 * Executed directly by node (native type stripping) - no transpilation, excluded in transpile.ignore.
 *
 *   node server.ts --flag "some_flag"
 *
 * Protocols are taken from NODE_SERVER_PROTOCOLS (.env), e.g. "http https",
 * ports from NODE_API_PORT (http) and NODE_API_PORT_HTTPS (https).
 */

// endpoints of pages/ai/xx/agents_md (matcher of snippets), see pages/ai/xx/agents_md/express/endpoints.md
// WARNING: only loading this module checks all AGENTS_MD_* env vars and throws when one is missing / wrong -
// the server doesn't start then (see the top of that file)
import agentsMdRouter from "./pages/ai/xx/agents_md/express/index.ts";

import path from "path";

import fs from "fs";

import http from "http";

import express from "express";

import type { Request, Response } from "express";

import type { Server } from "net";

import * as dotenv from "dotenv";

// @ts-ignore nlab/env has no type declarations
import { get, getThrow, getIntegerThrow } from "nlab/env";

// Replace SPDY with native HTTPS
import https from "https";

import serveIndex from "serve-index";

import { fileURLToPath } from "url";

// @ts-ignore @types/multer is not installed
import multer from "multer";
import sharp from "sharp";

// 👇 ADD THIS
// import { injectServiceWorkerMiddleware } from "./.github/injectServiceWorker_middleware.ts";

// imported directly from .ts (native type stripping), see .github/sha384.md
import sha384Express from "./.github/sha384.express.ts";

type Protocol = "http" | "https";

// request after multer's upload.single("image") - only fields used below
type UploadRequest = Request & { file?: { buffer: Buffer } };

const th = (msg: string) => new Error(`server.ts error: ${msg}`);

const env = path.resolve(".", ".env");

if (!fs.existsSync(env)) {
  throw th(`File ${env} doesn't exist`);
}

dotenv.config({
  path: env,
});

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const log = console.log;

const protocols: string[] = getThrow("NODE_SERVER_PROTOCOLS")
  .split(" ")
  .map((k: string) => k.trim())
  .filter(Boolean);

const protocolsPorts: Record<Protocol, number> = {
  http: getIntegerThrow("NODE_API_PORT"),
  https: getIntegerThrow("NODE_API_PORT_HTTPS"),
};

{
  if (protocols.length === 0) {
    throw th(`NODE_SERVER_PROTOCOLS is not defined`);
  }

  protocols.forEach((protocol) => {
    if (!/^https?$/.test(protocol)) {
      throw th(`NODE_SERVER_PROTOCOLS >${get("NODE_SERVER_PROTOCOLS")}<: protocol ${protocol} is not supported`);
    }
  });
}

const host = "0.0.0.0";

const web = path.resolve(__dirname);

const app = express();

app.use(express.urlencoded({ extended: true }));

app.use(express.json());

app.all("/ping", (req, res) => {
  res.end("ok");
});

const upload = multer({ storage: multer.memoryStorage() });

app.post("/api/upload-image", upload.single("image"), async (req: Request, res: Response) => {
  try {
    const file = (req as UploadRequest).file;
    if (!file) {
      res.status(400).json({ error: "No image provided" });
      return;
    }
    let name: string = req.body.name || "image";
    name = name.replace(/[^a-zA-Z0-9_]/g, "");
    if (!name) name = "image";

    const sizeConfigPath = path.join(__dirname, "homepage", "size.json");
    let targetWidth = 100,
      targetHeight = 100;
    if (fs.existsSync(sizeConfigPath)) {
      const config = JSON.parse(fs.readFileSync(sizeConfigPath, "utf-8"));
      if (config.width) targetWidth = config.width;
      if (config.height) targetHeight = config.height;
    }

    const outputDir = path.join(__dirname, "homepage", "img");
    if (!fs.existsSync(outputDir)) {
      fs.mkdirSync(outputDir, { recursive: true });
    }

    const fileName = `${name}.png`;
    const absolutePath = path.join(outputDir, fileName);

    await sharp(file.buffer)
      .resize(targetWidth, targetHeight, {
        fit: "cover",
        position: "center",
      })
      .png()
      .toFile(absolutePath);

    const relativePath = `/homepage/img/${fileName}`;

    res.json({
      success: true,
      relativePath: relativePath,
      absolutePath: absolutePath,
    });
  } catch (err) {
    console.error("Image processing error:", err);
    res.status(500).json({ error: err.message });
  }
});

// 👇 LOGGING
app.use((req, res, next) => {
  log(`${req.method} ${req.url}`);
  next();
});

// 👇 hashes for sha384.sh:: markers, used by .github/sha384.browser.ts (loaded in js/github.js)
//      GET /sha384/hash?path=pages/node/curl.js
//      GET /sha384/browser.js
app.use("/sha384", sha384Express(web));

// 👇 POST /agents_md/matcher  {"file": "/abs/path/AGENTS.md"}
app.use("/agents_md", agentsMdRouter);

// 👇 SERVICE WORKER INJECTION MIDDLEWARE (IMPORTANT)
// app.use(injectServiceWorkerMiddleware(web));

app.use(
  express.static(web, {
    // http://expressjs.com/en/resources/middleware/serve-static.html
    // maxAge: 60 * 60 * 24 * 1000 // in milliseconds
    // maxAge: "356 days", // in milliseconds max-age=30758400
    cacheControl: true, // Enable Cache-Control header
    etag: true, // Enable ETag generation
    immutable: false, // Set to false to allow revalidation
    lastModified: true, // Enable Last-Modified header
    maxAge: "1d", // Set a reasonable max-age (1 day)
    setHeaders: function (res) {
      // res.setHeader("Cache-Control", "public, max-age=86400, must-revalidate");
      // this will try revalidate only aftera a day

      res.setHeader("Cache-Control", "no-cache, must-revalidate");
      // force revalidation on every request
    },
  }),
  serveIndex(web, { icons: true })
);

/**
 * Creates and starts server for given protocol.
 * http: plain http.createServer(app) - the same what app.listen() does internally.
 * https: certificate from cert/cert/server.{crt,key} (see cert/refresh.sh).
 */
function createServer(protocol: Protocol = "http") {
  if (!/^https?$/.test(protocol)) {
    throw th(`protocol ${protocol} is not supported`);
  }
  const port = protocolsPorts[protocol];

  let server: Server;
  if (protocol === "https") {
    const options = {
      key: fs.readFileSync(path.resolve(__dirname, "cert", "cert", `server.key`)),
      cert: fs.readFileSync(path.resolve(__dirname, "cert", "cert", `server.crt`)),
    };

    const httpsServer = https.createServer(options, app);

    // Error handling for HTTPS server errors
    httpsServer.on("error", (err) => {
      console.error("HTTPS Server error:", err);
    });

    // Handle socket errors
    httpsServer.on("clientError", (err, socket) => {
      console.error("Client error:", err);
      if (socket.writable) {
        socket.end("HTTP/1.1 400 Bad Request\r\n\r\n");
      }
    });

    server = httpsServer;
  } else {
    server = http.createServer(app);
  }

  server.listen(port, () => {
    const dumpFile = path.resolve(__dirname, "var", `server_js_${protocol}.log`);
    const dumpFileRelative = path.relative(process.cwd(), dumpFile);

    const msg = `
   🌎  Server is running ${protocol.toUpperCase()}
          ${protocol}://${host}:${port}
          ${protocol}://${process.env.LOCAL_HOSTS}:${port}/index.html
          dump file ${dumpFileRelative}
`;

    fs.writeFileSync(dumpFile, msg);

    setTimeout(() => {
      log(msg);
    }, 4000);
  });
}

protocols.forEach((protocol) => {
  createServer(protocol as Protocol);
});

if (protocols.length > 0) {
  const red = `\x1b[41m`;
  const reset = `\x1b[0m`;

  log(`
${red}NOTICE: make sure to add ${process.env.LOCAL_HOSTS} to /etc/hosts                 ${reset}
${red}                                                                                  ${reset}
${red} 127.0.0.1       localhost ${process.env.LOCAL_HOSTS} kubernetes.docker.internal    ${reset}
${red}                                                                                  ${reset}
${red} and be aware of this issue on mac with /etc/hosts https://superuser.com/a/1297335${reset}
`);
}
