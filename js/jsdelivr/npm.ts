/*
 * Builds jsDelivr CDN path (no domain, no leading slash) for a file of a package published in the npm registry.
 *
 * Why: to turn a path of a file installed locally in node_modules into
 * npm/... path pinned to a specific version.
 * Domain is added only by combine.ts, which turns one or many of such paths into a ready to use url.
 * Sibling of jsdelivr.ts, which does the same for files stored in GitHub repositories.
 *
 *   npm("node_modules/classnames/bind.js", "2.3.2")
 *     -> npm/classnames@2.3.2/bind.js
 *
 *   npm("node_modules/@inquirer/confirm/dist/index.js", "6.0.12")
 *     -> npm/@inquirer/confirm@6.0.12/dist/index.js
 *
 * version can't be read from the path, the caller has to provide it ("version" in package.json of the package).
 * It is used as is, so dist-tags ("latest") and ranges ("2") work too - jsDelivr resolves them.
 *
 * Everything up to the last "node_modules/" is ignored, so absolute paths, nested dependencies
 * and pnpm layout (node_modules/.pnpm/x@1.0.0/node_modules/x/...) work too.
 * Each path segment is url-encoded (spaces, # etc.), except "@" starting the scope.
 */

export type NpmFile = { path: string; version: string };

export default function npm(path: string, version: string): string {
  const check: Record<string, string> = { path, version };

  for (const [key, value] of Object.entries(check)) {
    if (typeof value !== "string" || value.trim() === "") {
      throw new Error(`npm error: ${key} must be non empty string`);
    }
  }

  const match = path.match(/^(?:.*\/)?node_modules\/(?:@([^/]+)\/)?([^/@][^/]*)\/(.*[^/])$/);

  if (!match) {
    throw new Error(`npm error: path must point to a file of a package in node_modules, given: ${path}`);
  }

  const [, scope, name, file] = match;

  const prefix = scope ? `@${encodeURIComponent(scope)}/` : "";

  const encoded = file.split("/").map(encodeURIComponent).join("/");

  return `npm/${prefix}${encodeURIComponent(name)}@${encodeURIComponent(version)}/${encoded}`;
}
