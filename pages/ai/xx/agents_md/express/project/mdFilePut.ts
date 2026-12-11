/**
 * PUT /agents_md/project/md_file  { name, md_file, content, md5 }
 * - saves content of one md file of a project (only files listed in "md_files" of the project).
 *
 * Never overwrites a file somebody else changed in the meantime (../ENDPOINTS.md "Save sequence"):
 *   1. "md5" of the request = md5 of the file the client has seen (from GET, last PUT or from 409 of this endpoint),
 *      null = "the file doesn't exist"
 *   2. md5 of the file on the disk right now is counted (null when it doesn't exist)
 *   3. different: nothing is written, 409 + "md5" of the file on the disk. The client asks the user and only
 *      after approval sends the request again with that md5.
 *   4. the same: file is written (created when missing, its directory has to exist), 200 + "md5" of the new content
 *
 * Documented in ../ENDPOINTS.md
 */
import fs from "node:fs/promises";

import type { Request, Response } from "express";

import { getProjectsDir, md5, md5OfFile, resolveMdFile } from "../lib/projectFile.ts";
import { HttpError, sendError } from "../lib/snippetFile.ts";

export default async function mdFilePut(req: Request, res: Response) {
  try {
    const content = req.body?.content;

    if (typeof content !== "string") {
      throw new HttpError(400, "'content' is required and has to be a string");
    }

    const seen = req.body?.md5;

    if (typeof seen !== "string" && seen !== null) {
      throw new HttpError(400, "'md5' is required: md5 received with the content of the file (null: file doesn't exist)");
    }

    const file = await resolveMdFile(getProjectsDir(), req.body?.name, req.body?.md_file);

    const onDisk = await md5OfFile(file.md_file_abs);

    if (onDisk === seen) {
      await fs.writeFile(file.md_file_abs, content);

      res.json({ ...file, md5: md5(Buffer.from(content, "utf8")), content });
    } else {
      throw new HttpError(409, `md file >${file.md_file_abs}< has changed on the disk since it was loaded, not saved`, {
        ...file,
        changed: true,
        md5: onDisk,
      });
    }
  } catch (e) {
    sendError(res, e);
  }
}
