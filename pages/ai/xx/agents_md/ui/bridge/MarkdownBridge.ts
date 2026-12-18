/**
 * ContentBridge (ContentBridge.ts) of <zero-md> (https://github.com/zerodevx/zero-md, the same markdown component as
 * pages/services/markdown/index.html): rendered markdown, view only.
 *
 *   const bridge = MarkdownBridge.of(element);   // the same instance for the same element
 *   bridge.setContent(text);                     // rendered asynchronously, the same text again: nothing happens
 *   bridge.highlight([[3, 7]], { reveal: true });
 *
 * Importing this file registers <zero-md> itself (registerZeroMd() below) - don't load zero-md with "?register" on
 * the page: the plain element knows nothing about lines.
 *
 * Highlight in blocks: rendered markdown has no lines. The registered element is zero-md with its parser changed:
 * every top level block of markdown (paragraph, list, table, code, heading, quote ...) is wrapped in
 * <div class="agents-md-block" data-agents-md-lines="first-last"> (lines of the source, markdownBlocks.ts,
 * display: contents - the look doesn't change). highlight() takes the exact lines (as matcher reports them) and marks
 * every block which shares at least one line with a range. So a range which starts / ends in the middle of a block
 * marks the whole block, and a range of only empty lines marks nothing.
 * Not wrapped (not highlightable): raw html blocks (an opening tag and its closing tag are different blocks,
 * wrapping them would break the html), empty lines, link reference definitions (no output).
 * Highlight is applied again after every render (event "zero-md-rendered"), so it stays on the new content.
 */
import { blockLines } from "./markdownBlocks.ts";

import { overlaps, validRanges, type ContentBridge, type HighlightOptions, type LineRange } from "./ContentBridge.ts";

// the same major version as pages/services/markdown/index.html
const ZERO_MD_URL = "https://cdn.jsdelivr.net/npm/zero-md@3";

// added to the styles of zero-md (inside of its shadow root)
const STYLE = `<style>
  .agents-md-block { display: contents; }
  .agents-md-block.agents-md-mark > * {
    background: rgb(249 171 0 / 0.35);
    outline: 4px solid rgb(249 171 0 / 0.35);
  }
</style>`;

/**
 * Registers <zero-md> with the parser which wraps blocks (see the top comment). Once, at import of this file.
 * zero-md is loaded from the cdn at runtime (variable in import(): not bundled), the same file "?register" loads.
 */
async function registerZeroMd(): Promise<void> {
  if (customElements.get("zero-md")) {
    console.warn("MarkdownBridge.ts: <zero-md> already registered by someone else - highlight of blocks won't work");

    return;
  }

  const url = ZERO_MD_URL;

  const module = await import(/* @vite-ignore */ url);

  const ZeroMd = module.default;

  class ZeroMdLines extends ZeroMd {
    async load(loaders?: unknown) {
      await super.load(loaders);

      this.template += STYLE;

      // marked (lib/marked.esm.js): its Parser renders one token at a time below
      const Parser = this.marked.Parser;

      this.marked.use({
        hooks: {
          // parser of the whole document (block = true): every top level token rendered on its own and wrapped
          provideParser(this: { block?: boolean }, block?: boolean) {
            if (!(block ?? this.block)) {
              // inline parsing: the default parser of marked
              return false;
            }

            return (tokens: any[], options: unknown) => {
              const lines = blockLines(tokens.map((token) => token.raw ?? ""));

              return tokens
                .map((token, i) => {
                  const html = Parser.parse([token], options);

                  const range = lines[i];

                  if (!range || token.type === "html" || token.type === "def" || token.type === "space") {
                    return html;
                  }

                  return `<div class="agents-md-block" data-agents-md-lines="${range[0]}-${range[1]}">${html}</div>`;
                })
                .join("");
            };
          },
        },
      });
    }
  }

  if (!customElements.get("zero-md")) {
    customElements.define("zero-md", ZeroMdLines as unknown as CustomElementConstructor);
  }
}

export const zeroMdReady: Promise<void> = registerZeroMd().catch((e) => {
  console.error("MarkdownBridge.ts: zero-md not registered", e);
});

const bridges = new WeakMap<HTMLElement, MarkdownBridge>();

export class MarkdownBridge implements ContentBridge {
  static of(element: HTMLElement): MarkdownBridge {
    let bridge = bridges.get(element);

    if (!bridge) {
      bridge = new MarkdownBridge(element);

      bridges.set(element, bridge);
    }

    return bridge;
  }

  readonly element: HTMLElement;

  // null: nothing set yet
  private text: string | null = null;

  private ranges: LineRange[] = [];

  // reveal asked for while a render was on its way: done after it
  private reveal = false;

  private constructor(element: HTMLElement) {
    this.element = element;

    element.addEventListener("zero-md-rendered", () => {
      const reveal = this.reveal;

      this.reveal = false;

      this.apply(reveal);
    });
  }

  /**
   * zero-md renders the content of its child <script type="text/markdown"> (it watches its children)
   */
  setContent(text: string): void {
    if (text === this.text) {
      return;
    }

    this.text = text;

    this.element.innerHTML = "";

    if (text.trim()) {
      const script = document.createElement("script");

      script.type = "text/markdown";

      script.textContent = text;

      this.element.appendChild(script);
    }
  }

  getContent(): string {
    return this.text ?? "";
  }

  // view only: the user can't change the content
  onChange(_listener: (text: string) => void): () => void {
    return () => {};
  }

  // rendered markdown has no cursor
  getCursorLine(): number | undefined {
    return undefined;
  }

  setCursorLine(_line: number): void {}

  highlight(ranges: LineRange[], options: HighlightOptions = {}): void {
    this.ranges = validRanges(ranges);

    this.reveal = Boolean(options.reveal);

    this.apply(this.reveal);
  }

  private apply(reveal: boolean): void {
    const blocks = this.element.shadowRoot?.querySelectorAll<HTMLElement>("[data-agents-md-lines]") ?? [];

    let first: HTMLElement | null = null;

    blocks.forEach((block) => {
      const [start, end] = (block.dataset.agentsMdLines ?? "").split("-").map(Number);

      const marked = this.ranges.length > 0 && overlaps([start, end], this.ranges);

      block.classList.toggle("agents-md-mark", marked);

      if (marked && !first) {
        first = block;
      }
    });

    // rendered content is there: a reveal asked for is done now (or there is nothing to reveal in it)
    if (blocks.length > 0) {
      this.reveal = false;
    }

    // display: contents - the block has no box, its first element has
    const target = (first as HTMLElement | null)?.firstElementChild;

    if (!reveal || !target) {
      return;
    }

    const top = target.getBoundingClientRect().top;

    // scrolled only when it is not on the screen (also scrolls a scrolled parent, e.g. body of a modal)
    if (top < 0 || top > window.innerHeight - 80) {
      target.scrollIntoView({ block: "center", behavior: "smooth" });
    }
  }
}
