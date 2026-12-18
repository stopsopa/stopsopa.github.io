/**
 * ContentBridge (ContentBridge.ts) of <ace-editor> ("ace-editor-web-component" skill, loaded in ../index.html).
 *
 *   const bridge = AceBridge.of(element);   // the same instance for the same element: markers are kept in it
 *   bridge.setContent(text);                // element.value = text (no "input" event, cursor kept for the same text)
 *                                           // new text: nothing selected after it (Ace selects all on assigning)
 *   bridge.getCursorLine();                 // 1-based line of the cursor, undefined until the component is ready
 *   bridge.setCursorLine(12);               // cursor to the beginning of line 12, nothing selected
 *   bridge.onChange((text) => { ... });     // "input" of the element: fired by the component for edits of the user only
 *   bridge.highlight([[3, 7]], { reveal: true });
 *   bridge.getAce();                        // native Ace (cursor, selection ...), null until the component is ready
 *
 * Highlight: one Ace marker of type "fullLine" per range (class agents_md_line_mark). Before the component is
 * ready the ranges are kept and marked as soon as it is.
 * Reveal: <ace-editor> is as high as its content (no scrollbar of its own), so the page is scrolled to the marker.
 */
import { validRanges, type ContentBridge, type HighlightOptions, type LineRange } from "./ContentBridge.ts";

// <ace-editor> element
export type AceEditorElement = HTMLElement & {
  value: string;
  getEditor?: () => any;
  ready?: Promise<{ editor: any }>;
};

const bridges = new WeakMap<HTMLElement, AceBridge>();

/**
 * Scrolls the PAGE (window only) so an element rendered inside of Ace (marker, cursor) is in the middle of the screen.
 *
 * Never element.scrollIntoView() for anything inside of Ace: it scrolls every scrollable ancestor, also the
 * "overflow: hidden" boxes of Ace (.ace_scroller, .ace_content). Ace doesn't know about such native scroll - the
 * text is drawn moved up, but a click is still counted from the not scrolled position: the cursor landed a few
 * lines above the place which was clicked. So: only window.scrollBy(), and native scroll of those boxes is put
 * back to 0 (it also repairs an editor which was moved before).
 */
export function scrollPageTo(ace: any, element: HTMLElement, behavior: ScrollBehavior) {
  [ace.container, ...ace.container.querySelectorAll(".ace_scroller, .ace_content")].forEach((box: HTMLElement) => {
    if (box.scrollTop !== 0 || box.scrollLeft !== 0) {
      box.scrollTop = 0;

      box.scrollLeft = 0;
    }
  });

  const rect = element.getBoundingClientRect();

  window.scrollBy({ top: rect.top + rect.height / 2 - window.innerHeight / 2, behavior });
}

export class AceBridge implements ContentBridge {
  /**
   * One bridge per element: many places of a component can ask for it, markers live in one instance
   */
  static of(element: HTMLElement): AceBridge {
    let bridge = bridges.get(element);

    if (!bridge) {
      bridge = new AceBridge(element as AceEditorElement);

      bridges.set(element, bridge);
    }

    return bridge;
  }

  readonly element: AceEditorElement;

  // ids of markers in the session of Ace
  private markers: number[] = [];

  // ranges asked for last time
  private ranges: LineRange[] = [];

  // waiting for "ready" of the component
  private waiting = false;

  private constructor(element: AceEditorElement) {
    this.element = element;
  }

  /**
   * Native Ace, null until the component has built it
   */
  getAce(): any {
    return this.element.getEditor?.() ?? null;
  }

  setContent(text: string): void {
    // the same text: nothing (also no clearing of the selection - the user may be selecting while typing)
    if (text === this.element.value) {
      return;
    }

    this.element.value = text;

    // assigning .value leaves the whole text selected. Second time in a timeout: in case <ace-editor> applies the
    // value (and selects it) after this call
    const unselect = () => this.getAce()?.clearSelection();

    unselect();

    setTimeout(unselect, 0);
  }

  getCursorLine(): number | undefined {
    const ace = this.getAce();

    return ace ? ace.getCursorPosition().row + 1 : undefined;
  }

  setCursorLine(line: number): void {
    // second time in a timeout: in case <ace-editor> moves the cursor after a .value assigned just before
    const place = () => {
      const ace = this.getAce();

      if (ace) {
        // row is 0-based, clamped to the first / last line of the document
        ace.moveCursorTo(Math.max(1, Math.min(line, ace.session.getLength())) - 1, 0);

        ace.clearSelection();
      }
    };

    place();

    setTimeout(place, 0);
  }

  getContent(): string {
    return this.element.value ?? "";
  }

  onChange(listener: (text: string) => void): () => void {
    const onInput = () => listener(this.getContent());

    this.element.addEventListener("input", onInput);

    return () => this.element.removeEventListener("input", onInput);
  }

  highlight(ranges: LineRange[], options: HighlightOptions = {}): void {
    this.ranges = validRanges(ranges);

    if (this.getAce()) {
      this.apply(Boolean(options.reveal));

      return;
    }

    // not built yet: the newest ranges are marked when it is
    if (!this.waiting && this.element.ready) {
      this.waiting = true;

      this.element.ready.then(() => {
        this.waiting = false;

        this.apply(false);
      });
    }
  }

  private apply(reveal: boolean): void {
    const ace = this.getAce();

    if (!ace) {
      return;
    }

    this.markers.forEach((id) => ace.session.removeMarker(id));

    this.markers = [];

    if (this.ranges.length === 0) {
      return;
    }

    // css of the marker: once, in the root the editor is rendered in (document, or a shadow root)
    const root = ace.container.getRootNode() as Document | ShadowRoot;

    const parent = root instanceof Document ? root.head : root;

    if (!parent.querySelector("style[data-agents-md-line-mark]")) {
      const style = document.createElement("style");

      style.setAttribute("data-agents-md-line-mark", "");

      // z-index: above the background of the line with the cursor (.ace_active-line: 2, not transparent in this theme,
      // it hid the mark of that line - the whole mark when it has one line), below selected text (4, 5)
      style.textContent = `.ace_marker-layer .agents_md_line_mark { position: absolute; z-index: 3; background: rgb(249 171 0 / 0.35); }`;

      parent.appendChild(style);
    }

    const length = ace.session.getLength();

    this.ranges.forEach(([first, last]) => {
      // any Range object of Ace (no access to its constructor here), pointed at the lines
      const lines = ace.selection.getRange();

      lines.start = { row: Math.min(first, length) - 1, column: 0 };

      lines.end = { row: Math.min(last, length) - 1, column: 1 };

      this.markers.push(ace.session.addMarker(lines, "agents_md_line_mark", "fullLine"));
    });

    if (!reveal) {
      return;
    }

    // markers are drawn with the next render of Ace
    setTimeout(() => {
      const marks = [...ace.container.querySelectorAll(".agents_md_line_mark")] as HTMLElement[];

      // the highest one: the first range on the screen
      const element = marks.sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)[0];

      const top = element?.getBoundingClientRect().top;

      // scrolled only when it is not on the screen: no jumping while moving over rows of one place
      if (element && typeof top === "number" && (top < 0 || top > window.innerHeight - 80)) {
        scrollPageTo(ace, element, "smooth");
      }
    }, 60);
  }
}
