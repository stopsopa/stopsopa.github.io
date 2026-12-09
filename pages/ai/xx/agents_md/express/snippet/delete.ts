/**
 * DELETE /agents_md/snippet - removes one snippet from AGENTS_MD_SNIPPETS_DIR
 *
 *   DELETE /agents_md/snippet?file=directory/another/file.md
 *   DELETE /agents_md/snippet  {"file": "directory/another/file.md"}
 *
 * Steps:
 *   1. validate "file" (has to exist -> 404)
 *   2. remove the file
 *   3. remove parent directories left empty (never AGENTS_MD_SNIPPETS_DIR itself) - reverse of what create does
 *   4. respond 200 {"deleted": "directory/another/file.md"}
 *
 * Documented in ../ENDPOINTS.md
 */
import fs from "node:fs/promises";
import path from "node:path";

import type { Request, Response } from "express";

import { getSnippetsDir } from "../lib/snippetsDir.ts";
import { isInside, resolveExisting, sendError } from "../lib/snippetFile.ts";

export default async function del(req: Request, res: Response) {
  try {
    // realpath, throws (-> 500) when AGENTS_MD_SNIPPETS_DIR is not configured properly
    const snippetsDir = getSnippetsDir();

    const file = await resolveExisting(snippetsDir, req.body?.file ?? req.query.file);

    await fs.unlink(file);

    // rmdir fails on not empty directory - that stops the cleanup
    let dir = path.dirname(file);

    while (isInside(snippetsDir, dir)) {
      try {
        await fs.rmdir(dir);
      } catch {
        break;
      }

      dir = path.dirname(dir);
    }

    res.json({ deleted: path.relative(snippetsDir, file).split(path.sep).join("/") });
  } catch (e) {
    sendError(res, e);
  }
}
