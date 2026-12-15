/**
 * Shows in the table of snippets (SearchTab.tsx, SnippetPicker.tsx) WHY a row was found: the parts of the text
 * which gave the score are wrapped in <mark class="agents_md_hit agents_md_hit_KIND">. The search itself is done by the matcher - it returns only numbers,
 * so its rules (../matcher/MATCHER.md "Fuzzy", "Counting") are repeated here, only to find what to mark.
 * Keep both in sync when the rules of the matcher change.
 *
 * Every criterion has its own look (Highlight.css), so it is visible which filter matched which part.
 * The same look is shown as a sample next to every input of the filters (<HitSample kind="..." />):
 *
 *   KIND          look                          where
 *   description   yellow background             column "description"
 *   body          blue border                   tooltip with the body
 *   path          bold, violet underline        column "snippet"
 *   dir           green background              column "snippet" (directories only)
 *   tags          yellow background             column "tags"
 *
 *   path and dir can mark the same letters: both looks are applied together (bold + underline on green).
 *
 *   // fuzzy (description, body): words of the text matching any word of the query
 *   <Fuzzy text="Use native css nesting" query="nestin csss" kind="description" />
 *       Use native <mark>css</mark> <mark>nestin</mark>g
 *         - the same word, or similar (typo): the whole word is marked
 *         - word of the query is a part of the word of the text: only that part is marked
 *
 *   // path of the snippet: dir (counting) - directories which are among the selected segments, the file name is
 *   // never marked; path (fuzzy) - words of the whole path (file name included) matching the query
 *   <SnippetPath path="project/node_js/typescript/strip.md" segments={["typescript"]} query="strip" />
 *       project/node_js/<mark dir>typescript</mark>/<mark path>strip</mark>.md
 *
 *   // counting (tags): tags of the snippet which are among the selected ones
 *   <TagList tags={["node", "typescript"]} selected={["node"]} />
 *       <mark>node</mark>, typescript
 *
 * Empty query / no segments / nothing selected: plain text, nothing marked.
 */
import React from "react";

import "./Highlight.css";

// word = letters, digits and "_", everything else separates words (the same as in the matcher)
const WORD = /[\p{L}\p{N}_]+/gu;

// the same limit as in the matcher: words which differ more than this are different words
const MAX_DISTANCE = 0.5;

// number of edits (insert, delete, replace of one character) changing a into b
function levenshtein(a: string, b: string): number {
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);

  for (let i = 1; i <= a.length; i += 1) {
    const current = [i];

    for (let j = 1; j <= b.length; j += 1) {
      current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }

    previous = current;
  }

  return previous[b.length];
}

/**
 * Which part of the word (lowercase) to mark for the given words of the query: [start, end) or null.
 *
 *   hit("typescript", ["typescript"]) -> [0, 10]   the same
 *   hit("typescript", ["script"])     -> [4, 10]   part of it
 *   hit("typescript", ["typscript"])  -> [0, 10]   similar (typo)
 *   hit("typescript", ["bash"])       -> null
 */
function hit(word: string, query: string[]): [number, number] | null {
  let part: [number, number] | null = null;

  for (const q of query) {
    if (word === q) {
      return [0, word.length];
    }

    const index = word.indexOf(q);

    if (index !== -1) {
      part = part ?? [index, index + q.length];

      continue;
    }

    if (levenshtein(word, q) / Math.max(word.length, q.length) <= MAX_DISTANCE) {
      return [0, word.length];
    }
  }

  return part;
}

// criterion which marked the text - decides the look (Highlight.css)
export type HitKind = "description" | "body" | "path" | "dir" | "tags";

const mark = (text: string, key: number | string, kinds: readonly HitKind[]) => (
  <mark className={["agents_md_hit", ...kinds.map((kind) => `agents_md_hit_${kind}`)].join(" ")} key={key}>
    {text}
  </mark>
);

// [start, end) of parts of the text matching the fuzzy query, in order, not overlapping
function fuzzyRanges(text: string, query: string): [number, number][] {
  const wanted = query.toLowerCase().match(WORD) ?? [];

  const ranges: [number, number][] = [];

  if (wanted.length === 0) {
    return ranges;
  }

  for (const match of text.matchAll(WORD)) {
    const range = hit(match[0].toLowerCase(), wanted);

    if (range) {
      ranges.push([match.index + range[0], match.index + range[1]]);
    }
  }

  return ranges;
}

/**
 * Text cut into pieces by the kinds marking each character: consecutive characters with the same kinds are one
 * piece, a piece without any kind is plain text.
 */
function render(text: string, ranges: [HitKind, [number, number][]][]) {
  const kinds: HitKind[][] = Array.from({ length: text.length }, () => []);

  for (const [kind, list] of ranges) {
    for (const [start, end] of list) {
      for (let i = start; i < end; i += 1) {
        kinds[i].push(kind);
      }
    }
  }

  const nodes: React.ReactNode[] = [];

  let start = 0;

  for (let i = 1; i <= text.length; i += 1) {
    if (i === text.length || kinds[i].join() !== kinds[start].join()) {
      const piece = text.slice(start, i);

      nodes.push(kinds[start].length > 0 ? mark(piece, start, kinds[start]) : piece);

      start = i;
    }
  }

  return <>{nodes}</>;
}

// text with words matching the fuzzy query marked. kind: the look, default yellow (also used by tabs of projects)
export function Fuzzy({
  text,
  query,
  kind = "description",
}: {
  text: string;
  query: string;
  kind?: "description" | "body";
}) {
  return render(text, [[kind, fuzzyRanges(text, query)]]);
}

/**
 * Path of a snippet with:
 *   dir  - directories which are among the selected segments (the last part, name of the file, is not a directory)
 *   path - words of the whole path (also of the file name) matching the fuzzy query
 */
export function SnippetPath({ path, segments, query }: { path: string; segments: readonly string[]; query: string }) {
  const wanted = segments.map((segment) => segment.trim().toLowerCase());

  const dirs: [number, number][] = [];

  const parts = path.split("/");

  let offset = 0;

  parts.forEach((part, index) => {
    if (index < parts.length - 1 && wanted.includes(part.toLowerCase())) {
      dirs.push([offset, offset + part.length]);
    }

    offset += part.length + 1;
  });

  return render(path, [
    ["dir", dirs],
    ["path", fuzzyRanges(path, query)],
  ]);
}

// any text in the look of the given criterion (names of criteria in the tooltip of the score, ScoreTip.tsx)
export function HitText({ kind, children }: { kind: HitKind; children: string }) {
  return mark(children, 0, [kind]);
}

// sample of the look of the given criterion, shown next to its input in the filters (SnippetFilters.tsx)
export function HitSample({ kind, testid }: { kind: HitKind; testid?: string }) {
  return (
    <span className="agents_md_hit_sample" aria-label={`matches of ${kind} are marked like this`} data-testid={testid}>
      {mark("Aa", 0, [kind])}
    </span>
  );
}

// tags of a snippet with the selected ones marked
export function TagList({ tags, selected }: { tags: readonly string[]; selected: readonly string[] }) {
  const wanted = selected.map((tag) => tag.trim().toLowerCase());

  return (
    <>
      {tags.map((tag, index) => (
        <React.Fragment key={tag}>
          {index > 0 && ", "}
          {wanted.includes(tag.toLowerCase()) ? mark(tag, tag, ["tags"]) : tag}
        </React.Fragment>
      ))}
    </>
  );
}
