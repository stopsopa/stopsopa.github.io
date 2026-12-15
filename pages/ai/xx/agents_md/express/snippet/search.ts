/**
 * POST /agents_md/snippet/search - ranks snippets from AGENTS_MD_STORAGE/snippets against a query
 *
 *   POST /agents_md/snippet/search
 *   {
 *     "description": "type stripping",
 *     "body": "tsconfig strict",
 *     "path": "style/web coding",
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
 * POST /agents_md/snippet/search?sync=1 - also: is every snippet exactly the same in every md file of every
 * project which lists it: "in_sync" + "md_files" in every element of "list", top level "sync_error"
 * (withSnippetsSync() of ../lib/snippetsSync.ts, described there).
 *
 * Documented in ../ENDPOINTS.md
 */
import type { Request, Response } from "express";

import { matcherRequest } from "../lib/matcherClient.ts";
import { sendError } from "../lib/snippetFile.ts";
import { withSnippetsSync } from "../lib/snippetsSync.ts";

export default async function search(req: Request, res: Response) {
  try {
    res.json(await withSnippetsSync(req, await matcherRequest({ cmd: "search", query: req.body ?? {} })));
  } catch (e) {
    sendError(res, e);
  }
}
