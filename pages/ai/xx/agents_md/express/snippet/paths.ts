/**
 * GET /agents_md/snippet/paths - suggestions for the "file" of a new snippet: what already exists in
 * AGENTS_MD_MATCHER_DIR/snippets under the path typed so far (directories to continue with and files which are taken).
 *
 *   GET /agents_md/snippet/paths?q=           -> content of the snippets directory itself
 *   GET /agents_md/snippet/paths?q=node       -> "node_js/" (name starts with "node")
 *   GET /agents_md/snippet/paths?q=node_js/   -> content of node_js/
 *   GET /agents_md/snippet/paths?q=node_js/ty -> "node_js/typescript/", "node_js/types.md"
 *
 * Steps:
 *   1. "q" is split at the last "/": directory typed so far + beginning of the next name
 *   2. that one directory is listed (not recursive): subdirectories and *.md files whose name starts with
 *      the typed beginning (case ignored). Names not allowed in "file" (see ../lib/snippetFile.ts) are skipped.
 *   3. directories first (with "/" at the end - ready to type the next segment), then files, both sorted by name
 *
 * Done in node only, no matcher binary. Directory which doesn't exist (yet) is not an error: empty list -
 * the user is just typing a new directory.
 *
 * Documented in ../ENDPOINTS.md
 */
import fs from "node:fs/promises";
import path from "node:path";

import type { Request, Response } from "express";

import { getSnippetsDir } from "../lib/snippetsDir.ts";
import { HttpError, isInside, sendError } from "../lib/snippetFile.ts";

// more makes no sense in a list of suggestions: the user types another character
const LIMIT = 50;

// the same characters "file" of a snippet can have
const allowed = /^[A-Za-z0-9_\-./]*$/;

type Suggestion = {
  // relative to AGENTS_MD_MATCHER_DIR/snippets, directory ends with "/"
  path: string;
  type: "dir" | "file";
};

export default async function paths(req: Request, res: Response) {
  try {
    // realpath, throws (-> 500) when AGENTS_MD_MATCHER_DIR/snippets is not configured properly
    const snippetsDir = getSnippetsDir();

    const q = req.query.q ?? "";

    if (typeof q !== "string" || !allowed.test(q)) {
      throw new HttpError(400, "'q' contains not allowed characters");
    }

    if (q.startsWith("/")) {
      throw new HttpError(400, "'q' has to be relative to snippets directory");
    }

    const cut = q.lastIndexOf("/");

    // "node_js/ty" -> directory "node_js", beginning of the name "ty"
    const dir = cut === -1 ? "" : q.slice(0, cut);

    const begin = q.slice(cut + 1).toLowerCase();

    if (dir !== "" && dir.split("/").some((segment) => segment === "" || segment === "." || segment === "..")) {
      throw new HttpError(400, "'q' can't contain empty, '.' or '..' segments");
    }

    const list: Suggestion[] = [];

    let real: string | null = null;
    try {
      real = await fs.realpath(path.resolve(snippetsDir, dir));
    } catch {
      // directory not created yet
    }

    // symlink pointing outside of the snippets directory is not listed
    if (real !== null && (real === snippetsDir || isInside(snippetsDir, real))) {
      let entries: import("node:fs").Dirent[] = [];
      try {
        entries = await fs.readdir(real, { withFileTypes: true });
      } catch {
        // not a directory
      }

      const prefix = dir === "" ? "" : `${dir}/`;

      for (const entry of entries) {
        if (!allowed.test(entry.name) || !entry.name.toLowerCase().startsWith(begin)) {
          continue;
        }

        if (entry.isDirectory()) {
          list.push({ path: `${prefix}${entry.name}/`, type: "dir" });
        } else if (entry.isFile() && entry.name.endsWith(".md")) {
          list.push({ path: `${prefix}${entry.name}`, type: "file" });
        }
      }
    }

    // directories first, then by name
    list.sort((a, b) => (a.type === b.type ? a.path.localeCompare(b.path) : a.type === "dir" ? -1 : 1));

    res.json({ list: list.slice(0, LIMIT) });
  } catch (e) {
    sendError(res, e);
  }
}
