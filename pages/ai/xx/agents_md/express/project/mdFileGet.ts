/**
 * GET /agents_md/project/md_file?name=github.com:stopsopa__select-component.git&md_file=AGENTS.md
 * - content of one md file of a project (only files listed in "md_files" of the project).
 *
 * Documented in ../ENDPOINTS.md
 */
import fs from "node:fs/promises";

import type { Request, Response } from "express";

import { getProjectsDir, resolveMdFile } from "../lib/projectFile.ts";
import { HttpError, sendError } from "../lib/snippetFile.ts";

export default async function mdFileGet(req: Request, res: Response) {
  try {
    const file = await resolveMdFile(getProjectsDir(), req.query.name, req.query.md_file);

    let content: string;
    try {
      content = await fs.readFile(file.md_file_abs, "utf8");
    } catch {
      throw new HttpError(404, `md file >${file.md_file_abs}< doesn't exist / is not a file`);
    }

    res.json({ ...file, content });
  } catch (e) {
    sendError(res, e);
  }
}
