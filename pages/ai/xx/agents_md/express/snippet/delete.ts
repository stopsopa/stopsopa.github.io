/**
 * DELETE /agents_md/snippet - removes one snippet from AGENTS_MD_MATCHER_DIR/snippets
 *
 *   DELETE /agents_md/snippet?file=directory/another/file.md
 *   DELETE /agents_md/snippet  {"file": "directory/another/file.md"}
 *
 * Done by the matcher process, see ../lib/matcherClient.ts - it is the one who writes files, so its state in
 * memory (and "tags" of this very response) is up to date at once:
 *
 *   {"cmd": "delete", "file": ...}
 *
 * Steps in matcher (../../matcher/MATCHER.md "delete"):
 *   1. validate "file" (has to exist -> 404)
 *   2. remove the file
 *   3. remove parent directories left empty (never AGENTS_MD_MATCHER_DIR/snippets itself) - reverse of what create does
 *   4. respond {"deleted": "directory/another/file.md", "tags": [...], "errors": [...]}
 *
 * "propagate" (optional, body or query - "true" / "dryrun"): the deleted snippet is also removed from projects
 * which list it (../../CHANGE_SNIPPET_CONTENT.md "Delete of a snippet", ../../matcher/MATCHER.md "delete").
 * The UI (../../ui/SnippetDelete.tsx) deletes in two steps:
 *
 *   DELETE /agents_md/snippet?file=css/a.md&propagate=dryrun
 *     nothing is written. -> {"dryrun": true, "remove": true, "projects": [{name, project_dir_abs, md_files}],
 *                             "md_files": [{project, md_file_abs, result, diff, ...}], "errors": []}
 *   DELETE /agents_md/snippet?file=css/a.md&propagate=true
 *     body of the snippet removed from md files, report written to AGENTS_MD_MATCHER_DIR/reports, snippet taken off
 *     "snippets" of projects, file removed.
 *     -> {"deleted": "css/a.md", "dryrun": false, "report": "/abs/.../update.sh", "md_files": [...], ...}
 *
 * Not sent: only the file of the snippet is removed, as before.
 *
 * With "propagate", before matcher is asked: [AGENTS_MD_MATCHER_DIR]/reports/../scripts/coordinate.sh ("dryrun": no
 * arguments, true: --force), as in ./put.ts (../lib/coordinate.ts). Result: "coordinate" of the response.
 *
 * Documented in ../ENDPOINTS.md
 */
import type { Request, Response } from "express";

import { matcherRequest } from "../lib/matcherClient.ts";
import { runCoordinate } from "../lib/coordinate.ts";
import { sendError } from "../lib/snippetFile.ts";

export default async function del(req: Request, res: Response) {
  try {
    const raw = req.body?.propagate ?? req.query.propagate;

    // query string: "true" is the boolean of the request of matcher
    const propagate = raw === "true" ? true : raw;

    // waiting reports first (scripts/coordinate.sh, --force before the real run), see ../lib/coordinate.ts
    const coordinate = await runCoordinate(propagate);

    const json = await matcherRequest({ cmd: "delete", file: req.body?.file ?? req.query.file, propagate });

    res.json(coordinate ? { ...json, coordinate } : json);
  } catch (e) {
    sendError(res, e);
  }
}
