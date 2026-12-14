/**
 * Shared logic of the snippet CRUD handlers (../snippet/get.ts, post.ts, put.ts, delete.ts):
 * validation of the "file" parameter, validation of { meta, body } payload, reading a snippet for the response,
 * error responses.
 *
 * "file" is a path relative to AGENTS_MD_MATCHER_DIR/snippets (see snippetsDir.ts), like "directory/another/file.md".
 * Nothing outside of that directory can be read / written / deleted. Protection against going up in directories:
 *   1. whitelist of characters (no "\", "%", NUL, spaces, ...), has to end with .md
 *   2. no absolute path, no empty / "." / ".." segment
 *   3. resolved path has to stay inside snippets dir
 *   4. realpath (symlinks resolved) has to stay inside realpath of snippets dir
 *      (for not existing file: realpath of the closest existing parent directory)
 *
 *   const snippetsDir = getSnippetsDir();
 *
 *   const file = await resolveExisting(snippetsDir, "a/b.md"); // realpath, HttpError 400 / 404
 *   const file = await resolveNew(snippetsDir, "a/b.md");      // not existing yet, HttpError 400 / 409
 *
 *   const { description, tags, body } = validatePayload(req.body); // HttpError 400, tags undefined when not sent
 *
 *   res.json(await loadSnippet(snippetsDir, file));  // { meta: { description, created, tags, relative_path }, body }
 *
 *   tagsOf({ tags: "Node, typescript,, node" })      // ["node", "typescript"]
 *
 *   catch (e) { sendError(res, e); }                           // HttpError -> its status, anything else -> 500
 */
import fs from "node:fs/promises";
import path from "node:path";

import type { Response } from "express";

import { decodeSnippet } from "./snippetCodec.ts";

