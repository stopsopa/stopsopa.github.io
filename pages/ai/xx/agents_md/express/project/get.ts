/**
 * GET /agents_md/project?name=github.com:stopsopa__select-component.git - one project.
 *
 * Documented in ../ENDPOINTS.md
 */
import type { Request, Response } from "express";

import { getProjectsDir, loadProject } from "../lib/projectFile.ts";
import { sendError } from "../lib/snippetFile.ts";

export default async function get(req: Request, res: Response) {
  try {
    res.json(await loadProject(getProjectsDir(), req.query.name));
  } catch (e) {
    sendError(res, e);
  }
}
