/**
 * GET /agents_md/snippet/tags - all tags used in snippets from AGENTS_MD_MATCHER_DIR/snippets: distinct, sorted, lowercase
 *
 *   GET /agents_md/snippet/tags   ->   { "tags": ["config", "css", "node"], "errors": [] }
 *
 * The same "tags" (and "errors": invalid snippets of the library) come with every response of the other
 * agents_md endpoints which talk to matcher (matcher, search, snippet create / read / update / delete),
 * this endpoint is for the moments when none of them is called.
 *
 * Answered by the matcher process (../../matcher/MATCHER.md "Tags"), see ../lib/matcherClient.ts:
 *
 *   {"cmd": "tags"}
 *
 * Documented in ../ENDPOINTS.md
 */
import type { Request, Response } from "express";

import { matcherRequest } from "../lib/matcherClient.ts";
import { sendError } from "../lib/snippetFile.ts";

export default async function tags(req: Request, res: Response) {
  try {
    res.json(await matcherRequest({ cmd: "tags" }));
  } catch (e) {
    sendError(res, e);
  }
}
