/**
 * <link-popup> - "Copy | Open link" popup shown above any http(s) url the user clicks on the page.
 *
 * Why it exists: urls written as plain text (in a paragraph, in ACE editor, in <pre>, inside other
 * web components) are not clickable, and on mobile they are hard to select and copy.
 * This single self contained module (no dependencies, own css in shadow root) fixes that for the whole page.
 * It never touches the DOM it works on - it only listens (capture phase) on the root it lives in.
 *
 * How it works:
 *  1. importing the module defines <link-popup> and appends one instance at the end of <body>
 *  2. on click it finds the text node under the pointer, joins it with neighbour text nodes
 *     (url can be split into many <span>s, e.g. by syntax highlighter) and looks for the url under the pointer
 *  3. clicked real <a href="http..."> is a candidate too (ignored by default, see filter below)
 *  4. `filter` decides if popup should be shown, then cancelable "link-popup:show" event is dispatched
 *  5. popup (native popover, top layer) is positioned above the clicked url, below when there is no space
 *
 * Usage:
 *
 *   <script type="module" src="/js/mobileLinks/link-popup.js"></script>
 *      // that is all - every plain text url on the page shows popup on click
 *
 *   import linkPopup from "/js/mobileLinks/link-popup.js";
 *
 *   linkPopup().filter = ({ url, element, anchor, event, rect }) => {
 *     if (anchor) {
 *       event.preventDefault(); // stop navigation of real <a> and show popup instead
 *       return true;
 *     }
 *     return !element.closest(".no-link-popup"); // false - don't show, true - show
 *   };
 *
 *   document.addEventListener("link-popup:show", (e) => {
 *     if (e.detail.url.includes("localhost")) e.preventDefault(); // don't show
 *   });
 *
 *   linkPopup().show("https://example.com", element.getBoundingClientRect()); // show manually
 *   linkPopup().hide();
 *
 *   <link-popup target="_blank"></link-popup> // "Open link" opens new tab
 *
 * Inside other web components: see README.md next to this file.
 */

export type LinkPopupRect = { left: number; top: number; right: number; bottom: number };

export type LinkPopupContext = {
  // url found under the pointer (or href of clicked <a>)
  url: string;
  // deepest clicked element (also inside open shadow roots)
  element: Element;
  // clicked real <a href="http..."> or null when url was found in plain text
  anchor: HTMLAnchorElement | null;
  // original click event - call event.preventDefault() to stop navigation of <a>
  event: MouseEvent;
  // box of the clicked url (viewport coordinates)
  rect: LinkPopupRect;
};

export type LinkPopupFilter = (context: LinkPopupContext) => boolean;

type Found = { url: string; rect: LinkPopupRect };

const TAG = "link-popup";

// marks root (document or shadow root) which already has its own <link-popup>
const OWNER = Symbol.for("link-popup:owner");

