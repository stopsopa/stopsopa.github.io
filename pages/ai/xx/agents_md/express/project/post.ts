/**
 * POST /agents_md/project - creates a project.
 *
 *   { "url": "git@github.com:stopsopa/select-component.git", "project_dir": "select-component", "md_files": [] }
 *
 * Steps:
 *   1. "url" (ssh or https form) is normalised to the name of the project (../../lib/projectName.ts)
 *   2. payload is validated (../lib/projectFile.ts validateProject())
 *   3. ${AGENTS_MD_MATCHER_DIR}/projects/${name}.json is written, 409 when it already exists
 *
 * Documented in ../ENDPOINTS.md
 */
import type { Request, Response } from "express";

import { normaliseGitUrl } from "../../lib/projectName.ts";

import { exists, getProjectsDir, loadProject, projectFile, validateProject, writeProject } from "../lib/projectFile.ts";
import { HttpError, sendError } from "../lib/snippetFile.ts";

export default async function post(req: Request, res: Response) {
  try {
    const projectsDir = getProjectsDir();

    let name: string;
    try {
      name = normaliseGitUrl(req.body?.url);
    } catch (e) {
      throw new HttpError(400, `'url': ${(e as Error).message}`);
    }

    const file = projectFile(projectsDir, name);

    const data = validateProject(req.body);

    if (await exists(file)) {
      throw new HttpError(409, `project >${name}< already exists`);
    }

    await writeProject(file, data);

    res.status(201).json(await loadProject(projectsDir, name));
  } catch (e) {
    sendError(res, e);
  }
}
