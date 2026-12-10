/**
 * POST /agents_md/snippet/search - ranks snippets from AGENTS_MD_SNIPPETS_DIR against a query
 *
 *   POST /agents_md/snippet/search
 *   {
 *     "description": "type stripping",
 *     "body": "tsconfig strict",
 *     "tags": ["node", "typescript"],
 *     "dir": ["node_js", "typescript"],
 *     "priority": ["tags", "description"]
 *   }
 *
 * Every key is optional. Searching itself is done by the matcher process (../../matcher/MATCHER.md "Search"),
 * asked through the socket (see ../lib/matcherClient.ts):
 *
 *   {"cmd": "search", "query": <body of the request>}
 *
 * Here the body is only forwarded and the answer passed through:
 * { list: [...], tags: [...all tags of all snippets...], errors: [...invalid snippets...] }
 * Wrong query (unknown key, wrong type ...) is refused by matcher itself -> 400 with its message.
 *
 * Documented in ../ENDPOINTS.md
 */
import type { Request, Response } from "express";

import { matcherRequest } from "../lib/matcherClient.ts";
import { sendError } from "../lib/snippetFile.ts";

export default async function search(req: Request, res: Response) {
  try {
    res.json(await matcherRequest({ cmd: "search", query: req.body ?? {} }));
  } catch (e) {
    sendError(res, e);
  }
}
