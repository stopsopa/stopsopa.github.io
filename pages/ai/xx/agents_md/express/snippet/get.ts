/**
 * GET /agents_md/snippet - returns one snippet from AGENTS_MD_SNIPPETS_DIR parsed into metadata and body
 *
 *   GET /agents_md/snippet?file=typescript/tsconfig.md
 *   GET /agents_md/snippet?path=typescript/tsconfig.md   (old name of the parameter, still accepted)
 *
 * Documented in ../ENDPOINTS.md
 */
import type { Request, Response } from "express";

import { getSnippetsDir } from "../lib/snippetsDir.ts";
import { loadSnippet, resolveExisting, sendError } from "../lib/snippetFile.ts";

export default async function get(req: Request, res: Response) {
  try {
    // realpath, throws (-> 500) when AGENTS_MD_SNIPPETS_DIR is not configured properly
    const snippetsDir = getSnippetsDir();

    const file = await resolveExisting(snippetsDir, req.query.file ?? req.query.path);

    res.json(await loadSnippet(snippetsDir, file));
  } catch (e) {
    sendError(res, e);
  }
}
