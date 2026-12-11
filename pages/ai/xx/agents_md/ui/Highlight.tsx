/**
 * Shows in the table of snippets (SearchTab.tsx) WHY a row was found: the parts of the text which gave the score
 * are wrapped in <mark class="agents_md_hit">. The search itself is done by the matcher - it returns only numbers,
 * so its rules (../matcher/MATCHER.md "Fuzzy", "Counting") are repeated here, only to find what to mark.
 * Keep both in sync when the rules of the matcher change.
 *
 *   // fuzzy (description, body): words of the text matching any word of the query
 *   <Fuzzy text="Use native css nesting" query="nestin csss" />
 *       Use native <mark>css</mark> <mark>nestin</mark>g
 *         - the same word, or similar (typo): the whole word is marked
 *         - word of the query is a part of the word of the text: only that part is marked
 *
 *   // counting (dir): directories of the path which are among the selected segments. The file name is never marked
 *   <PathSegments path="project/node_js/typescript/strip.md" segments={["typescript", "node_js"]} />
 *       project/<mark>node_js</mark>/<mark>typescript</mark>/strip.md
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

const mark = (text: string, key: number | string) => (
  <mark className="agents_md_hit" key={key}>
    {text}
  </mark>
);

// text with words matching the fuzzy query marked
export function Fuzzy({ text, query }: { text: string; query: string }) {
  const wanted = query.toLowerCase().match(WORD) ?? [];

  if (wanted.length === 0) {
    return <>{text}</>;
  }

  const nodes: React.ReactNode[] = [];

  // end of what is already in nodes
  let done = 0;

  for (const match of text.matchAll(WORD)) {
    const word = match[0];

    const range = hit(word.toLowerCase(), wanted);

    if (range) {
      const start = match.index + range[0];

      const end = match.index + range[1];

      nodes.push(text.slice(done, start), mark(text.slice(start, end), start));

      done = end;
    }
  }

  nodes.push(text.slice(done));

  return <>{nodes}</>;
}

// path of a snippet with directories which are among the selected segments marked
export function PathSegments({ path, segments }: { path: string; segments: readonly string[] }) {
  const wanted = segments.map((segment) => segment.trim().toLowerCase());

  const parts = path.split("/");

  return (
    <>
      {parts.map((part, index) => {
        // the last part is the name of the file: not a directory
        const found = index < parts.length - 1 && wanted.includes(part.toLowerCase());

        return (
          <React.Fragment key={index}>
            {index > 0 && "/"}
            {found ? mark(part, index) : part}
          </React.Fragment>
        );
      })}
    </>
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
          {wanted.includes(tag.toLowerCase()) ? mark(tag, tag) : tag}
        </React.Fragment>
      ))}
    </>
  );
}
