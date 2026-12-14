/**
 * GET /agents_md/project/sync?name=github.com:stopsopa__select-component.git - is every md file of one project in
 * sync with its "snippets" list (cmd "project" of matcher, ../../matcher/MATCHER.md "Projects").
 * Matcher reads the json of the project again first, so the answer is current also right after a save.
 *
 *   { "threshold": 77, "project": { name, in_sync, error, md_files: [{ md_file, md_file_abs, exists, in_sync,
 *     missing, extra, conflicts, error }] }, "tags": [...], "errors": [...], "left_sec": 60 }
 *
 * 400 no / wrong name, 404 no such project, 500 matcher not configured (AGENTS_MD_MATCHER_DIR/projects ...).
 *
 * Documented in ../ENDPOINTS.md
 */
import type { Request, Response } from "express";

import { isProjectName } from "../../lib/projectName.ts";

import { matcherRequest } from "../lib/matcherClient.ts";
import { HttpError, sendError } from "../lib/snippetFile.ts";

export default async function sync(req: Request, res: Response) {
  try {
    const name = req.query.name;

    if (!isProjectName(name)) {
      throw new HttpError(400, "'name' is not a name of a project, expected form: github.com:owner__repo.git");
    }

    res.json(await matcherRequest({ cmd: "project", name }));
  } catch (e) {
    sendError(res, e);
  }
}
