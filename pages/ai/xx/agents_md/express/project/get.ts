/**
 * GET /agents_md/project?name=github.com:stopsopa__select-component.git - one project.
 *
 * Deleted project: 404 with "deleted": true. With &deleted=true it is returned ("deleted": true in the answer) -
 * the form "New project" takes its data from here to restore it (../../ui/ProjectEditor.tsx).
 *
 * Documented in ../ENDPOINTS.md
 */
import type { Request, Response } from "express";

import { getProjectsDir, loadProject } from "../lib/projectFile.ts";
import { sendError } from "../lib/snippetFile.ts";

export default async function get(req: Request, res: Response) {
  try {
    res.json(await loadProject(getProjectsDir(), req.query.name, req.query.deleted === "true"));
  } catch (e) {
    sendError(res, e);
  }
}
