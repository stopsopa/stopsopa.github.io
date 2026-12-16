/*
 * Disassembles url of a file on github.com into arguments of jsdelivr.ts.
 *
 * Why: the url copied from the address bar has everything needed to build a CDN link, no need to split it by hand.
 * Used by combine.ts (files given as urls) and by the generator page pages/services/jsdelivr.
 *
 *   githubUrl("https://github.com/stopsopa/queryParams/blob/main/e2e/lib.ts")
 *     -> { user: "stopsopa", repository: "queryParams", ref: "main", path: "e2e/lib.ts" }
 *
 * Accepts /blob/, /raw/, /blame/ and /edit/ urls, query string and hash (#L10) are ignored.
 * ref can be a branch, a tag or a commit, also in the long form: refs/heads/main, refs/tags/v1.0.0
 *
 * LIMITATION: a branch with "/" in its name (feature/abc) can't be told apart from the path without asking GitHub,
 * so only the first segment is taken as ref - unless "/" in the branch is encoded: /blob/feature%2Fabc/file.js
 */

import type { JsdelivrFile } from "./jsdelivr.ts";

export default function githubUrl(url: string): JsdelivrFile {
  const error = new Error(
    `githubUrl error: expected https://github.com/<user>/<repository>/blob/<ref>/<path>, given: ${url}`
  );

  let parsed: URL;

  try {
    parsed = new URL(url);
  } catch {
    throw error;
  }

  const match = parsed.pathname.match(
    /^\/([^/]+)\/([^/]+)\/(?:blob|raw|blame|edit)\/(?:refs\/(?:heads|tags)\/)?([^/]+)\/(.*[^/])$/
  );

  if (!match || !/^https?:$/.test(parsed.protocol) || !/^(www\.)?github\.com$/.test(parsed.host)) {
    throw error;
  }

  try {
    const [user, repository, ref, path] = match.slice(1).map(decodeURIComponent);

    return { user, repository, ref, path };
  } catch {
    throw error; // malformed % sequence
  }
}
