/**
 * PUT /agents_md/snippet - replaces description and body of an existing snippet from AGENTS_MD_SNIPPETS_DIR
 *
 *   PUT /agents_md/snippet
 *   {"file": "directory/another/file.md", "meta": {"description": "...", "tags": ["css"]}, "body": "..."}
 *
 * Steps:
 *   1. validate "file" (has to exist -> 404) and payload (meta.description and body are mandatory)
 *   2. "created" and other metadata keys of the existing file are kept
 *      ("created" is generated when the file had none, anything sent in meta.created is ignored)
 *   3. meta.tags: not sent = tags of the file are kept, array = replaces them ([] removes the line)
 *   4. write the file and respond 200 with the snippet read back from the disk (the same form as GET)
 *
 * Documented in ../ENDPOINTS.md
 */
import fs from "node:fs/promises";

import type { Request, Response } from "express";

import { decodeSnippet, encodeSnippet } from "../lib/snippetCodec.ts";
import { getSnippetsDir } from "../lib/snippetsDir.ts";
import { loadSnippet, now, resolveExisting, sendError, tagsOf, validatePayload } from "../lib/snippetFile.ts";

export default async function put(req: Request, res: Response) {
  try {
    // realpath, throws (-> 500) when AGENTS_MD_SNIPPETS_DIR is not configured properly
    const snippetsDir = getSnippetsDir();

    const file = await resolveExisting(snippetsDir, req.body?.file);

    const { description, tags, body } = validatePayload(req.body);

    // null when existing file has no valid metadata section - then it is just overwritten with a valid one
    const existing = decodeSnippet(await fs.readFile(file, "utf8"));

    // "descripton" - typo present in some snippets, replaced by the proper key on update. The same for "tag" -> "tags"
    const { descripton, tag, tags: _tags, ...rest } = existing?.meta ?? {};

    const finalTags = tags ?? tagsOf(existing?.meta ?? {});

    const meta = {
      ...rest,
      description,
      created: rest.created ?? now(),
      // one line "tags: a, b", no tags = no line (undefined is skipped by encodeSnippet)
      tags: finalTags.length ? finalTags.join(", ") : undefined,
    };

    await fs.writeFile(file, encodeSnippet({ meta, body }));

    res.json(await loadSnippet(snippetsDir, file));
  } catch (e) {
    sendError(res, e);
  }
}
