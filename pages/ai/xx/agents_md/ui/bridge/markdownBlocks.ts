/**
 * Lines of the source taken by each top level block of markdown (paragraph, list, table, code, heading ...).
 * Used by MarkdownBridge.ts: rendered markdown has no lines, so a range of lines from matcher is turned into
 * blocks - every block which shares at least one line with the range is highlighted.
 *
 * Input: "raw" of top level tokens of marked (lexer), in order. Concatenated they are the whole source, so lines
 * are counted by the "\n" in them.
 *
 *   blockLines(["# title\n", "\n", "para\ngraph\n\n", "- a\n- b"])
 *   // [[1, 1], null, [3, 4], [6, 7]]   null: only empty lines (token "space"), nothing to highlight
 */
import type { LineRange } from "./ContentBridge.ts";

function count(text: string): number {
  return text.split("\n").length - 1;
}

export function blockLines(raws: string[]): (LineRange | null)[] {
  let line = 1;

  return raws.map((raw) => {
    const start = line;

    line += count(raw);

    // empty lines before / after the text of the block belong to it in "raw", not to what is highlighted
    const leading = raw.match(/^(?:[ \t]*\n)*/)?.[0] ?? "";

    const body = raw.slice(leading.length).replace(/\n[\s]*$/, "");

    if (!body.trim()) {
      return null;
    }

    const first = start + count(leading);

    return [first, first + count(body)];
  });
}
