/**
 * POST /agents_md/snippet - creates new snippet in AGENTS_MD_SNIPPETS_DIR
 *
 *   POST /agents_md/snippet
 *   {"file": "directory/another/file.md", "meta": {"description": "...", "tags": ["css"]}, "body": "..."}
 *
 * Steps:
 *   1. validate "file" (can't exist yet -> 409) and payload (meta.description and body are mandatory,
 *      meta.tags optional)
 *   2. create missing directories of "file"
 *   3. write the file, "created" in metadata is generated here (anything sent in meta.created is ignored)
 *   4. respond 201 with the snippet read back from the disk (the same form as GET)
 *
 * Documented in ../ENDPOINTS.md
 */
import fs from "node:fs/promises";
import path from "node:path";

import type { Request, Response } from "express";

import { encodeSnippet } from "../lib/snippetCodec.ts";
import { getSnippetsDir } from "../lib/snippetsDir.ts";
import { loadSnippet, now, resolveNew, sendError, validatePayload } from "../lib/snippetFile.ts";

export default async function post(req: Request, res: Response) {
  try {
    // realpath, throws (-> 500) when AGENTS_MD_SNIPPETS_DIR is not configured properly
    const snippetsDir = getSnippetsDir();

    const file = await resolveNew(snippetsDir, req.body?.file);

    const { description, tags, body } = validatePayload(req.body);

    // written as one line "tags: a, b", no tags = no line (undefined is skipped by encodeSnippet)
    const meta = { description, created: now(), tags: tags?.length ? tags.join(", ") : undefined };

    await fs.mkdir(path.dirname(file), { recursive: true });

    // wx - fail when the file appeared in the meantime
    await fs.writeFile(file, encodeSnippet({ meta, body }), { flag: "wx" });

    res.status(201).json(await loadSnippet(snippetsDir, await fs.realpath(file)));
  } catch (e) {
    sendError(res, e);
  }
}