// error which should end up as 4xx response
// extra - more fields for the json of the response ("tags" and "errors" of matcher, see matcherClient.ts)
export class HttpError extends Error {
  status: number;
  extra: Record<string, unknown>;
  constructor(status: number, message: string, extra: Record<string, unknown> = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

// common catch block of all handlers
export function sendError(res: Response, e: unknown) {
  if (e instanceof HttpError) {
    res.status(e.status).json({ error: e.message, ...e.extra });
  } else {
    res.status(500).json({ error: String((e as Error)?.message || e) });
  }
}

// true if target is anything below dir (dir itself gives false)
export function isInside(dir: string, target: string): boolean {
  const rel = path.relative(dir, target);

  return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel);
}

// current local time in the format of "created" in metadata: 2025-06-10 12:50:40
export function now(): string {
  const d = new Date();

  const p = (n: number) => String(n).padStart(2, "0");

  return (
    `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ` +
    `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
  );
}

/**
 * Validates the form of "file" parameter (steps 1-3 from the top comment), nothing is checked on the disk.
 * Returns absolute path (symlinks not resolved).
 */
function validateFile(snippetsDir: string, input: unknown): string {
  if (typeof input !== "string" || input === "") {
    throw new HttpError(400, "'file' is required");
  }

  if (!/^[A-Za-z0-9_\-./]+$/.test(input)) {
    throw new HttpError(400, "'file' contains not allowed characters");
  }

  if (!input.endsWith(".md")) {
    throw new HttpError(400, "'file' has to end with .md");
  }

  if (input.startsWith("/")) {
    throw new HttpError(400, "'file' has to be relative to snippets directory");
  }

  if (input.split("/").some((segment) => segment === "" || segment === "." || segment === "..")) {
    throw new HttpError(400, "'file' can't contain empty, '.' or '..' segments");
  }

  const resolved = path.resolve(snippetsDir, input);

  if (!isInside(snippetsDir, resolved)) {
    throw new HttpError(400, "'file' points outside of snippets directory");
  }

  return resolved;
}

/**
 * Validates "file" parameter and returns absolute, real path of the existing snippet.
 * snippetsDir - realpath of AGENTS_MD_MATCHER_DIR/snippets.
 * Throws HttpError on anything suspicious.
 */
export async function resolveExisting(snippetsDir: string, input: unknown): Promise<string> {
  const resolved = validateFile(snippetsDir, input);

  let real: string;
  try {
    real = await fs.realpath(resolved);
  } catch {
    throw new HttpError(404, "snippet not found");
  }

  if (!isInside(snippetsDir, real)) {
    throw new HttpError(400, "'file' points outside of snippets directory");
  }

  const stat = await fs.stat(real);

  if (!stat.isFile()) {
    throw new HttpError(404, "snippet not found");
  }

  return real;
}

/**
 * Validates "file" parameter of a snippet which is going to be created and returns its absolute path.
 * Nothing is created here. Checks:
 *   - nothing exists under that path yet (409)
 *   - the closest existing parent is a directory and its realpath stays inside snippets dir
 *     (so missing directories can be safely created with mkdir recursive)
 */
export async function resolveNew(snippetsDir: string, input: unknown): Promise<string> {
  const resolved = validateFile(snippetsDir, input);

  const exists = (target: string) =>
    fs.lstat(target).then(
      () => true,
      () => false
    );

  if (await exists(resolved)) {
    throw new HttpError(409, "snippet already exists");
  }

  // ends on snippetsDir at the latest - it exists
  let dir = path.dirname(resolved);

  while (!(await exists(dir))) {
    dir = path.dirname(dir);
  }

  let real: string;
  try {
    real = await fs.realpath(dir);
  } catch {
    // broken symlink
    throw new HttpError(400, "'file' points outside of snippets directory");
  }

  if (real !== snippetsDir && !isInside(snippetsDir, real)) {
    throw new HttpError(400, "'file' points outside of snippets directory");
  }

  if (!(await fs.stat(real)).isDirectory()) {
    throw new HttpError(400, "'file' - one of parent segments exists and is not a directory");
  }

  return resolved;
}

/**
 * Tags from the metadata of a snippet: line "tags: a, b" ("tag" is accepted too) -> lowercase, distinct, without
 * empty ones, in the order of the file. Yaml forms work too: "tags: [a, "b"]" and a list of "- a" lines
 * (the list is joined to "a, b" by decodeSnippet()). The same rules as in the matcher binary (../../matcher/MATCHER.md "Tags").
 */
export function tagsOf(meta: Record<string, string>): string[] {
  const value = (meta.tags ?? meta.tag ?? "").replace(/^\[/, "").replace(/\]$/, "");

  return normaliseTags(value.split(","));
}

// trimmed, without quotes around, lowercase, distinct, without empty ones
function normaliseTags(list: string[]): string[] {
  const clean = (tag: string) =>
    tag
      .trim()
      .replace(/^["']+|["']+$/g, "")
      .trim()
      .toLowerCase();

  return [...new Set(list.map(clean).filter((tag) => tag !== ""))];
}

/**
 * Removes directory `dir` and its parents as long as they are empty, never the snippets directory itself.
 * Reverse of what create does (mkdir recursive) - used after a snippet was deleted or moved somewhere else.
 */
export async function removeEmptyDirs(snippetsDir: string, dir: string) {
  while (isInside(snippetsDir, dir)) {
    // rmdir fails on not empty directory - that stops the cleanup
    try {
      await fs.rmdir(dir);
    } catch {
      break;
    }

    dir = path.dirname(dir);
  }
}

/**
 * Validates json payload of create / update: { meta: { description, tags }, body }.
 * From meta only description (mandatory) and tags (optional array of strings) are taken,
 * "created" is managed by the server.
 * tags: undefined when not sent (update keeps tags of the file), [] = no tags.
 */
export function validatePayload(payload: any): { description: string; tags: string[] | undefined; body: string } {
  const description = payload?.meta?.description;

  if (typeof description !== "string" || description.trim() === "") {
    throw new HttpError(400, "'meta.description' is required");
  }

  if (/[\r\n]/.test(description)) {
    throw new HttpError(400, "'meta.description' can't contain new line");
  }

  const rawTags = payload?.meta?.tags;

  let tags: string[] | undefined;

  if (rawTags !== undefined && rawTags !== null) {
    if (!Array.isArray(rawTags) || rawTags.some((tag) => typeof tag !== "string")) {
      throw new HttpError(400, "'meta.tags' has to be an array of strings");
    }

    // "," separates tags in the file, new line would break the metadata section
    if (rawTags.some((tag) => /[,\r\n]/.test(tag))) {
      throw new HttpError(400, "'meta.tags' - tag can't contain ',' or new line");
    }

    tags = normaliseTags(rawTags);
  }

  const body = payload?.body;

  if (typeof body !== "string" || body.trim() === "") {
    throw new HttpError(400, "'body' is required");
  }

  return { description: description.trim(), tags, body };
}

/**
 * Reads snippet from the disk and returns it in the form all snippet endpoints respond with.
 * file - absolute, real path of the snippet (from resolveExisting()).
 */
export async function loadSnippet(snippetsDir: string, file: string) {
  const parsed = decodeSnippet(await fs.readFile(file, "utf8"));

  if (parsed === null) {
    throw new HttpError(422, "snippet has no metadata section (some text and then a line of 3 or more dashes)");
  }

  return {
    meta: {
      // "descripton" - typo present in some snippets, accepted as fallback (the same as in matcher.ts)
      description: parsed.meta.description ?? parsed.meta.descripton ?? null,
      created: parsed.meta.created ?? null,
      tags: tagsOf(parsed.meta),
      // relative to AGENTS_MD_MATCHER_DIR/snippets, symlinks resolved - the same format as "snippet" in /matcher response
      relative_path: path.relative(snippetsDir, file).split(path.sep).join("/"),
    },
    body: parsed.body,
  };
}