const DEFAULT_PATTERN = /https?:\/\/[^\s"'<>`]+/g;

/**
 * ACE editor in wrap mode renders one logical line as a group of visual lines.
 * Text of all visual lines of such group is joined, to not cut a long url in the place where it wraps.
 */
const DEFAULT_JOIN_SELECTOR = ".ace_line_group";

// px
const TOLERANCE = 1;
const GAP = 6;
const MARGIN = 4;
const DRAG = 5;

// look of the popup (including icons) is taken from the original js/mobileLinks.js + css/main.css
const CSS = `
:host {
  display: contents;
}
.popup {
  position: fixed;
  inset: auto;
  top: 0;
  left: 0;
  margin: 0;
  border: 0;
  overflow: visible;
  width: max-content;
  box-sizing: border-box;
  z-index: 2147483647;
  background-color: black;
  color: white;
  padding: 10px;
  border-radius: 5px;
  font-size: 14px;
  line-height: 1.15;
  white-space: nowrap;
  cursor: pointer;
  a {
    color: white;
    text-decoration: none;
    background-image: url(data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iMTRweCIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIiB2aWV3Qm94PSIwIDAgMTQgMTQiIHZlcnNpb249IjEuMSIgaGVpZ2h0PSIxNHB4IiBmaWxsPSJmZmZmZmYiPgogPGcgZmlsbC1ydWxlPSJldmVub2RkIiBmaWxsPSJub25lIj4KICA8cG9seWdvbiBwb2ludHM9IjAgMCAxNCAwIDE0IDE0IDAgMTQiLz4KICA8cGF0aCBkPSJtMyAxMXYtOGg0di0xaC0wLjU3OTItMy4zMDk3Yy0wLjYxMzkgMC0xLjExMTEgMC40OTcyLTEuMTExMSAxLjExMTF2MC40MjY3IDcuMzUxMmMwIDAuNjE0IDAuNDk3MiAxLjExMSAxLjExMTEgMS4xMTFoNy43Nzc5YzAuNjE0IDAgMS4xMTEtMC40OTcgMS4xMTEtMS4xMTF2LTMuODg5aC0xdjRoLTh6bTUuMy04aDEuODk1bC01LjE5NSA1LjI1MjIgMC43NDc4IDAuNzQ3OCA1LjI1MjItNS4ydjEuOWwxLTAuMDAwNXYtMy42OTk1aC0zLjY5OTVsLTAuMDAwNSAxeiIgZmlsbD0iI2ZmZmZmZiIvPgogPC9nPgo8L3N2Zz4KCg==);
    background-position: left center;
    background-repeat: no-repeat;
    padding-left: 20px;
    &:hover {
      text-decoration: underline;
    }
  }
  span {
    height: 16px;
    background-size: 1024px;
    background-image: url("data:image/svg+xml;base64,IDxzdmcgeG1sbnM9J2h0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnJyBmaWxsPSdub25lJyB2aWV3Qm94PScwIDAgMTUyNCAxNTI0JyBzdHJva2Utd2lkdGg9JzEuNScgc3Ryb2tlPSd3aGl0ZScgY2xhc3M9J3NpemUtNic+PHBhdGggc3Ryb2tlLWxpbmVjYXA9J3JvdW5kJyBzdHJva2UtbGluZWpvaW49J3JvdW5kJyBkPSdNMTUuNjY2IDMuODg4QTIuMjUgMi4yNSAwIDAgMCAxMy41IDIuMjVoLTNjLTEuMDMgMC0xLjkuNjkzLTIuMTY2IDEuNjM4bTcuMzMyIDBjLjA1NS4xOTQuMDg0LjQuMDg0LjYxMnYwYS43NS43NSAwIDAgMS0uNzUuNzVIOWEuNzUuNzUgMCAwIDEtLjc1LS43NXYwYzAtLjIxMi4wMy0uNDE4LjA4NC0uNjEybTcuMzMyIDBjLjY0Ni4wNDkgMS4yODguMTEgMS45MjcuMTg0IDEuMS4xMjggMS45MDcgMS4wNzcgMS45MDcgMi4xODVWMTkuNWEyLjI1IDIuMjUgMCAwIDEtMi4yNSAyLjI1SDYuNzVBMi4yNSAyLjI1IDAgMCAxIDQuNSAxOS41VjYuMjU3YzAtMS4xMDguODA2LTIuMDU3IDEuOTA3LTIuMTg1YTQ4LjIwOCA0OC4yMDggMCAwIDEgMS45MjctLjE4NCcgLz48L3N2Zz4=");
    background-repeat: no-repeat;
    display: inline-block;
    padding-left: 20px;
    border-right: 1px white solid;
    padding-right: 12px;
    margin-right: 10px;
    &:hover {
      text-decoration: underline;
    }
  }
}
`;

const HTML = `
<style>${CSS}</style>
<div class="popup" part="popup" data-testid="link-popup" hidden>
  <span class="copy" part="copy" role="button" tabindex="0" data-testid="link-popup-copy">Copy</span>
  <a class="open" part="open" rel="noopener noreferrer" data-testid="link-popup-open">Open link</a>
</div>
`;

function contains(rect: LinkPopupRect, x: number, y: number): boolean {
  return (
    x >= rect.left - TOLERANCE &&
    x <= rect.right + TOLERANCE &&
    y >= rect.top - TOLERANCE &&
    y <= rect.bottom + TOLERANCE
  );
}

// from many boxes (text wrapped to many lines has one box per line) pick the one under the pointer
function pickRect(rects: DOMRectList, x: number, y: number): DOMRect | null {
  for (let i = 0; i < rects.length; i += 1) {
    if (contains(rects[i], x, y)) {
      return rects[i];
    }
  }
  return null;
}

/**
 * Finds text node rendered under the pointer, searching down from the clicked element.
 * Subtrees which box doesn't contain the pointer are skipped, so it is cheap even when <body> was clicked.
 * Going down (instead of checking only own text of the clicked element) is needed
 * for elements with "pointer-events: none" (layers of ACE editor) - these are never the target of click.
 */
function hitTextNode(element: Element, x: number, y: number, range: Range): Text | null {
  const children = Array.from(element.childNodes);

  for (const child of children) {
    if (child.nodeType === Node.TEXT_NODE) {
      const text = child as Text;

      if (/\S/.test(text.data)) {
        range.selectNodeContents(text);

        if (pickRect(range.getClientRects(), x, y)) {
          return text;
        }
      }
    } else if (child.nodeType === Node.ELEMENT_NODE) {
      const el = child as Element;

      if (contains(el.getBoundingClientRect(), x, y)) {
        const found = hitTextNode(el, x, y, range);

        if (found) {
          return found;
        }
      }
    }
  }

  return null;
}

// nearest ancestor which is not inline - text of two different blocks is never joined into one url
function blockOf(node: Node): Node {
  let current: Node | null = node.parentNode;

  while (current instanceof Element) {
    const display = getComputedStyle(current).display;

    if (display !== "inline" && display !== "contents") {
      return current;
    }

    current = current.parentNode;
  }

  // ShadowRoot or Document
  return current ?? node;
}

/**
 * Removes characters which most likely are not part of the url but of the sentence around it:
 *   "see https://example.com/a." -> https://example.com/a
 *   "(https://example.com/a)"    -> https://example.com/a
 *   "https://example.com/a_(b)"  -> https://example.com/a_(b)   (bracket has its pair - stays)
 */
function trimUrl(url: string): string {
  const pairs: Record<string, string> = { ")": "(", "]": "[", "}": "{" };

  let previous: string;

  do {
    previous = url;

    url = url.replace(/[.,;:!?]+$/, "");

    const open = pairs[url.slice(-1)];

    if (open && !url.includes(open)) {
      url = url.slice(0, -1);
    }
  } while (url !== previous);

  return url;
}

// translates offset in joined text of all nodes to [node, offset in that node]
function locate(nodes: Text[], offset: number, isEnd: boolean): [Text, number] {
  let position = 0;

  for (const node of nodes) {
    const length = node.data.length;

    if (isEnd ? offset <= position + length : offset < position + length) {
      return [node, offset - position];
    }

    position += length;
  }

  const last = nodes[nodes.length - 1];

  return [last, last.data.length];
}

async function writeClipboard(text: string): Promise<void> {
  if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
    await navigator.clipboard.writeText(text);

    return;
  }

  // not secure context (plain http) - old way
  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  document.body.appendChild(textarea);
  textarea.select();
  document.execCommand("copy");
  textarea.remove();
}

