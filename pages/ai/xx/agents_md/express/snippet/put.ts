/**
 * PUT /agents_md/snippet - replaces description and body of an existing snippet from AGENTS_MD_SNIPPETS_DIR
 *
 *   PUT /agents_md/snippet
 *   {"file": "directory/another/file.md", "meta": {"description": "..."}, "body": "..."}
 *
 * Steps:
 *   1. validate "file" (has to exist -> 404) and payload (meta.description and body are mandatory)
 *   2. "created" and other metadata keys of the existing file are kept
 *      ("created" is generated when the file had none, anything sent in meta.created is ignored)
 *   3. write the file and respond 200 with the snippet read back from the disk (the same form as GET)
 *
 * Documented in ../ENDPOINTS.md
 */
import fs from "node:fs/promises";

import type { Request, Response } from "express";

import { decodeSnippet, encodeSnippet } from "../lib/snippetCodec.ts";
import { getSnippetsDir } from "../lib/snippetsDir.ts";
import { loadSnippet, now, resolveExisting, sendError, validatePayload } from "../lib/snippetFile.ts";

export default async function put(req: Request, res: Response) {
  try {
    // realpath, throws (-> 500) when AGENTS_MD_SNIPPETS_DIR is not configured properly
    const snippetsDir = getSnippetsDir();

    const file = await resolveExisting(snippetsDir, req.body?.file);

    const { description, body } = validatePayload(req.body);

    // null when existing file has no valid metadata section - then it is just overwritten with a valid one
    const existing = decodeSnippet(await fs.readFile(file, "utf8"));

    // "descripton" - typo present in some snippets, replaced by the proper key on update
    const { descripton, ...rest } = existing?.meta ?? {};

    await fs.writeFile(file, encodeSnippet({ meta: { ...rest, description, created: rest.created ?? now() }, body }));

    res.json(await loadSnippet(snippetsDir, file));
  } catch (e) {
    sendError(res, e);
  }
}
