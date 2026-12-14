/**
 * GET /agents_md/snippet/dirs - directories of AGENTS_MD_MATCHER_DIR/snippets matching a typed phrase, the best first
 *
 *   GET /agents_md/snippet/dirs?q=no
 *     -> { "list": ["fild/no/directory/", "node_js/", "node_js/test/", "abc/banano/"], "tags": [...], "errors": [] }
 *   GET /agents_md/snippet/dirs          (no q, empty q)
 *     -> all directories, sorted by path
 *
 * Suggestions for the field "Dir" of the tab "Snippets" in the UI (../../ui/DirSelect.tsx).
 *
 * Answered by the matcher process (../../matcher/MATCHER.md "Dirs": which directories, in what order),
 * see ../lib/matcherClient.ts:
 *
 *   {"cmd": "dirs", "query": "no"}
 *
 * Documented in ../ENDPOINTS.md
 */
import type { Request, Response } from "express";

import { matcherRequest } from "../lib/matcherClient.ts";
import { sendError } from "../lib/snippetFile.ts";

export default async function dirs(req: Request, res: Response) {
  try {
    // ?q=a&q=b gives an array: not a phrase
    const query = typeof req.query.q === "string" ? req.query.q : "";

    res.json(await matcherRequest({ cmd: "dirs", query }));
  } catch (e) {
    sendError(res, e);
  }
}
