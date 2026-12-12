/**
 * Express handler: how much a text changed - asks the matcher process (cmd "compare", see lib/matcherClient.ts)
 * to score the old and the new version of a text with the very same algorithm which finds snippets in md files
 * (exact substring = 100, otherwise Sellers on lines, ../matcher/MATCHER.md "compare").
 *
 * Created for the form of a snippet (../ui/SnippetEditor.tsx): the browser keeps the body as it was loaded and
 * sends it together with the edited one while the user types (debounced), the score is shown next to "Save changes".
 * Nothing is read from the disk, the library of snippets is not involved.
 *
 *   POST /agents_md/matcher/compare   body: {"old": "# Title\nline", "new": "# Title\nline changed"}
 *     -> {"similarity": 90, "new_in_old": 90, "old_in_new": 90, "tags": [...], "errors": [...], "left_sec": 60}
 *
 *   similarity - 0-100, the lower of the two below. 100 only when nothing changed
 *   new_in_old - "new" as a snippet looked for in "old": similarity an md file which still has the old text
 *                will get after the save
 *   old_in_new - the other direction
 *
 * Both texts are compared like bodies of snippets: empty lines at the beginning and at the end don't count.
 *
 * Details: ENDPOINTS.md
 */
import type { Request, Response } from "express";

import { matcherRequest } from "./lib/matcherClient.ts";

import { sendError } from "./lib/snippetFile.ts";

export default async function matcherCompare(req: Request, res: Response) {
  const { old, new: changed } = req.body ?? {};

  if (typeof old !== "string" || typeof changed !== "string") {
    res.status(400).json({ error: `parameters 'old' and 'new' are required (strings)` });
    return;
  }

  try {
    res.json(await matcherRequest({ cmd: "compare", old, new: changed }));
  } catch (e) {
    sendError(res, e);
  }
}
