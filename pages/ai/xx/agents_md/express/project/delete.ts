/**
 * DELETE /agents_md/project?name=github.com:stopsopa__select-component.git (or { "name": ... } in json body)
 * - removes the json file of the project. Nothing else is touched (not the repository, not its md files).
 *
 *   { "deleted": "github.com:stopsopa__select-component.git" }
 *
 * Documented in ../ENDPOINTS.md
 */
import fs from "node:fs/promises";

import type { Request, Response } from "express";

import { exists, getProjectsDir, projectFile } from "../lib/projectFile.ts";
import { HttpError, sendError } from "../lib/snippetFile.ts";

export default async function del(req: Request, res: Response) {
  try {
    const name = req.query.name ?? req.body?.name;

    const file = projectFile(getProjectsDir(), name);

    if (!(await exists(file))) {
      throw new HttpError(404, "project not found");
    }

    await fs.unlink(file);

    res.json({ deleted: name });
  } catch (e) {
    sendError(res, e);
  }
}
