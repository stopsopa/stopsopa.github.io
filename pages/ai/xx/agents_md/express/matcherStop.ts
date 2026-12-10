/**
 * Express handler: stop the matcher process now. It ends with exit 1 (idle stop ends with 0).
 *
 *   POST /agents_md/matcher/stop
 *     -> {"stopped": true, "pid": 4242}        process was running, it is stopping
 *     -> {"stopped": false, "pid": null}       nothing to stop
 *
 * Never starts the process (see matcherKill() in lib/matcherClient.ts). The next request of any other
 * endpoint starts a new one as usual. Used by the "stop" button of the UI (../ui/MatcherStatus.tsx).
 *
 * Details: ENDPOINTS.md
 */
import type { Request, Response } from "express";

import { matcherKill } from "./lib/matcherClient.ts";

import { sendError } from "./lib/snippetFile.ts";

export default async function matcherStopHandler(req: Request, res: Response) {
  try {
    res.json(await matcherKill());
  } catch (e) {
    sendError(res, e);
  }
}
