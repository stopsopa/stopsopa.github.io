/**
 * POST /agents_md/snippet/remove_from_projects - one snippet detached from many md files of projects at once: its
 * body cut out of every md file, its path taken off "snippets" of that md file in the json file of the project.
 * The snippet itself stays in the library. The reverse of add_to_projects (addToProjects.ts).
 * Button "detach from projects" of the tab "Snippets" (../../ui/SnippetAddToProjects.tsx, mode "detach").
 *
 *   POST /agents_md/snippet/remove_from_projects
 *   {
 *     "snippet": "css/nesting.md",
 *     "targets": [{ "project": "github.com:stopsopa__play-app.git", "md_file": "AGENTS.md" }]
 *   }
 *   -> { snippet, threshold, md_files: [{ project, md_file, project_dir_abs, md_file_abs,
 *        result: "removed" | "not_found" | "missing" | "error", start, end, unlisted, error }], tags, errors, left_sec }
 *
 * Which md files list the snippet (what can be sent in "targets"): POST /agents_md/project/search, "md_files" of
 * every project of its answer - no endpoint of its own for that.
 *
 * Only a bridge, for the same reason as addToProjects.ts: the body is forwarded as {"cmd": "remove_snippet", ...}
 * (../lib/matcherClient.ts), the answer passed through.
 * Rules of every md file: ../../matcher/src/remove_snippet.rs, ../../matcher/MATCHER.md "remove_snippet".
 * Wrong request (no snippet, no targets ...) is refused by matcher itself -> 400 with its message.
 *
 * Documented in ../ENDPOINTS.md
 */
import type { Request, Response } from "express";

import { matcherRequest } from "../lib/matcherClient.ts";
import { sendError } from "../lib/snippetFile.ts";

export default async function removeFromProjects(req: Request, res: Response) {
  try {
    const { snippet, targets } = req.body ?? {};

    const answer = await matcherRequest({ cmd: "remove_snippet", snippet, targets });

    res.json(answer);
  } catch (e) {
    sendError(res, e);
  }
}
