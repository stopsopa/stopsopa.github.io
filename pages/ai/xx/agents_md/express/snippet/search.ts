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
 * POST /agents_md/snippet/search?sync=1 - also: is every snippet exactly the same in every md file of every
 * project which lists it (cmd "snippets" of the matcher process, ../../matcher/MATCHER.md "Snippets in sync").
 * Added to every element of "list":
 *
 *   in_sync - true: the same everywhere (or listed nowhere), false: differs somewhere, null: matcher didn't say
 *   sync    - [{ project, md_file, md_file_abs, exists, similarity, in_sync, error }] | null
 *
 * and at the top level: "sync_error" (message | null) - the list is returned also when cmd "snippets" fails.
 *
 * Documented in ../ENDPOINTS.md
 */
import type { Request, Response } from "express";

import { matcherRequest } from "../lib/matcherClient.ts";
import { sendError } from "../lib/snippetFile.ts";

export default async function search(req: Request, res: Response) {
  try {
    const answer = await matcherRequest({ cmd: "search", query: req.body ?? {} });

    if (req.query.sync === undefined) {
      res.json(answer);

      return;
    }

    // sync of snippets from matcher, merged by path. Failure of it doesn't fail the search
    let sync_error: string | null = null;
    const byPath = new Map<string, any>();

    try {
      const { snippets } = await matcherRequest({ cmd: "snippets" });

      for (const row of snippets) {
        byPath.set(row.snippet, row);
      }
    } catch (e) {
      sync_error = (e as Error).message;
    }

    res.json({
      ...answer,
      list: answer.list.map((row: any) => {
        const found = byPath.get(row.snippet);

        return { ...row, in_sync: found?.in_sync ?? null, sync: found?.md_files ?? null };
      }),
      sync_error,
    });
  } catch (e) {
    sendError(res, e);
  }
}
