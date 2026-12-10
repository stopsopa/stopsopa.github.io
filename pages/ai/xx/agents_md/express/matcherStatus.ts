/**
 * Express handler: is the matcher process running in the background right now?
 *
 *   GET /agents_md/matcher/status
 *     -> {"running": true, "socket": "var/matcher/matcher.sock", "binary": "/abs/.../target/release/matcher",
 *         "keep_alive_sec": 300, "left_sec": 288.2, "pid": 4242}
 *
 * Safe to poll (the UI does): the check (see matcherStatus() in lib/matcherClient.ts) never starts the process
 * and doesn't prolong its life.
 *
 * Details: ENDPOINTS.md
 */
import type { Request, Response } from "express";

import { matcherStatus } from "./lib/matcherClient.ts";

import { sendError } from "./lib/snippetFile.ts";

export default async function matcherStatusHandler(req: Request, res: Response) {
  try {
    res.json(await matcherStatus());
  } catch (e) {
    sendError(res, e);
  }
}
