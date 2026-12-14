/**
 * POST /agents_md/project/search - ranks projects (json files of AGENTS_MD_MATCHER_DIR/projects) against a fuzzy query
 *
 *   POST /agents_md/project/search
 *   {
 *     "name": "play app",
 *     "project_dir": "special web",
 *     "md_files": "claude",
 *     "snippets": "grug",
 *     "snippets_list": ["css/nesting.md"],
 *     "priority": ["snippets", "name"]
 *   }
 *
 * Every key is optional. Why not searched here: the matcher process already keeps all json files of projects parsed
 * in memory and in sync with the disk (../../matcher/MATCHER.md "Projects"), so it searches without reading any
 * file - no second copy of the list of projects to keep up to date in express. Asked through the socket
 * (see ../lib/matcherClient.ts):
 *
 *   {"cmd": "projects_search", "query": <body of the request>}
 *
 * Here the body is only forwarded and the answer passed through:
 * { list: [{ name, score, scores, project_dir, md_files, error }], tags, errors, left_sec }
 * Always all projects, the best first (../../matcher/MATCHER.md "Search of projects").
 * Wrong query (unknown key, wrong type ...) is refused by matcher itself -> 400 with its message.
 *
 * Documented in ../ENDPOINTS.md
 */
import type { Request, Response } from "express";

import { matcherRequest } from "../lib/matcherClient.ts";
import { sendError } from "../lib/snippetFile.ts";

export default async function search(req: Request, res: Response) {
  try {
    res.json(await matcherRequest({ cmd: "projects_search", query: req.body ?? {} }));
  } catch (e) {
    sendError(res, e);
  }
}
