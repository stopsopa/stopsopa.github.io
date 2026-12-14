/**
 * GET /agents_md/snippet - returns one snippet from AGENTS_MD_MATCHER_DIR/snippets parsed into metadata and body
 *
 *   GET /agents_md/snippet?file=typescript/tsconfig.md
 *   GET /agents_md/snippet?path=typescript/tsconfig.md   (old name of the parameter, still accepted)
 *
 * Done by the matcher process (validation of "file" too), see ../lib/matcherClient.ts:
 *
 *   {"cmd": "get", "file": "typescript/tsconfig.md"}
 *
 * Documented in ../ENDPOINTS.md
 */
import type { Request, Response } from "express";

import { matcherRequest } from "../lib/matcherClient.ts";
import { sendError } from "../lib/snippetFile.ts";

export default async function get(req: Request, res: Response) {
  try {
    res.json(await matcherRequest({ cmd: "get", file: req.query.file ?? req.query.path }));
  } catch (e) {
    sendError(res, e);
  }
}
