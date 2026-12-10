/**
 * DELETE /agents_md/snippet - removes one snippet from AGENTS_MD_SNIPPETS_DIR
 *
 *   DELETE /agents_md/snippet?file=directory/another/file.md
 *   DELETE /agents_md/snippet  {"file": "directory/another/file.md"}
 *
 * Done by the matcher process, see ../lib/matcherClient.ts - it is the one who writes files, so its state in
 * memory (and "tags" of this very response) is up to date at once:
 *
 *   {"cmd": "delete", "file": ...}
 *
 * Steps in matcher (../../matcher/MATCHER.md "delete"):
 *   1. validate "file" (has to exist -> 404)
 *   2. remove the file
 *   3. remove parent directories left empty (never AGENTS_MD_SNIPPETS_DIR itself) - reverse of what create does
 *   4. respond {"deleted": "directory/another/file.md", "tags": [...], "errors": [...]}
 *
 * Documented in ../ENDPOINTS.md
 */
import type { Request, Response } from "express";

import { matcherRequest } from "../lib/matcherClient.ts";
import { sendError } from "../lib/snippetFile.ts";

export default async function del(req: Request, res: Response) {
  try {
    res.json(await matcherRequest({ cmd: "delete", file: req.body?.file ?? req.query.file }));
  } catch (e) {
    sendError(res, e);
  }
}
