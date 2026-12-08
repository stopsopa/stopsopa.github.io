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
 *  6. the url the popup belongs to is highlighted with a box (box-shadow) for as long as the popup is visible.
 *     The box is an element of this component drawn over the url (top layer, pointer-events: none),
 *     so also here nothing is changed in the DOM of the page. Style it with link-popup::part(highlight)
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
 *   // hover: filter is called also when mouse rests over the url (eventType: "click" | "hover").
 *   // Without filter there is no popup on hover. Popup shown on hover hides itself when mouse leaves.
 *   linkPopup().filter = ({ eventType, anchor }) => {
 *     if (eventType === "hover") {
 *       return anchor === null; // show on hover for plain text urls
 *     }
 *     return false; // nothing on click
 *   };
 *
 *   linkPopup().show("https://example.com", element.getBoundingClientRect()); // show manually
 *   linkPopup().hide();
 *
 *   link-popup::part(highlight) { box-shadow: 0 0 0 2px red; }  // css: look of the box around the url
 *   link-popup::part(highlight) { display: none; }              // css: no box at all
 *
 *   <link-popup target="_blank"></link-popup> // "Open link" opens new tab
 *
 * Inside other web components: see README.md next to this file.
 */

export type LinkPopupRect = { left: number; top: number; right: number; bottom: number };

// "click" - url was clicked, "hover" - mouse rests over the url
export type LinkPopupEventType = "click" | "hover";

export type LinkPopupContext = {
  // what triggered the search for url
  eventType: LinkPopupEventType;
  // url found under the pointer (or href of clicked <a>)
  url: string;
  // deepest clicked element (also inside open shadow roots)
  element: Element;
  // clicked real <a href="http..."> or null when url was found in plain text
  anchor: HTMLAnchorElement | null;
  // original event: click (call event.preventDefault() to stop navigation of <a>) or pointermove for "hover"
  event: MouseEvent;
  // box of the clicked url (viewport coordinates)
  rect: LinkPopupRect;
};

export type LinkPopupFilter = (context: LinkPopupContext) => boolean;

// rect - box under the pointer, highlight - all boxes of the url (one per line of text, only the visible part)
type Found = { url: string; rect: LinkPopupRect; highlight: LinkPopupRect[] };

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
// how much the box highlighting the url is bigger than the text of the url: [horizontally, vertically]
const HIGHLIGHT_PAD = [2, 1];

// ms - how long mouse has to rest over the url to count as "hover"
const HOVER_DELAY = 150;
// ms - how long popup shown on hover stays after mouse left the url and the popup
const HOVER_HIDE_DELAY = 250;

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
/* layer over the whole viewport for boxes highlighting the url, transparent for the mouse */
.highlights {
  position: fixed;
  inset: 0;
  width: auto;
  height: auto;
  margin: 0;
  border: 0;
  padding: 0;
  overflow: visible;
  background: transparent;
  pointer-events: none;
  z-index: 2147483646;
}
.highlight {
  position: absolute;
  box-sizing: border-box;
  border-radius: 3px;
  box-shadow: 0 0 0 2px rgb(26 115 232 / 90%);
}
`;

const HTML = `
<style>${CSS}</style>
<div class="highlights" aria-hidden="true" hidden></div>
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
 * Boxes of the text between two positions in the list of text nodes.
 * Asked node by node on purpose: Range spanning many nodes returns also boxes of whole elements
 * it contains (e.g. full width of a line of ACE editor), and these are not the text of the url.
 */
function textRects(
  nodes: Text[],
  startNode: Text,
  startOffset: number,
  endNode: Text,
  endOffset: number,
  range: Range
): LinkPopupRect[] {
  const rects: LinkPopupRect[] = [];

  let inside = false;

  for (const node of nodes) {
    if (node === startNode) {
      inside = true;
    }

    if (inside) {
      range.setStart(node, node === startNode ? startOffset : 0);
      range.setEnd(node, node === endNode ? endOffset : node.data.length);

      rects.push(...Array.from(range.getClientRects()));
    }

    if (node === endNode) {
      break;
    }
  }

  return rects;
}

/**
 * Joins boxes lying in the same line of text into one box.
 * Url split into many <span>s has many boxes - highlighted should be the url, not each piece of it.
 * Url wrapped to many lines ends with one box per line.
 */
function mergeLines(rects: ArrayLike<LinkPopupRect>): LinkPopupRect[] {
  const lines: LinkPopupRect[] = [];

  for (const rect of Array.from(rects)) {
    const height = rect.bottom - rect.top;

    if (rect.right - rect.left <= 0 || height <= 0) {
      continue;
    }

    // the same line = boxes overlap vertically by more than half of the lower one
    const line = lines.find((l) => {
      const overlap = Math.min(l.bottom, rect.bottom) - Math.max(l.top, rect.top);

      return overlap > Math.min(l.bottom - l.top, height) / 2;
    });

    if (line) {
      line.left = Math.min(line.left, rect.left);
      line.top = Math.min(line.top, rect.top);
      line.right = Math.max(line.right, rect.right);
      line.bottom = Math.max(line.bottom, rect.bottom);
    } else {
      lines.push({ left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom });
    }
  }

  return lines;
}

