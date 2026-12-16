/*
 * Builds jsDelivr CDN path (no domain, no leading slash) for a file stored in a public GitHub repository.
 *
 * Why: to turn a path as listed by `git ls-files` (relative to repo root) into
 * gh/... path pinned to a specific commit, branch or tag.
 * Domain is added only by combine.ts, which turns one or many of such paths into a ready to use url.
 *
 *   jsdelivr("stopsopa", "popover", "popover/skills/popover/popover.js", "v1.0.0")
 *     -> gh/stopsopa/popover@v1.0.0/popover/skills/popover/popover.js
 *
 *   jsdelivr("stopsopa", "popover", "popover/skills/popover/popover.js", "9df50841210473f252569b0d65ef94e34fa5f85f")
 *     -> gh/stopsopa/popover@9df50841210473f252569b0d65ef94e34fa5f85f/popover/skills/popover/popover.js
 *
 * ref (commit sha / branch / tag) is used as is - jsDelivr resolves all of them the same way.
 * Each path segment is url-encoded (spaces, # etc.), leading "./" and "/" are stripped.
 */

export type JsdelivrFile = { user: string; repository: string; path: string; ref: string };

export default function jsdelivr(user: string, repository: string, path: string, ref: string): string {
  const check: Record<string, string> = { user, repository, path, ref };

  for (const [key, value] of Object.entries(check)) {
    if (typeof value !== "string" || value.trim() === "") {
      throw new Error(`jsdelivr error: ${key} must be non empty string`);
    }
  }

  const normalized = path.replace(/^(\.\/|\/)+/, "");

  if (normalized === "") {
    throw new Error(`jsdelivr error: path must point to a file`);
  }

  const encoded = normalized.split("/").map(encodeURIComponent).join("/");

  return `gh/${encodeURIComponent(user)}/${encodeURIComponent(repository)}@${encodeURIComponent(ref)}/${encoded}`;
}
