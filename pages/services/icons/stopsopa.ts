/**
 * Own icons as one more source of the service "Icons" (icons.entry.tsx), next to Iconify: collection "stopsopa:".
 *
 * The icons live in another repository, published as a site (root: PUBLIC_STOPSOPA_SVG_URL of .env, in the
 * browser through envprocessor), and the collection is constantly expanded there:
 *   <root>/svg.json        - { "<name>.svg": "phrases, separated, by commas" }
 *   <root>/svg/<name>.svg  - the icon
 *   <root>/                - page to explore them, the button "explore" of these icons opens it
 *
 * That is why nothing of it is cached: svg.json is fetched on every search (with a timestamp against http cache).
 * No DOM here, only requests and pure functions - as in ./iconify.ts.
 */
import { getThrow } from "envprocessor";

import { loadSvgs as loadIconifySvgs } from "./iconify.ts";

export const STOPSOPA_PREFIX = "stopsopa";

export const STOPSOPA_LICENSE = "GPL-2.0-only";

/** { name of the icon (key of svg.json without ".svg"): its phrases } */
export type StopsopaList = Record<string, string>;

// Read lazily (not at import time): a missing variable breaks only this source, not the whole page.
export function stopsopaUrl(): string {
  const url = getThrow(
    "PUBLIC_STOPSOPA_SVG_URL",
    "PUBLIC_STOPSOPA_SVG_URL not found in window.process.env - is /public/preprocessed.js loaded and regenerated after adding it to .env?"
  );
  return url.replace(/\/+$/, "");
}

export const isStopsopa = (id: string) => id.startsWith(`${STOPSOPA_PREFIX}:`);

export function parseList(json: Record<string, string>): StopsopaList {
  const list: StopsopaList = {};
  for (const [file, phrases] of Object.entries(json)) {
    list[file.replace(/\.svg$/i, "")] = String(phrases ?? "");
  }
  return list;
}

export async function loadList(): Promise<StopsopaList> {
  const response = await fetch(`${stopsopaUrl()}/svg.json?_=${Date.now()}`);
  if (response.ok) {
    const json = await response.json();
    return parseList(json);
  }
  throw new Error(`${response.status} svg.json`);
}

// Ids ("stopsopa:<name>") of icons with one of the phrases in the name or in the phrases of svg.json.
export function searchList(list: StopsopaList, phrases: string[]): string[] {
  return Object.entries(list)
    .filter(([name, text]) => {
      const haystack = `${name} ${text}`.toLowerCase();
      return phrases.some((phrase) => haystack.includes(phrase));
    })
    .map(([name]) => `${STOPSOPA_PREFIX}:${name}`);
}

async function loadSvg(name: string): Promise<string | null> {
  const response = await fetch(`${stopsopaUrl()}/svg/${encodeURIComponent(name)}.svg?_=${Date.now()}`);
  if (response.ok) {
    return response.text();
  }
  return null;
}

// The same contract as loadSvgs() of ./iconify.ts, for any collection: { "prefix:name": svg } of the found ones.
export async function loadSvgs(prefix: string, names: string[]): Promise<Record<string, string>> {
  if (prefix === STOPSOPA_PREFIX) {
    const svgs = await Promise.all(names.map(loadSvg));
    const found: Record<string, string> = {};
    names.forEach((name, i) => {
      const svg = svgs[i];
      if (svg) {
        found[`${prefix}:${name}`] = svg;
      }
    });
    return found;
  }
  return loadIconifySvgs(prefix, names);
}
