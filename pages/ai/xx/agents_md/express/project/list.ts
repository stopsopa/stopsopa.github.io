/**
 * GET /agents_md/project/list - all projects from AGENTS_MD_PROJECTS_DIR, sorted by name.
 *
 *   { "list": [{ name, ssh, https, project_dir, project_dir_abs, md_files }], "errors": [] }
 *
 * Files which are not projects (name is not a normalised git url + ".json") are skipped,
 * invalid json files are listed in "errors".
 *
 * Documented in ../ENDPOINTS.md
 */
import fs from "node:fs/promises";

import type { Request, Response } from "express";

import { isProjectName } from "../../lib/projectName.ts";

import { getProjectsDir, loadProject } from "../lib/projectFile.ts";
import { sendError } from "../lib/snippetFile.ts";

export default async function list(req: Request, res: Response) {
  try {
    const projectsDir = getProjectsDir();

    const names = (await fs.readdir(projectsDir))
      .filter((file) => file.endsWith(".json"))
      .map((file) => file.slice(0, -".json".length))
      .filter(isProjectName)
      .sort();

    const list: Awaited<ReturnType<typeof loadProject>>[] = [];

    const errors: string[] = [];

    for (const name of names) {
      try {
        list.push(await loadProject(projectsDir, name));
      } catch (e) {
        errors.push((e as Error).message);
      }
    }

    res.json({ list, errors });
  } catch (e) {
    sendError(res, e);
  }
}
