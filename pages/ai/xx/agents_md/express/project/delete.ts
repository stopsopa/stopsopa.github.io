/**
 * DELETE /agents_md/project?name=github.com:stopsopa__select-component.git (or { "name": ... } in json body)
 * - marks the project as deleted: its json file stays, with "deleted": true and the lists of snippets, and the matcher
 *   process doesn't keep it in memory anymore. The repository and its md files are not touched.
 *   Back again: POST /agents_md/project with "restore": true (./post.ts) or ../../cli/new_project.sh.
 *
 *   { "name": "github.com:stopsopa__select-component.git", "dryrun": false, "deleted": true, "remaining": [] }
 *
 * &dryrun=true - nothing is written, only what stands in the way:
 *
 *   { "name": ..., "dryrun": true, "deleted": false, "remaining": [{ "md_file": "AGENTS.md", "snippets": ["css/a.md"] }] }
 *
 * "remaining": md files which still have text of snippets. Not empty: the real run is refused with 409.
 *
 * Done by matcher (cmd "project_delete", ../../matcher/MATCHER.md): it knows what is in md files and it is the one
 * who has to forget the project.
 *
 * Documented in ../ENDPOINTS.md
 */
import type { Request, Response } from "express";

import { isProjectName } from "../../lib/projectName.ts";

import { matcherRequest } from "../lib/matcherClient.ts";
import { HttpError, sendError } from "../lib/snippetFile.ts";

export default async function del(req: Request, res: Response) {
  try {
    const name = req.query.name ?? req.body?.name;

    if (!isProjectName(name)) {
      throw new HttpError(400, "'name' is not a name of a project, expected form: github.com:owner__repo.git");
    }

    const dryrun = req.query.dryrun === "true" || req.body?.dryrun === true;

    res.json(await matcherRequest({ cmd: "project_delete", name, dryrun }));
  } catch (e) {
    sendError(res, e);
  }
}
