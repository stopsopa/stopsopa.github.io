/**
 * Search of icons in Iconify (https://iconify.design) done in the browser - no DOM here, only requests and pure
 * functions. Used by icons.entry.tsx (service "Icons": search + library saved in firebase).
 *
 * Ported from the picker page of the `stopsopa_icons` skill (index.html of that skill), the logic is kept 1:1:
 *   1. for each phrase search all collections at once, to show something quickly
 *   2. search again in small groups of collections. A group that hits the 128 limit (the most Iconify returns
 *      for one search) is split in half and searched again, down to a single collection
 *   3. pictures are loaded many icons of one collection per request. One request per icon doesn't work:
 *      Iconify answers 429 after a burst
 *
 * Why the library exists at all: these limits. An icon saved to firebase (with its svg) never asks Iconify again.
 */

const API = "https://api.iconify.design";

export const API_LIMIT = 128; // the most icons Iconify returns for one search, whatever limit is asked for
const GROUP_SIZE = 10; // collections searched by one request
export const PARALLEL = 6;
export const ICONS_PER_REQUEST = 60; // pictures of one collection loaded by one request, keeps the URL short
// Iconify blocks for up to about a minute when it gets too many requests. Its 429 response has no
// CORS headers, so in the browser it looks like a network error: fetch throws, the status is unknown.
const RETRY_DELAYS = [2000, 5000, 15000, 40000];

export type IconifyCollections = Record<
  string,
  { name?: string; total?: number; author?: { url?: string }; license?: { title?: string } }
>;

type IconifyIcon = {
  body: string;
  parent?: string;
  rotate?: number;
  hFlip?: boolean;
  vFlip?: boolean;
  left?: number;
  top?: number;
  width?: number;
  height?: number;
};

type IconifyData = {
  icons: Record<string, IconifyIcon>;
  aliases?: Record<string, IconifyIcon & { parent: string }>;
  left?: number;
  top?: number;
  width?: number;
  height?: number;
};

export function parsePhrases(text: string): string[] {
  const phrases = text.split(",").map((phrase) => phrase.trim().toLowerCase());
  return [...new Set(phrases.filter(Boolean))];
}

export const prefixOf = (id: string) => id.slice(0, id.indexOf(":"));

export async function getJson(path: string): Promise<any> {
  for (const delay of [...RETRY_DELAYS, null]) {
    let response: Response | null = null;
    try {
      response = await fetch(API + path);
    } catch (error) {
      if (delay === null || navigator.onLine === false) {
        throw error;
      }
    }
    if (response?.ok) {
      return response.json();
    }
    if (response && (response.status !== 429 || delay === null)) {
      throw new Error(`${response.status} ${path}`);
    }
    await new Promise((resolve) => setTimeout(resolve, delay as number));
  }
}

/** response of /collection?prefix=: names of icons, some grouped in categories, one name can be in many of them */
export type IconifyCollection = { uncategorized?: string[]; categories?: Record<string, string[]> };

// Symbols of all icons of one collection, sorted. Hidden icons of the collection are not in these two lists.
export function idsOfCollection(prefix: string, data: IconifyCollection): string[] {
  const names = [...(data.uncategorized ?? []), ...Object.values(data.categories ?? {}).flat()];
  return [...new Set(names)].sort().map((name) => `${prefix}:${name}`);
}

export async function loadCollection(prefix: string): Promise<string[]> {
  const data = await getJson(`/collection?prefix=${encodeURIComponent(prefix)}`);
  return idsOfCollection(prefix, data);
}

