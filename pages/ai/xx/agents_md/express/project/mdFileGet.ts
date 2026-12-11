/**
 * GET /agents_md/project/md_file?name=github.com:stopsopa__select-component.git&md_file=AGENTS.md
 * - content of one md file of a project (only files listed in "md_files" of the project) + "md5" of it.
 *   That md5 has to be sent back with PUT (./mdFilePut.ts) - see ../ENDPOINTS.md "Save sequence".
 *
 * Documented in ../ENDPOINTS.md
 */
import fs from "node:fs/promises";

import type { Request, Response } from "express";

import { getProjectsDir, md5, resolveMdFile } from "../lib/projectFile.ts";
import { HttpError, sendError } from "../lib/snippetFile.ts";

export default async function mdFileGet(req: Request, res: Response) {
  try {
    const file = await resolveMdFile(getProjectsDir(), req.query.name, req.query.md_file);

    let buffer: Buffer;
    try {
      buffer = await fs.readFile(file.md_file_abs);
    } catch {
      throw new HttpError(404, `md file >${file.md_file_abs}< doesn't exist / is not a file`);
    }

    // md5 of the bytes on the disk, the same way PUT counts it before saving
    res.json({ ...file, md5: md5(buffer), content: buffer.toString("utf8") });
  } catch (e) {
    sendError(res, e);
  }
}
