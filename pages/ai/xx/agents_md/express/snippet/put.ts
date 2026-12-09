/**
 * PUT /agents_md/snippet - replaces description and body of an existing snippet from AGENTS_MD_SNIPPETS_DIR,
 * optionally moves it to another path
 *
 *   PUT /agents_md/snippet
 *   {"file": "directory/another/file.md", "meta": {"description": "...", "tags": ["css"]}, "body": "..."}
 *
 *   # the same + move / rename: "file" is where the snippet is now, "new_file" where it should be
 *   {"file": "directory/another/file.md", "new_file": "other/place.md", "meta": {...}, "body": "..."}
 *
 * Steps:
 *   1. validate "file" (has to exist -> 404) and payload (meta.description and body are mandatory)
 *   2. "created" and other metadata keys of the existing file are kept
 *      ("created" is generated when the file had none, anything sent in meta.created is ignored)
 *   3. meta.tags: not sent = tags of the file are kept, array = replaces them ([] removes the line)
 *   4. no "new_file" (or the same as "file"): write the file in place
 *      "new_file": can't exist yet (409 - nothing is changed then), its missing directories are created,
 *      the snippet is written there, then the old file is removed together with directories left empty
 *   5. respond 200 with the snippet read back from the disk (the same form as GET)
 *
 * Documented in ../ENDPOINTS.md
 */
import fs from "node:fs/promises";
import path from "node:path";

import type { Request, Response } from "express";

import { decodeSnippet, encodeSnippet } from "../lib/snippetCodec.ts";
import { getSnippetsDir } from "../lib/snippetsDir.ts";
import {
  loadSnippet,
  now,
  removeEmptyDirs,
  resolveExisting,
  resolveNew,
  sendError,
  tagsOf,
  validatePayload,
} from "../lib/snippetFile.ts";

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

    const newFile: unknown = req.body?.new_file;

    // empty / the same path = no move
    if (newFile === undefined || newFile === null || newFile === "" || newFile === req.body?.file) {
      await fs.writeFile(file, encodeSnippet({ meta, body }));

      res.json(await loadSnippet(snippetsDir, file));

      return;
    }

    // validated before anything is written: collision of names (409) leaves the old snippet untouched
    const target = await resolveNew(snippetsDir, newFile);

    await fs.mkdir(path.dirname(target), { recursive: true });

    // new place first, the old file is removed only when that worked. wx - fail when the file appeared in the meantime
    await fs.writeFile(target, encodeSnippet({ meta, body }), { flag: "wx" });

    await fs.unlink(file);

    await removeEmptyDirs(snippetsDir, path.dirname(file));

    res.json(await loadSnippet(snippetsDir, await fs.realpath(target)));
  } catch (e) {
    sendError(res, e);
  }
}