export class LinkPopup extends HTMLElement {
  private _filter: LinkPopupFilter | null = null;
  private _pattern: RegExp = DEFAULT_PATTERN;
  private _joinSelector: string = DEFAULT_JOIN_SELECTOR;

  private popup: HTMLElement;
  private copyEl: HTMLElement;
  private openEl: HTMLAnchorElement;
  private usePopover: boolean;

  private root: Document | ShadowRoot | null = null;
  private connection: AbortController | null = null;
  private opened: AbortController | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private down: { x: number; y: number } | null = null;
  private url = "";

  constructor() {
    super();

    const shadow = this.attachShadow({ mode: "open" });

    shadow.innerHTML = HTML;

    this.popup = shadow.querySelector(".popup") as HTMLElement;
    this.copyEl = shadow.querySelector(".copy") as HTMLElement;
    this.openEl = shadow.querySelector(".open") as HTMLAnchorElement;

    // native popover renders in the top layer - above everything, no z-index needed.
    // Old browsers: fallback to [hidden] + position: fixed + big z-index
    this.usePopover = typeof (this.popup as any).showPopover === "function";

    if (this.usePopover) {
      this.popup.setAttribute("popover", "manual");
      this.popup.removeAttribute("hidden");
    }

    this.copyEl.addEventListener("click", () => this.copy());

    this.copyEl.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        this.copy();
      }
    });

    this.openEl.addEventListener("click", () => this.hide());
  }

  /**
   * Decides if popup should be shown for found url: return true - show, false - don't.
   * Called for every clicked plain text url and for every clicked <a href="http...">.
   * Not defined (null): show for plain text urls, don't show for real <a> (they just navigate).
   * To show popup instead of navigation of <a>: call context.event.preventDefault() and return true.
   */
  get filter(): LinkPopupFilter | null {
    return this._filter;
  }
  set filter(value: LinkPopupFilter | null) {
    this._filter = typeof value === "function" ? value : null;
  }

  // regex used to find urls in text, default: /https?:\/\/[^\s"'<>`]+/g
  get pattern(): RegExp {
    return this._pattern;
  }
  set pattern(value: RegExp) {
    this._pattern = value.global ? value : new RegExp(value.source, value.flags + "g");
  }

  /**
   * css selector of an element which visual lines should be treated as one line of text.
   * Default ".ace_line_group" (ACE editor in wrap mode), empty string switches it off.
   */
  get joinSelector(): string {
    return this._joinSelector;
  }
  set joinSelector(value: string) {
    this._joinSelector = typeof value === "string" ? value : "";
  }

  connectedCallback() {
    this.upgradeProperty("filter");
    this.upgradeProperty("pattern");
    this.upgradeProperty("joinSelector");

    const root = this.getRootNode() as Document | ShadowRoot;

    const owner = (root as any)[OWNER] as LinkPopup | undefined;

    if (owner && owner !== this && owner.isConnected) {
      // one instance per root is enough - second one stays passive
      return;
    }

    (root as any)[OWNER] = this;

    this.root = root;

    this.connection = new AbortController();

    const options = { capture: true, signal: this.connection.signal };

    // capture phase: works even when page (or framework) stops propagation of the click
    root.addEventListener("pointerdown", (e) => this.onPointerDown(e as PointerEvent), options);

    root.addEventListener("click", (e) => this.onClick(e as MouseEvent), options);
  }

  disconnectedCallback() {
    this.hide();

    this.connection?.abort();

    this.connection = null;

    if (this.root && (this.root as any)[OWNER] === this) {
      delete (this.root as any)[OWNER];
    }

    this.root = null;
  }

  // property assigned before the element was upgraded would shadow the setter - reassign it through the setter
  private upgradeProperty(name: "filter" | "pattern" | "joinSelector") {
    if (Object.prototype.hasOwnProperty.call(this, name)) {
      const value = (this as any)[name];

      delete (this as any)[name];

      (this as any)[name] = value;
    }
  }

  private onPointerDown(event: PointerEvent) {
    this.down = { x: event.clientX, y: event.clientY };
  }

  private onClick(event: MouseEvent) {
    const path = event.composedPath();

    if (path.includes(this)) {
      // click inside of the popup
      return;
    }

    this.hide();

    // click inside of a shadow root which has own <link-popup> - leave it to that one
    for (const node of path) {
      if (node === this.root) {
        break;
      }

      const owner = (node as any)[OWNER];

      if (owner && owner !== this) {
        return;
      }
    }

    // CMD/CTRL + click is "open in new tab" (also in ACE editor) - don't get in the way
    if (event.metaKey || event.ctrlKey) {
      return;
    }

    const x = event.clientX;
    const y = event.clientY;

    // end of drag (selecting text with mouse) is not a click on the link
    if (this.down && Math.hypot(x - this.down.x, y - this.down.y) > DRAG) {
      return;
    }

    const selection = document.getSelection();

    if (selection && !selection.isCollapsed && selection.toString().trim() !== "") {
      return;
    }

    const element = path[0];

    if (!(element instanceof Element)) {
      return;
    }

    const anchor =
      path.find(
        (node): node is HTMLAnchorElement => node instanceof HTMLAnchorElement && /^https?:\/\//i.test(node.href)
      ) || null;

    let found: Found | null;

    if (anchor) {
      found = {
        url: anchor.href,
        rect: pickRect(anchor.getClientRects(), x, y) || anchor.getBoundingClientRect(),
      };
    } else {
      found = this.findUrlAt(element, x, y);
    }

    if (!found) {
      return;
    }

    const context: LinkPopupContext = {
      url: found.url,
      element,
      anchor,
      event,
      rect: found.rect,
    };

    const allowed = this._filter ? Boolean(this._filter(context)) : anchor === null;

    if (!allowed) {
      return;
    }

    const notCancelled = element.dispatchEvent(
      new CustomEvent<LinkPopupContext>("link-popup:show", {
        detail: context,
        bubbles: true,
        composed: true,
        cancelable: true,
      })
    );

    if (notCancelled) {
      this.show(found.url, found.rect, x);
    }
  }

  /**
   * Finds url rendered exactly under the pointer:
   *  1. find text node under the pointer
   *  2. join it with neighbour text nodes of the same line/block (up to the first whitespace in both directions)
   *  3. for each url in joined text build Range and check if one of its boxes is under the pointer
   */
  private findUrlAt(element: Element, x: number, y: number): Found | null {
    const range = document.createRange();

    const hit = hitTextNode(element, x, y, range);

    if (!hit) {
      return null;
    }

    const nodes = this.collectRun(hit);

    const text = nodes.map((node) => node.data).join("");

    for (const match of text.matchAll(this._pattern)) {
      const url = trimUrl(match[0]);

      if (!url) {
        continue;
      }

      const start = match.index ?? 0;

      const [startNode, startOffset] = locate(nodes, start, false);
      const [endNode, endOffset] = locate(nodes, start + url.length, true);

      range.setStart(startNode, startOffset);
      range.setEnd(endNode, endOffset);

      const rect = pickRect(range.getClientRects(), x, y);

      if (rect) {
        return { url, rect };
      }
    }

    return null;
  }

  /**
   * Collects text nodes which together form one piece of text around the clicked text node.
   * Url can't contain whitespace, so collecting in each direction stops on the first node with whitespace,
   * on <br> and on the border of the block (or of the element matching joinSelector).
   */
  private collectRun(hit: Text): Text[] {
    const join = this._joinSelector && hit.parentElement ? hit.parentElement.closest(this._joinSelector) : null;

    const block: Node = join || blockOf(hit);

    /**
     * ACE in wrap mode indents continuation of the wrapped line with a text node of non breaking spaces
     * (first child of the visual line). It is not part of the content, so it can't break the url.
     */
    const isWrapIndent = (node: Text) =>
      join !== null && !/\S/.test(node.data) && !node.previousSibling && node.parentElement?.parentElement === join;

    const nodes: Text[] = [hit];

    const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);

    const collect = (step: () => Node | null, add: (node: Text) => void) => {
      walker.currentNode = hit;

      for (let node = step(); node; node = step()) {
        if (node.nodeType === Node.ELEMENT_NODE) {
          if ((node as Element).tagName === "BR") {
            break;
          }

          continue;
        }

        const text = node as Text;

        if (isWrapIndent(text)) {
          continue;
        }

        if (join === null && blockOf(text) !== block) {
          break;
        }

        add(text);

        if (/\s/.test(text.data)) {
          break;
        }
      }
    };

    collect(
      () => walker.previousNode(),
      (node) => nodes.unshift(node)
    );

    collect(
      () => walker.nextNode(),
      (node) => nodes.push(node)
    );

    return nodes;
  }

  /**
   * Shows popup for given url above given box (viewport coordinates), below when there is no space above.
   * Horizontally centered on pointerX (default: center of the box), always kept inside of the viewport.
   * Public - can be used for custom integrations, where url can't be found in the DOM.
   */
  show(url: string, rect: LinkPopupRect, pointerX?: number) {
    this.hide();

    this.url = url;

    this.openEl.setAttribute("href", url);

    const target = this.getAttribute("target");

    if (target) {
      this.openEl.setAttribute("target", target);
    } else {
      this.openEl.removeAttribute("target");
    }

    this.copyEl.textContent = "Copy";

    if (this.usePopover) {
      (this.popup as any).showPopover();
    } else {
      this.popup.hidden = false;
    }

    const width = this.popup.offsetWidth;
    const height = this.popup.offsetHeight;

    const center = typeof pointerX === "number" ? pointerX : (rect.left + rect.right) / 2;

    const maxLeft = document.documentElement.clientWidth - width - MARGIN;

    const left = Math.max(MARGIN, Math.min(center - width / 2, maxLeft));

    let top = rect.top - height - GAP;

    if (top < MARGIN) {
      top = rect.bottom + GAP;
    }

    this.popup.style.left = `${Math.round(left)}px`;
    this.popup.style.top = `${Math.round(top)}px`;

    // popup is positioned once, so anything what moves the content under it just closes it
    this.opened = new AbortController();

    const signal = this.opened.signal;

    const hide = () => this.hide();

    window.addEventListener("scroll", hide, { capture: true, passive: true, signal });
    // ACE editor scrolls without native scroll event
    window.addEventListener("wheel", hide, { capture: true, passive: true, signal });
    window.addEventListener("touchmove", hide, { capture: true, passive: true, signal });
    window.addEventListener("resize", hide, { signal });
    window.addEventListener(
      "keydown",
      (e) => {
        if (e.key === "Escape") {
          this.hide();
        }
      },
      { capture: true, signal }
    );
    // click anywhere outside (instance living in a shadow root doesn't see clicks outside of its root)
    window.addEventListener(
      "click",
      (e) => {
        if (!e.composedPath().includes(this)) {
          this.hide();
        }
      },
      { capture: true, signal }
    );
  }

  hide() {
    clearTimeout(this.timer);

    if (!this.opened) {
      return;
    }

    this.opened.abort();

    this.opened = null;

    if (this.usePopover) {
      try {
        (this.popup as any).hidePopover();
      } catch (e) {
        // already hidden or disconnected
      }
    } else {
      this.popup.hidden = true;
    }
  }

  private async copy() {
    try {
      await writeClipboard(this.url);
    } catch (e) {
      console.error("link-popup: can't copy to clipboard", e);

      return;
    }

    this.copyEl.textContent = "Copied";

    clearTimeout(this.timer);

    this.timer = setTimeout(() => this.hide(), 1000);
  }
}

if (!customElements.get(TAG)) {
  customElements.define(TAG, LinkPopup);
}

/**
 * Returns <link-popup> of the document (creates it at the end of <body> when there is none yet).
 *
 *   linkPopup().filter = ({ url }) => !url.includes("localhost");
 */
export function linkPopup(): LinkPopup {
  let element = document.querySelector(TAG) as LinkPopup | null;

  if (!element) {
    element = document.createElement(TAG) as LinkPopup;

    document.body.appendChild(element);
  }

  return element;
}

export default linkPopup;

// loading the module is enough to have it working on the page
if (document.body) {
  linkPopup();
} else {
  document.addEventListener("DOMContentLoaded", () => linkPopup(), { once: true });
}

declare global {
  interface HTMLElementTagNameMap {
    "link-popup": LinkPopup;
  }
  interface GlobalEventHandlersEventMap {
    "link-popup:show": CustomEvent<LinkPopupContext>;
  }
}
