/**
 * Cuts an md file around a range of lines - the part of the md file where matcher found a snippet
 * (md_section_start / md_section_end, or similarity_start / similarity_end when the first two are null,
 * see ../matcher/MATCHER.md "match"). Used by MdFileSnippets.tsx to build both sides of the diff of one snippet.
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
