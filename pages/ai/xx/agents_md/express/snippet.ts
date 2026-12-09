/**
 * Handler of /agents_md/snippet - returns content of one snippet from ../snippets
 *
 *   GET  /agents_md/snippet?path=typescript/tsconfig.md
 *   POST /agents_md/snippet  {"path": "typescript/tsconfig.md"}
 *
 * Only files inside ../snippets can be read. Protection against going up in directories:
 *   1. whitelist of characters (no "\", "%", NUL, spaces, ...), has to end with .md
 *   2. no absolute path, no empty / "." / ".." segment
 *   3. resolved path has to stay inside snippets dir
 *   4. realpath (symlinks resolved) has to stay inside realpath of snippets dir
 *
 * Documented in endpoints.md
 */
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import type { Request, Response } from "express";

const snippetsDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "snippets");

// error which should end up as 4xx response
class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

// true if target is anything below dir (dir itself gives false)
function isInside(dir: string, target: string): boolean {
  const rel = path.relative(dir, target);

  return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel);
}

/**
 * Validates "path" parameter and returns absolute, real path of the snippet.
 * Throws HttpError on anything suspicious.
 */
async function resolveSnippet(input: unknown): Promise<string> {
  if (typeof input !== "string" || input === "") {
    throw new HttpError(400, "'path' is required");
  }

  if (!/^[A-Za-z0-9_\-./]+$/.test(input)) {
    throw new HttpError(400, "'path' contains not allowed characters");
  }

  if (!input.endsWith(".md")) {
    throw new HttpError(400, "'path' has to end with .md");
  }

  if (input.startsWith("/")) {
    throw new HttpError(400, "'path' has to be relative to snippets directory");
  }

  if (input.split("/").some((segment) => segment === "" || segment === "." || segment === "..")) {
    throw new HttpError(400, "'path' can't contain empty, '.' or '..' segments");
  }

  const resolved = path.resolve(snippetsDir, input);

  if (!isInside(snippetsDir, resolved)) {
    throw new HttpError(400, "'path' points outside of snippets directory");
  }

  let real: string;
  try {
    real = await fs.realpath(resolved);
  } catch {
    throw new HttpError(404, "snippet not found");
  }

  if (!isInside(await fs.realpath(snippetsDir), real)) {
    throw new HttpError(400, "'path' points outside of snippets directory");
  }

  const stat = await fs.stat(real);

  if (!stat.isFile()) {
    throw new HttpError(404, "snippet not found");
  }

  return real;
}

export default async function snippet(req: Request, res: Response) {
  const input = req.method === "POST" ? req.body?.path : req.query.path;

  try {
    const file = await resolveSnippet(input);

    const content = await fs.readFile(file, "utf8");

    res.json({
      // relative to ../snippets - the same format as "snippet" in /matcher response
      snippet: input,
      content,
    });
  } catch (e) {
    if (e instanceof HttpError) {
      res.status(e.status).json({ error: e.message });
    } else {
      res.status(500).json({ error: String((e as Error)?.message || e) });
    }
  }
}
