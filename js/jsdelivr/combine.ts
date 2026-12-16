/*
 * Builds ready to use jsDelivr CDN url for one or many files from GitHub and npm.
 *
 * Why: jsDelivr can serve several files in one request
 * (https://www.jsdelivr.com/documentation#id-combine-multiple-files).
 * jsdelivr.ts and npm.ts produce only paths, this module is the only place which adds the domain.
 *
 * Each element of the list is in one of three formats, they can be mixed:
 *   { user, repository, path, ref } - file from GitHub, arguments of jsdelivr.ts
 *   { path, version }               - file from npm, arguments of npm.ts
 *   "https://github.com/..."        - url of a file on GitHub, disassembled by githubUrl.ts
 *
 *   combine([
 *     { user: "jquery", repository: "jquery", path: "dist/jquery.min.js", ref: "3.1" },
 *     { path: "node_modules/classnames/bind.js", version: "2.3.2" },
 *   ])
 *     -> https://cdn.jsdelivr.net/combine/gh/jquery/jquery@3.1/dist/jquery.min.js,npm/classnames@2.3.2/bind.js
 *
 *   combine([{ path: "node_modules/classnames/bind.js", version: "2.3.2" }])
 *     -> https://cdn.jsdelivr.net/npm/classnames@2.3.2/bind.js
 *
 *   combine(["https://github.com/stopsopa/queryParams/blob/main/e2e/lib.ts"])
 *     -> https://cdn.jsdelivr.net/gh/stopsopa/queryParams@main/e2e/lib.ts
 *
 * Single file has nothing to combine, so it gets direct url, without "/combine/".
 * Order of files is preserved, it is the order in which jsDelivr concatenates them.
 */

import jsdelivr, { type JsdelivrFile } from "./jsdelivr.ts";
import githubUrl from "./githubUrl.ts";
import npm, { type NpmFile } from "./npm.ts";

export type CombineFile = JsdelivrFile | NpmFile | string;

const domain = "https://cdn.jsdelivr.net";

function toPath(given: CombineFile, index: number): string {
  const file = typeof given === "string" ? githubUrl(given) : given;

  if (file && "version" in file && !("ref" in file)) {
    return npm(file.path, file.version);
  }

  if (file && "ref" in file && !("version" in file)) {
    return jsdelivr(file.user, file.repository, file.path, file.ref);
  }

  throw new Error(
    `combine error: files[${index}] must be { user, repository, path, ref } or { path, version } or url of a file on GitHub, given: ${JSON.stringify(
      file
    )}`
  );
}

export default function combine(files: CombineFile[]): string {
  if (!Array.isArray(files) || files.length === 0) {
    throw new Error(`combine error: files must be non empty array`);
  }

  const paths = files.map(toPath);

  if (paths.length === 1) {
    return `${domain}/${paths[0]}`;
  }

  return `${domain}/combine/${paths.join(",")}`;
}
