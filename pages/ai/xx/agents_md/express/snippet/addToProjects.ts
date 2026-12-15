/**
 * POST /agents_md/snippet/add_to_projects - one snippet added to many md files of projects at once: its body appended
 * at the end of every md file, its path put on "snippets" of that md file in the json file of the project.
 * Button "add to projects" of the tab "Snippets" (../../ui/SnippetAddToProjects.tsx).
 *
 *   POST /agents_md/snippet/add_to_projects
 *   {
 *     "snippet": "css/nesting.md",
 *     "targets": [{ "project": "github.com:stopsopa__play-app.git", "md_file": "AGENTS.md" }]
 *   }
 *   -> { snippet, threshold, md_files: [{ project, md_file, project_dir_abs, md_file_abs,
 *        result: "added" | "already" | "missing" | "error", start, end, listed, error }], tags, errors, left_sec }
 *
 * Why not done here: matcher keeps the library parsed in memory and finds the body in every md file with its
 * algorithm (already there = nothing appended), fast also for many md files. Only a bridge: the body is forwarded
 * as {"cmd": "add_snippet", ...} (../lib/matcherClient.ts), the answer passed through.
 * Rules of every md file: ../../matcher/src/add_snippet.rs, ../../matcher/MATCHER.md "add_snippet".
 * Wrong request (no snippet, no targets ...) is refused by matcher itself -> 400 with its message.
 *
 * Documented in ../ENDPOINTS.md
 */
import type { Request, Response } from "express";

import { matcherRequest } from "../lib/matcherClient.ts";
import { sendError } from "../lib/snippetFile.ts";

export default async function addToProjects(req: Request, res: Response) {
  try {
    const { snippet, targets } = req.body ?? {};

    res.json(await matcherRequest({ cmd: "add_snippet", snippet, targets }));
  } catch (e) {
    sendError(res, e);
  }
}
