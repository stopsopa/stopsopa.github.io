/**
 * "In sync" of snippets for every endpoint which returns a list of snippets (/snippet/search, /matcher):
 * is a snippet exactly the same (similarity 100) in every md file of every project which lists it in "snippets"
 * (cmd "snippets" of the matcher process, ../../matcher/MATCHER.md "Snippets in sync").
 *
 * Switched on with ?sync=1 in the url of the request, without it the answer is returned as it is:
 *
 *   res.json(await withSnippetsSync(req, await matcherRequest({ cmd: "search", query: {} })));
 *
 * Added to every element of answer.list (found by its "snippet" - path of the snippet):
 *
 *   in_sync  - true: the same everywhere (or listed nowhere), false: differs somewhere, null: matcher didn't say
 *   md_files - [{ project, md_file, md_file_abs, exists, similarity, in_sync, error }] | null
 *              one per md file which lists the snippet
 *
 * and at the top level: "sync_error" (message | null) - cmd "snippets" failing doesn't fail the request.
 *
 * Documented in ../ENDPOINTS.md "?sync=1"
 */
import type { Request } from "express";

import { matcherRequest } from "./matcherClient.ts";

export async function withSnippetsSync<T extends { list: { snippet: string }[] }>(req: Request, answer: T) {
  if (req.query.sync === undefined) {
    return answer;
  }

  let sync_error: string | null = null;

  // path of the snippet -> its element of "snippets" of matcher
  const byPath = new Map<string, any>();

  try {
    const { snippets } = await matcherRequest({ cmd: "snippets" });

    for (const row of snippets) {
      byPath.set(row.snippet, row);
    }
  } catch (e) {
    sync_error = (e as Error).message;
  }

  return {
    ...answer,
    list: answer.list.map((row) => {
      const found = byPath.get(row.snippet);

      return { ...row, in_sync: found?.in_sync ?? null, md_files: found?.md_files ?? null };
    }),
    sync_error,
  };
}
