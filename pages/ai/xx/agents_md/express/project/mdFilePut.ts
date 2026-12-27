/**
 * PUT /agents_md/project/md_file  { name, md_file, content, md5 }
 * - saves content of one md file of a project (only files listed in "md_files" of the project).
 *
 * Never overwrites a file somebody else changed in the meantime (../ENDPOINTS.md "Save sequence"):
 *   1. "md5" of the request = md5 of the file the client has seen (from GET, last PUT or from 409 of this endpoint),
 *      null = "the file doesn't exist"
 *   2. md5 of the file on the disk right now is counted (null when it doesn't exist)
 *   3. different: nothing is written, 409 + "md5" and "content" of the file on the disk. The client shows the
 *      user a diff (file on the disk vs the editor) to resolve.
 *   4. the same: file is written (created when missing, together with its directory), 200 + "md5" of the new content
 *   5. "md5": "resolved" - RESERVED for one case: the content is the result of resolving the diff of point 3 in the
 *      browser. md5 of the file on the disk is not checked, the file is written.
 *      Never send it from anywhere else - it switches the protection off.
 *
 * Optional "snippets" (array of paths of snippets): saved as "snippets" of that md file in the json of the project
 * (lib/projectFile.ts), ONLY when the md file itself was written (points 4 and 5). Not sent: the json is not touched.
 *
 *   { name, md_file: "AGENTS.md", content, md5, snippets: ["css/nesting.md"] }
 *
 * ?delete=true - the project is about to be deleted (the page of the project in delete mode, ../../ui/UI.md "Delete
 * mode"): "content" is the md file without the text of a snippet, and the json of the project is NOT touched - also when
 * "snippets" is sent. The md file and the list don't agree then, on purpose: the list is what the md file can be
 * filled from again when the project is restored. The save sequence above is the same.
 *
 * Documented in ../ENDPOINTS.md
 */
import fs from "node:fs/promises";
import path from "node:path";

import type { Request, Response } from "express";

import { getProjectsDir, md5, resolveMdFile, writeMdFileSnippets } from "../lib/projectFile.ts";
import { HttpError, sendError } from "../lib/snippetFile.ts";

// value of "md5" reserved for saving the result of the diff resolved in the browser: no check of the file on the disk
const RESOLVED = "resolved";

export default async function mdFilePut(req: Request, res: Response) {
  try {
    const content = req.body?.content;

    if (typeof content !== "string") {
      throw new HttpError(400, "'content' is required and has to be a string");
    }

    const seen = req.body?.md5;

    if (typeof seen !== "string" && seen !== null) {
      throw new HttpError(
        400,
        "'md5' is required: md5 received with the content of the file (null: file doesn't exist)"
      );
    }

    // optional: undefined = json of the project is not touched
    const snippets = req.body?.snippets;

    if (
      snippets !== undefined &&
      (!Array.isArray(snippets) || snippets.some((snippet) => typeof snippet !== "string"))
    ) {
      throw new HttpError(400, "'snippets' has to be an array of strings (paths of snippets) when sent");
    }

    const file = await resolveMdFile(getProjectsDir(), req.body?.name, req.body?.md_file);

    // null: file doesn't exist / is not a file
    const onDisk = await fs.readFile(file.md_file_abs).catch(() => null);

    const onDiskMd5 = onDisk === null ? null : md5(onDisk);

    // RESOLVED: content is the result of resolving the diff in the browser, no check (see the top comment)
    if (seen === RESOLVED || onDiskMd5 === seen) {
      // new file in a directory which doesn't exist yet (docs/NEW.md): the directory is created
      await fs.mkdir(path.dirname(file.md_file_abs), { recursive: true });

      await fs.writeFile(file.md_file_abs, content);

      // only together with a saved md file, never in delete mode (see the top comment)
      if (snippets !== undefined && req.query.delete !== "true") {
        const unique = [...new Set<string>(snippets)];

        await writeMdFileSnippets(getProjectsDir(), file.name, file.md_file, unique);

        file.snippets = unique;
      }

      res.json({ ...file, md5: md5(Buffer.from(content, "utf8")), content });
    } else {
      throw new HttpError(409, `md file >${file.md_file_abs}< has changed on the disk since it was loaded, not saved`, {
        ...file,
        changed: true,
        md5: onDiskMd5,
        // what is on the disk now: one side of the diff the user resolves, null when the file was removed
        content: onDisk === null ? null : onDisk.toString("utf8"),
      });
    }
  } catch (e) {
    sendError(res, e);
  }
}