// Builds a standalone SVG from an Iconify collection response. An alias points to another icon
// and may rotate or flip it. Returns null when the response doesn't have the icon.
export function buildSvg(data: IconifyData, name: string): string | null {
  const chain: IconifyIcon[] = [];
  let current = name;
  while (data.aliases?.[current] && chain.length < 10) {
    chain.push(data.aliases[current]);
    current = data.aliases[current].parent;
  }
  const icon = data.icons[current];
  if (icon === undefined) {
    return null;
  }
  chain.push(icon);

  type Dimension = "left" | "top" | "width" | "height";
  const pick = (key: Dimension, fallback: number): number =>
    chain.find((item) => item[key] !== undefined)?.[key] ?? data[key] ?? fallback;
  const isFlipped = (key: "hFlip" | "vFlip") => chain.filter((item) => item[key]).length % 2 === 1;
  const rotate = chain.reduce((sum, item) => sum + (item.rotate ?? 0), 0) % 4;
  let left = pick("left", 0);
  let top = pick("top", 0);
  let width = pick("width", 16);
  let height = pick("height", 16);
  const x = left + width / 2;
  const y = top + height / 2;

  const transforms: string[] = [];
  if (rotate) transforms.push(`rotate(${rotate * 90} ${x} ${y})`);
  if (isFlipped("hFlip")) transforms.push(`translate(${2 * x} 0) scale(-1 1)`);
  if (isFlipped("vFlip")) transforms.push(`translate(0 ${2 * y}) scale(1 -1)`);
  if (rotate % 2) {
    [width, height] = [height, width];
    left = x - width / 2;
    top = y - height / 2;
  }

  const body = transforms.length ? `<g transform="${transforms.join(" ")}">${icon.body}</g>` : icon.body;
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${width}" height="${height}" viewBox="${left} ${top} ${width} ${height}">${body}</svg>`;
}

// Loads pictures of icons of one collection (names without the prefix). Returns { "prefix:name": svg } of the found ones.
export async function loadSvgs(prefix: string, names: string[]): Promise<Record<string, string>> {
  const data = await getJson(`/${prefix}.json?icons=${names.join(",")}`);
  const found: Record<string, string> = {};
  for (const name of names) {
    const svg = buildSvg(data, name);
    if (svg) {
      found[`${prefix}:${name}`] = svg;
    }
  }
  return found;
}

async function search(phrase: string, prefixes: string[] | null): Promise<string[]> {
  const params = new URLSearchParams({ query: phrase, limit: "999" });
  if (prefixes) {
    params.set("prefixes", prefixes.join(","));
  }
  const json = await getJson(`/search?${params}`);
  return json.icons;
}

// Lower is better: exact name, then name starting with the phrase, then phrase as a word, then the rest.
export function score(id: string, phrases: string[]): number {
  const name = id.slice(id.indexOf(":") + 1);
  const scores = phrases.map((phrase) => {
    const slug = phrase.replace(/\s+/g, "-");
    if (name === slug) return 0;
    if (name.startsWith(`${slug}-`)) return 1;
    if (`-${name}-`.includes(`-${slug}-`)) return 2;
    return 3;
  });
  return Math.min(...scores) * 1000 + name.length;
}

export type SearchAllResult = {
  /** "<prefix> (<phrase>)": collections where only the first API_LIMIT icons of the phrase could be fetched */
  capped: string[];
  /** number of failed requests */
  failed: number;
  /** phrases with at least one failed request: their result is not complete */
  failedPhrases: Set<string>;
};

// Calls onIcons(ids, phrase) with each batch. Returns what could not be fetched completely.
export async function searchAll(
  phrases: string[],
  prefixes: string[],
  onIcons: (ids: string[], phrase: string) => void,
  isCurrent: () => boolean = () => true
): Promise<SearchAllResult> {
  type Job = { phrase: string; prefixes: string[] | null };

  const queue: Job[] = phrases.map((phrase) => ({ phrase, prefixes: null }));
  for (const phrase of phrases) {
    for (let i = 0; i < prefixes.length; i += GROUP_SIZE) {
      queue.push({ phrase, prefixes: prefixes.slice(i, i + GROUP_SIZE) });
    }
  }

  const result: SearchAllResult = { capped: [], failed: 0, failedPhrases: new Set() };

  async function run(job: Job) {
    try {
      const icons = await search(job.phrase, job.prefixes);
      if (isCurrent()) {
        onIcons(icons, job.phrase);
      }
      if (job.prefixes && icons.length >= API_LIMIT) {
        if (job.prefixes.length > 1) {
          const half = Math.ceil(job.prefixes.length / 2);
          await run({ phrase: job.phrase, prefixes: job.prefixes.slice(0, half) });
          await run({ phrase: job.phrase, prefixes: job.prefixes.slice(half) });
        } else {
          result.capped.push(`${job.prefixes[0]} (${job.phrase})`);
        }
      }
    } catch (error) {
      console.error(error);
      result.failed += 1;
      result.failedPhrases.add(job.phrase);
    }
  }

  async function worker() {
    while (queue.length && isCurrent()) {
      await run(queue.shift() as Job);
    }
  }

  await Promise.all(Array.from({ length: PARALLEL }, worker));
  return result;
}
