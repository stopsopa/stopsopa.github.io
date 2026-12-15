/**
 * Cuts an md file around a range of lines - the part of the md file where matcher found a snippet
 * (similarity_start - similarity_end, see ../matcher/MATCHER.md "match"). Used by MdFileSnippets.tsx to build both sides of the diff of one snippet.
 *
 * Line numbers are 1-based, inclusive (as returned by matcher).
 *
 *   const { before, above, chunk, below, after } = cutMd(content, 50, 55);
 *
 *   above  - 5 lines above line 50 (less when there are not that many, "" when none)
 *   chunk  - lines 50 - 55
 *   below  - 5 lines below line 55 (less / "" as above)
 *   before - everything above "above"
 *   after  - everything below "below"
 *
 * Every line keeps its "\n", so the parts are exact pieces of the content:
 *
 *   before + above + chunk + below + after === content
 *
 * and after the diff is resolved the new content of the md file is: before + resolved text + after
 *
 *   cutMd(content, 1, 3)      above: "", before: ""
 *   cutMd(content, 50, 55, 2) 2 lines of context instead of 5
 */
export type Cut = {
  before: string;
  above: string;
  chunk: string;
  below: string;
  after: string;
};

// lines of a text, each with its "\n" (the last one has none when the text doesn't end with it)
export function splitLines(content: string): string[] {
  return content.match(/[^\n]*\n|[^\n]+$/g) ?? [];
}

// removes empty lines from the beginning and from the end (the way matcher reads the body of a snippet)
export function trimEmptyLines(text: string): string {
  return text.replace(/^(?:[ \t]*\r?\n)+/, "").replace(/(?:\r?\n[ \t]*)+$/, "");
}

export function cutMd(content: string, start: number, end: number, context = 5): Cut {
  const lines = splitLines(content);

  // indexes of slices: [chunkFrom, chunkTo) is the chunk, [from, to) the chunk with its context
  const chunkFrom = Math.min(Math.max(start - 1, 0), lines.length);

  const chunkTo = Math.min(Math.max(end, chunkFrom), lines.length);

  const from = Math.max(chunkFrom - context, 0);

  const to = Math.min(chunkTo + context, lines.length);

  const join = (a: number, b: number) => lines.slice(a, b).join("");

  return {
    before: join(0, from),
    above: join(from, chunkFrom),
    chunk: join(chunkFrom, chunkTo),
    below: join(chunkTo, to),
    after: join(to, lines.length),
  };
}

// lines of an md file, 1-based, inclusive
export type LineRange = { start: number; end: number };

/**
 * Lines of an md file which are not covered by any of the given ranges (matches of snippets): what is left in the
 * file outside of the library. Ranges can overlap and can be in any order.
 * Empty lines at the edges are cut off, so empty lines separating two snippets are not reported at all.
 *
 *   uncovered("a\n\nown text\n\nb\n", [{ start: 1, end: 1 }, { start: 5, end: 5 }])   ->   [{ start: 3, end: 3 }]
 */
export function uncovered(content: string, covered: LineRange[]): LineRange[] {
  const lines = splitLines(content);

  const empty = (line: number) => lines[line - 1].trim() === "";

  const gaps: LineRange[] = [];

  // first line not covered by the ranges visited so far
  let next = 1;

  // the last one is artificial: closes the gap under the last range
  const stops = [...covered].sort((a, b) => a.start - b.start);

  for (const range of [...stops, { start: lines.length + 1, end: lines.length + 1 }]) {
    let start = next;

    let end = Math.min(range.start - 1, lines.length);

    while (start <= end && empty(start)) {
      start += 1;
    }

    while (end >= start && empty(end)) {
      end -= 1;
    }

    if (start <= end) {
      gaps.push({ start, end });
    }

    next = Math.max(next, range.end + 1);
  }

  return gaps;
}
