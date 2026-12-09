/**
 * GET /agents_md/snippet/tags - all tags used in snippets from AGENTS_MD_SNIPPETS_DIR: distinct, sorted, lowercase
 *
 *   GET /agents_md/snippet/tags   ->   { "tags": ["config", "css", "node"] }
 *
 * The same list comes as "tags" with every response of /agents_md/matcher and /agents_md/snippet/search,
 * this endpoint is for the moments when neither of them is called (e.g. after create / update / delete of a snippet).
 *
 * Done by the matcher binary (../../matcher/MATCHER.md "Tags"), see ../lib/matcherCli.ts:
 *
 *   find "${AGENTS_MD_SNIPPETS_DIR}" -type f -name '*.md' | matcher --tags
 *
 * Documented in ../ENDPOINTS.md
 */
import type { Request, Response } from "express";

import { runMatcher } from "../lib/matcherCli.ts";
import { getSnippetsDir } from "../lib/snippetsDir.ts";
import { sendError } from "../lib/snippetFile.ts";

export default async function tags(req: Request, res: Response) {
  try {
    // realpath, throws (-> 500) when AGENTS_MD_SNIPPETS_DIR is not configured properly
    const snippetsDir = getSnippetsDir();

    res.json(await runMatcher(snippetsDir, ["--tags"]));
  } catch (e) {
    sendError(res, e);
  }
}