/**
 * Cuts boxes to what is really visible: part of the url can be scrolled out of an ancestor
 * with "overflow: hidden | auto | scroll" (long line in <pre> or in ACE editor). Boxes highlighting the url
 * are drawn in the top layer, where nothing clips them, so without this they would stick out of that ancestor.
 */
function clipRects(rects: LinkPopupRect[], from: Node): LinkPopupRect[] {
  let result = rects;

  let current: Node | null = from;

  while (current && result.length > 0) {
    // overflow of <body> and <html> belongs to the viewport
    if (current instanceof Element && current !== document.body && current !== document.documentElement) {
      const style = getComputedStyle(current);

      const clipX = style.overflowX !== "visible";
      const clipY = style.overflowY !== "visible";

      // overflow doesn't apply to inline elements
      if ((clipX || clipY) && style.display !== "inline" && style.display !== "contents") {
        const box = current.getBoundingClientRect();

        const left = box.left + current.clientLeft;
        const top = box.top + current.clientTop;
        const right = left + current.clientWidth;
        const bottom = top + current.clientHeight;

        result = result
          .map((rect) => ({
            left: clipX ? Math.max(rect.left, left) : rect.left,
            top: clipY ? Math.max(rect.top, top) : rect.top,
            right: clipX ? Math.min(rect.right, right) : rect.right,
            bottom: clipY ? Math.min(rect.bottom, bottom) : rect.bottom,
          }))
          .filter((rect) => rect.right > rect.left && rect.bottom > rect.top);
      }

      // ancestors of fixed element don't clip it
      if (style.position === "fixed") {
        break;
      }
    }

    // up the tree as it is rendered: through <slot> and out of the shadow root
    current = (current as Element).assignedSlot || current.parentNode || (current as ShadowRoot).host || null;
  }

  return result;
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
  private highlights: HTMLElement;
  private copyEl: HTMLElement;
  private openEl: HTMLAnchorElement;
  private usePopover: boolean;

  private root: Document | ShadowRoot | null = null;
  private connection: AbortController | null = null;
  private opened: AbortController | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private down: { x: number; y: number } | null = null;
  private url = "";
  // what opened the popup and the box of the url it belongs to
  private mode: LinkPopupEventType = "click";
  private rect: LinkPopupRect | null = null;
  private hoverTimer: ReturnType<typeof setTimeout> | undefined;
  private leaveTimer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    super();

    const shadow = this.attachShadow({ mode: "open" });

    shadow.innerHTML = HTML;

    this.popup = shadow.querySelector(".popup") as HTMLElement;
    this.highlights = shadow.querySelector(".highlights") as HTMLElement;
    this.copyEl = shadow.querySelector(".copy") as HTMLElement;
    this.openEl = shadow.querySelector(".open") as HTMLAnchorElement;

    // native popover renders in the top layer - above everything, no z-index needed.
    // Old browsers: fallback to [hidden] + position: fixed + big z-index
    this.usePopover = typeof (this.popup as any).showPopover === "function";

    if (this.usePopover) {
      this.popup.setAttribute("popover", "manual");
      this.popup.removeAttribute("hidden");

      this.highlights.setAttribute("popover", "manual");
      this.highlights.removeAttribute("hidden");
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
   *
   * It is called also when mouse rests over the url - then context.eventType is "hover" (otherwise "click").
   * Not defined (null): no popup on hover (and no search for urls on mouse move at all).
   * Popup shown on hover hides automatically when mouse leaves the url and the popup.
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

    root.addEventListener("pointermove", (e) => this.onPointerMove(e as PointerEvent), { ...options, passive: true });
  }

  disconnectedCallback() {
    this.hide();

    clearTimeout(this.hoverTimer);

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

  /**
   * "hover" = mouse rests for HOVER_DELAY over the same place. Searching for url on every mouse move
   * would be expensive, and popups jumping out while the mouse just travels over the page would be annoying.
   */
  private onPointerMove(event: PointerEvent) {
    clearTimeout(this.hoverTimer);

    // without filter there is no popup on hover - nothing to search for.
    // Only real mouse can hover, and moving with pressed button is drag (selecting text)
    if (!this._filter || event.pointerType !== "mouse" || event.buttons !== 0) {
      return;
    }

    // composedPath() is available only during dispatch of the event - keep it for later
    const path = event.composedPath();

    this.hoverTimer = setTimeout(() => this.detect(event, path, "hover"), HOVER_DELAY);
  }

  // true when point is over the url the opened popup belongs to (pad - extra px around)
  private isOverUrl(x: number, y: number, pad: number = TOLERANCE): boolean {
    const rect = this.rect;

    return (
      rect !== null && x >= rect.left - pad && x <= rect.right + pad && y >= rect.top - pad && y <= rect.bottom + pad
    );
  }

  private onClick(event: MouseEvent) {
    const path = event.composedPath();

    if (path.includes(this)) {
      // click inside of the popup
      return;
    }

    const x = event.clientX;
    const y = event.clientY;

    // popup shown on hover stays when its own url is clicked
    if (!(this.mode === "hover" && this.isOverUrl(x, y))) {
      this.hide();
    }

    // CMD/CTRL + click is "open in new tab" (also in ACE editor) - don't get in the way
    if (event.metaKey || event.ctrlKey) {
      return;
    }

    // end of drag (selecting text with mouse) is not a click on the link
    if (this.down && Math.hypot(x - this.down.x, y - this.down.y) > DRAG) {
      return;
    }

    this.detect(event, path, "click");
  }

  /**
   * Common part for click and hover: find url under the pointer, ask filter, dispatch event, show popup.
   */
  private detect(event: MouseEvent, path: EventTarget[], eventType: LinkPopupEventType) {
    if (path.includes(this)) {
      // pointer over the popup
      return;
    }

    // event inside of a shadow root which has own <link-popup> - leave it to that one
    for (const node of path) {
      if (node === this.root) {
        break;
      }

      const owner = (node as any)[OWNER];

      if (owner && owner !== this) {
        return;
      }
    }

    const x = event.clientX;
    const y = event.clientY;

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
        highlight: clipRects(mergeLines(anchor.getClientRects()), anchor),
      };
    } else {
      found = this.findUrlAt(element, x, y);
    }

    if (!found) {
      return;
    }

    // mouse still over the url which already has its popup - nothing to do
    if (eventType === "hover" && this.opened && this.url === found.url && this.isOverUrl(x, y)) {
      return;
    }

    const context: LinkPopupContext = {
      eventType,
      url: found.url,
      element,
      anchor,
      event,
      rect: found.rect,
    };

    // default (no filter): show on click for plain text urls, never on hover
    const allowed = this._filter ? Boolean(this._filter(context)) : eventType === "click" && anchor === null;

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
      this.show(found.url, found.rect, x, eventType, found.highlight);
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
        const rects = textRects(nodes, startNode, startOffset, endNode, endOffset, range);

        return { url, rect, highlight: clipRects(mergeLines(rects), startNode) };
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
   *
   * eventType "click" (default): popup stays until click outside, scroll, Escape ...
   * eventType "hover": additionally popup hides itself when mouse leaves the box and the popup.
   *
   * highlight: boxes (viewport coordinates) to highlight for as long as popup is visible, default: the given box.
   * Url wrapped to many lines has one box per line. Empty array - nothing is highlighted.
   */
  show(
    url: string,
    rect: LinkPopupRect,
    pointerX?: number,
    eventType: LinkPopupEventType = "click",
    highlight: LinkPopupRect[] = [rect]
  ) {
    this.hide();

    this.url = url;
    this.rect = rect;
    this.mode = eventType;

    this.openEl.setAttribute("href", url);

    const target = this.getAttribute("target");

    if (target) {
      this.openEl.setAttribute("target", target);
    } else {
      this.openEl.removeAttribute("target");
    }

    this.copyEl.textContent = "Copy";

    const [padX, padY] = HIGHLIGHT_PAD;

    this.highlights.replaceChildren(
      ...highlight.map((box) => {
        const element = document.createElement("div");

        element.className = "highlight";
        element.setAttribute("part", "highlight");

        element.style.left = `${box.left - padX}px`;
        element.style.top = `${box.top - padY}px`;
        element.style.width = `${box.right - box.left + 2 * padX}px`;
        element.style.height = `${box.bottom - box.top + 2 * padY}px`;

        return element;
      })
    );

    // order matters: shown later = higher in the top layer, popup has to be above the boxes
    if (this.usePopover) {
      (this.highlights as any).showPopover();
      (this.popup as any).showPopover();
    } else {
      this.highlights.hidden = false;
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
        const onOwnUrl = this.mode === "hover" && this.isOverUrl(e.clientX, e.clientY);

        if (!e.composedPath().includes(this) && !onOwnUrl) {
          this.hide();
        }
      },
      { capture: true, signal }
    );

    /**
     * Automatic hide of popup shown on hover: mouse has to stay over the url, over the popup
     * or in the gap between them. After leaving, there is HOVER_HIDE_DELAY to come back.
     */
    if (eventType === "hover") {
      window.addEventListener(
        "pointermove",
        (e) => {
          const inside = e.composedPath().includes(this) || this.isOverUrl(e.clientX, e.clientY, GAP + 2);

          if (inside) {
            clearTimeout(this.leaveTimer);

            this.leaveTimer = undefined;
          } else if (this.leaveTimer === undefined) {
            this.leaveTimer = setTimeout(() => this.hide(), HOVER_HIDE_DELAY);
          }
        },
        { capture: true, passive: true, signal }
      );
    }
  }

  hide() {
    clearTimeout(this.timer);

    clearTimeout(this.leaveTimer);

    this.leaveTimer = undefined;

    if (!this.opened) {
      return;
    }

    this.opened.abort();

    this.opened = null;

    this.rect = null;

    for (const element of [this.popup, this.highlights]) {
      if (this.usePopover) {
        try {
          (element as any).hidePopover();
        } catch (e) {
          // already hidden or disconnected
        }
      } else {
        element.hidden = true;
      }
    }

    this.highlights.replaceChildren();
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
