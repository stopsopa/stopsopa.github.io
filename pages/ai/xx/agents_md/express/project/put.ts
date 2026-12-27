/**
 * PUT /agents_md/project - replaces content of an existing project (the name / git url can't be changed).
 *
 *   { "name": "github.com:stopsopa__select-component.git", "project_dir": "select-component",
 *     "md_files": [{ "md_file": "AGENTS.md", "snippets": [] }] }
 *
 * Documented in ../ENDPOINTS.md
 */
import type { Request, Response } from "express";

import {
  exists,
  getProjectsDir,
  isDeleted,
  loadProject,
  projectFile,
  validateProject,
  writeProject,
} from "../lib/projectFile.ts";
import { HttpError, sendError } from "../lib/snippetFile.ts";

export default async function put(req: Request, res: Response) {
  try {
    const projectsDir = getProjectsDir();

    const name = req.body?.name;

    const file = projectFile(projectsDir, name);

    const data = validateProject(req.body);

    // deleted: an update would bring it back by accident, only POST with "restore" does that
    if (!(await exists(file)) || (await isDeleted(file))) {
      throw new HttpError(404, "project not found");
    }

    await writeProject(file, data);

    res.json(await loadProject(projectsDir, name));
  } catch (e) {
    sendError(res, e);
  }
}
