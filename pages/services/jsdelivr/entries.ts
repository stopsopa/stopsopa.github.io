/*
 * Data model of the jsDelivr link generator (jsdelivr.entry.tsx): list of files filled in by the user.
 *
 * Why separate: no React and no DOM here, so encoding to the url and building of links is tested directly
 * in node (entries.test.ts).
 *
 * Format in the url - flat, comma separated list, each file is its type followed by its fields in the order of FIELDS:
 *   g,jquery,jquery,3.1,dist/jquery.min.js,n,2.3.2,node_modules/classnames/bind.js
 *   u,https://github.com/stopsopa/queryParams/blob/main/e2e/lib.ts,main
 * Types: g - GitHub filled in by hand, u - GitHub from url of a file, n - npm.
 * Number of fields is fixed for a type, so no other separator is needed and empty fields survive.
 * "%" and "," inside of a value are escaped.
 */

import combine, { type CombineFile } from "../../../js/jsdelivr/combine.ts";
import githubUrl from "../../../js/jsdelivr/githubUrl.ts";
import type { JsdelivrFile } from "../../../js/jsdelivr/jsdelivr.ts";

export type EntryType = "g" | "u" | "n";

export type Entry = { type: EntryType; values: Record<string, string> };

export type Field = { name: string; label: string; helper: string };

/**
 * Names of fields are names of the arguments of js/jsdelivr/jsdelivr.ts (g) and js/jsdelivr/npm.ts (n).
 * u: only what the user can change is stored, user / repository / path always come from the url.
 */
export const FIELDS: Record<EntryType, Field[]> = {
  g: [
    { name: "user", label: "User / organisation *", helper: "e.g. jquery" },
    { name: "repository", label: "Repository *", helper: "e.g. jquery" },
    { name: "ref", label: "Commit, branch or tag *", helper: "e.g. 3.7.1" },
    { name: "path", label: "Path in repository *", helper: "as in git ls-files, e.g. dist/jquery.min.js" },
  ],
  u: [
    {
      name: "url",
      label: "Url of a file on GitHub *",
      helper: "e.g. https://github.com/stopsopa/queryParams/blob/main/e2e/lib.ts",
    },
    { name: "ref", label: "Commit, branch or tag *", helper: "taken from the url, can be changed" },
  ],
  n: [
    { name: "version", label: "Version *", helper: "e.g. 2.3.2" },
    { name: "path", label: "Path in node_modules *", helper: "e.g. node_modules/classnames/bind.js" },
  ],
};

export function createEntry(type: EntryType): Entry {
  return { type, values: Object.fromEntries(FIELDS[type].map(({ name }) => [name, ""])) };
}

const escape = (value: string) => value.replace(/%/g, "%25").replace(/,/g, "%2C");

export function encodeEntries(entries: readonly Entry[]): string {
  return entries
    .flatMap(({ type, values }) => [type, ...FIELDS[type].map(({ name }) => escape(values[name]))])
    .join(",");
}

/** Throws on a damaged value - queryparams library uses the default then. */
export function decodeEntries(encoded: string): Entry[] {
  const tokens = encoded === "" ? [] : encoded.split(",");
  const entries: Entry[] = [];

  while (tokens.length > 0) {
    const type = tokens.shift();

    if (type !== "g" && type !== "u" && type !== "n") {
      throw new Error(`decodeEntries error: unknown type of entry: ${type}`);
    }

    const entry = createEntry(type);

    for (const { name } of FIELDS[type]) {
      entry.values[name] = decodeURIComponent(tokens.shift() ?? "");
    }

    entries.push(entry);
  }

  return entries;
}

export function isComplete({ type, values }: Entry): boolean {
  return FIELDS[type].every(({ name }) => values[name].trim() !== "");
}

/** What the url of an entry "u" consists of. Empty url is not an error, just nothing to show yet. */
export function parseUrl(url: string): { file: JsdelivrFile | null; error: string | null } {
  if (url.trim() === "") {
    return { file: null, error: null };
  }

  try {
    return { file: githubUrl(url.trim()), error: null };
  } catch (e) {
    return { file: null, error: (e as Error).message };
  }
}

/** New url always brings its own ref, also when the previous one was changed by hand. */
export function changeUrl(url: string): Entry {
  return { type: "u", values: { url, ref: parseUrl(url).file?.ref ?? "" } };
}

/** Switches between two ways of filling in a GitHub file, what is already known is carried over. */
export function switchGithubType(entry: Entry, type: "g" | "u"): Entry {
  if (entry.type === type) {
    return entry;
  }

  if (type === "g") {
    const { file } = parseUrl(entry.values.url);

    return file ? { type, values: { ...file, ref: entry.values.ref } } : createEntry(type);
  }

  if (isComplete(entry)) {
    const { user, repository, ref, path } = trimValues(entry);
    // "/" in ref is encoded, githubUrl() recognises it then as a part of the branch name
    const encodedPath = path
      .replace(/^(\.\/|\/)+/, "")
      .split("/")
      .map(encodeURIComponent)
      .join("/");
    const prefix = [user, repository, "blob", ref].map(encodeURIComponent).join("/");

    return changeUrl(`https://github.com/${prefix}/${encodedPath}`);
  }

  return createEntry(type);
}

function trimValues({ values }: Entry): Record<string, string> {
  return Object.fromEntries(Object.entries(values).map(([name, value]) => [name, value.trim()]));
}

function toFile(entry: Entry): CombineFile {
  const values = trimValues(entry);

  if (entry.type === "u") {
    return { ...githubUrl(values.url), ref: values.ref };
  }

  return values as CombineFile;
}

/** Link for one or many complete entries. Throws (see js/jsdelivr/combine.ts) when e.g. npm path is not in node_modules. */
export function buildLink(entries: readonly Entry[]): string {
  return combine(entries.map(toFile));
}
