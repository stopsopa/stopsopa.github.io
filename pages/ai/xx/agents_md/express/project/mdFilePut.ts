/**
 * PUT /agents_md/project/md_file  { name, md_file, content }
 * - saves content of one md file of a project (only files listed in "md_files" of the project).
 *   The file is overwritten, or created when it doesn't exist yet (its directory has to exist).
 *
 * Documented in ../ENDPOINTS.md
 */
import fs from "node:fs/promises";

import type { Request, Response } from "express";

import { getProjectsDir, resolveMdFile } from "../lib/projectFile.ts";
import { HttpError, sendError } from "../lib/snippetFile.ts";

export default async function mdFilePut(req: Request, res: Response) {
  try {
    const content = req.body?.content;

    if (typeof content !== "string") {
      throw new HttpError(400, "'content' is required and has to be a string");
    }

    const file = await resolveMdFile(getProjectsDir(), req.body?.name, req.body?.md_file);

    await fs.writeFile(file.md_file_abs, content);

    res.json({ ...file, content });
  } catch (e) {
    sendError(res, e);
  }
}
