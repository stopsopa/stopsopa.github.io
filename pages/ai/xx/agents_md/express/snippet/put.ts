/**
 * PUT /agents_md/snippet - replaces description and body of an existing snippet from AGENTS_MD_MATCHER_DIR/snippets,
 * optionally moves it to another path
 *
 *   PUT /agents_md/snippet
 *   {"file": "directory/another/file.md", "meta": {"description": "...", "tags": ["css"]}, "body": "..."}
 *
 *   # the same + move / rename: "file" is where the snippet is now, "new_file" where it should be
 *   {"file": "directory/another/file.md", "new_file": "other/place.md", "meta": {...}, "body": "..."}
 *
 * Done by the matcher process, see ../lib/matcherClient.ts - it is the one who writes files, so its state in
 * memory (and "tags" of this very response) is up to date at once:
 *
 *   {"cmd": "update", "file": ..., "new_file": ..., "meta": ..., "body": ...}
 *
 * Steps in matcher (../../matcher/MATCHER.md "update"):
 *   1. validate "file" (has to exist -> 404) and payload (meta.description and body are mandatory)
 *   2. "created" and other metadata keys of the existing file are kept
 *      ("created" is generated when the file had none, anything sent in meta.created is ignored)
 *   3. meta.tags: not sent = tags of the file are kept, array = replaces them ([] removes the line)
 *   4. no "new_file" (or the same as "file"): write the file in place
 *      "new_file": can't exist yet (409 - nothing is changed then), its missing directories are created,
 *      the snippet is written there, then the old file is removed together with directories left empty,
 *      then the old path is replaced by the new one in "snippets" of every project which lists it
 *      (memory of matcher + json files of AGENTS_MD_MATCHER_DIR/projects), response gets "projects": [{ name, error }]
 *   5. respond with the snippet (the same form as GET)
 *
 * "propagate" (optional): a changed body goes also to every md file of every project which lists the snippet
 * (../../CHANGE_SNIPPET_CONTENT.md, matcher: ../../matcher/src/propagate.rs). The form of a snippet in the UI
 * (../../ui/SnippetEditor.tsx) saves in two steps:
 *
 *   {"file": "css/a.md", "meta": {...}, "body": "...", "propagate": "dryrun"}
 *     nothing is written. -> {"dryrun": true, "report": null, "body_changed": true, "rename": null,
 *                             "md_files": [{project, md_file_abs, result, similarity, diff, ...}], "errors": []}
 *   {"file": "css/a.md", "meta": {...}, "body": "...", "propagate": true}
 *     snippet saved (and moved), md files updated, report written to AGENTS_MD_MATCHER_DIR/reports.
 *     -> the snippet + {"dryrun": false, "report": "/abs/.../update.sh", "md_files": [...], "errors": []}
 *
 * Not sent: only the snippet is saved, as before.
 *
 * With "propagate", before matcher is asked: [AGENTS_MD_MATCHER_DIR]/reports/../scripts/coordinate.sh ("dryrun": no
 * arguments, true: --force) - reports of older changes which are still waiting are run first (../lib/coordinate.ts).
 * How it ended is in "coordinate" of the response: { script, args, code, output, error }. It never stops the save.
 *
 * Documented in ../ENDPOINTS.md
 */
import type { Request, Response } from "express";

import { matcherRequest } from "../lib/matcherClient.ts";
import { runCoordinate } from "../lib/coordinate.ts";
import { sendError } from "../lib/snippetFile.ts";

export default async function put(req: Request, res: Response) {
  try {
    // only these keys are forwarded ("created" of matcher's request is not for the api)
    const { file, new_file, meta, body, propagate } = req.body ?? {};

    // waiting reports first (scripts/coordinate.sh, --force before the real run), see ../lib/coordinate.ts
    const coordinate = await runCoordinate(propagate);

    const json = await matcherRequest({ cmd: "update", file, new_file, meta, body, propagate });

    res.json(coordinate ? { ...json, coordinate } : json);
  } catch (e) {
    sendError(res, e);
  }
}
