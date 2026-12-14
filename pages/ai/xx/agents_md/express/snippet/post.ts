/**
 * POST /agents_md/snippet - creates new snippet in AGENTS_MD_MATCHER_DIR/snippets
 *
 *   POST /agents_md/snippet
 *   {"file": "directory/another/file.md", "meta": {"description": "...", "tags": ["css"]}, "body": "..."}
 *
 * Done by the matcher process, see ../lib/matcherClient.ts - it is the one who writes files, so its state in
 * memory (and "tags" of this very response) is up to date at once:
 *
 *   {"cmd": "create", "file": ..., "meta": ..., "body": ...}
 *
 * Steps in matcher (../../matcher/MATCHER.md "create"):
 *   1. validate "file" (can't exist yet -> 409) and payload (meta.description and body are mandatory,
 *      meta.tags optional)
 *   2. create missing directories of "file"
 *   3. write the file, "created" in metadata is generated there (anything sent in meta.created is ignored)
 *   4. respond with the snippet (the same form as GET) -> 201 here
 *
 * Documented in ../ENDPOINTS.md
 */
import type { Request, Response } from "express";

import { matcherRequest } from "../lib/matcherClient.ts";
import { sendError } from "../lib/snippetFile.ts";

export default async function post(req: Request, res: Response) {
  try {
    // only these three keys are forwarded ("created" of matcher's request is not for the api)
    const { file, meta, body } = req.body ?? {};

    res.status(201).json(await matcherRequest({ cmd: "create", file, meta, body }));
  } catch (e) {
    sendError(res, e);
  }
}
