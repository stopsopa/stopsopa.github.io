/**
 * One interface for the two components which show the content of an md file / a snippet in this UI:
 *
 *   AceBridge.ts       - <ace-editor> ("ace-editor-web-component" skill): editable, highlights exact lines
 *   MarkdownBridge.ts  - <zero-md> (https://github.com/zerodevx/zero-md): rendered markdown, view only,
 *                        highlights whole blocks (paragraph, list, table, code ...) touched by the lines
 *
 * Why: the logic of the UI (MdFileEditor.tsx, SnippetEditor.tsx, MdFileSnippets.tsx) works with "content" and
 * "lines found by matcher" and shouldn't care which of the two is on the screen (tabs "edit" / "preview").
 * Everything specific to one component stays in its class (cursor of Ace: getAce() of AceBridge).
 *
 *   const bridge: ContentBridge = tab === 0 ? AceBridge.of(aceElement) : MarkdownBridge.of(zeroMdElement);
 *
 *   bridge.setContent("# title\n\ntext");
 *   bridge.getContent();                                 // "# title\n\ntext"
 *   const off = bridge.onChange((text) => { ... });      // edits of the user only (Ace), never for setContent()
 *   off();
 *   bridge.highlight([[3, 7], [12, 12]]);                // lines as matcher reports them, 1-based, inclusive
 *   bridge.highlight([[3, 7]], { reveal: true });        // + scroll to it when it is not on the screen
 *   bridge.highlight([]);                                // nothing marked
 *   bridge.getCursorLine();                              // 12 - line of the cursor, undefined: no cursor (markdown)
 *   bridge.setCursorLine(12);                            // cursor to the beginning of line 12, nothing selected
 *
 * Tried in isolation in the tab "Lab", block "Interface" (BridgeLab.tsx).
 */

/**
 * [first, last] line of the content, 1-based, inclusive - exactly the two numbers matcher reports for a match
 * (similarity_start, similarity_end of ../../matcher/MATCHER.md)
 */
export type LineRange = [number, number];

export type HighlightOptions = {
  // scroll the page (or the scrolled parent) to the first highlighted place when it is not on the screen
  reveal?: boolean;
};

export interface ContentBridge {
  /**
   * Replaces the whole content. Never fires onChange. The same text as now: nothing happens (cursor of Ace stays)
   */
  setContent(text: string): void;

  /**
   * Content as it is now: the last setContent() + edits of the user
   */
  getContent(): string;

  /**
   * listener(text) after every edit of the user. Returns the function which unsubscribes.
   * View only implementation (MarkdownBridge) never calls it.
   */
  onChange(listener: (text: string) => void): () => void;

  /**
   * Line of the cursor, 1-based (the same numbering as highlight()). undefined: no cursor - the component is not
   * ready yet, or it has no cursor at all (MarkdownBridge, always undefined)
   */
  getCursorLine(): number | undefined;

  /**
   * Cursor to the beginning of the line (1-based, clamped to the last line), nothing selected.
   * No cursor (MarkdownBridge, component not ready): nothing happens
   */
  setCursorLine(line: number): void;

  /**
   * Marks the given ranges of lines, replacing what was marked before ([] = nothing marked). Ranges stay marked
   * also when the content changes later (Ace: the same line numbers, markdown: blocks of the new render).
   * Wrong ranges (not integers, first > last, below 1) are ignored.
   */
  highlight(ranges: LineRange[], options?: HighlightOptions): void;
}

/**
 * Only ranges which make sense: integers, 1 <= first <= last
 */
export function validRanges(ranges: LineRange[]): LineRange[] {
  return ranges.filter(
    ([first, last]) => Number.isInteger(first) && Number.isInteger(last) && first >= 1 && first <= last
  );
}

/**
 * Do lines of a block share at least one line with any of the ranges
 */
export function overlaps(block: LineRange, ranges: LineRange[]): boolean {
  return ranges.some(([first, last]) => block[0] <= last && first <= block[1]);
}
