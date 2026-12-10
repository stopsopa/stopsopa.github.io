/**
 * modal.ts (modal.js) - <popover-modal>: a modal dialog built on the Popover API. One file, no stylesheet:
 * the look lives in the shadow DOM of the element, so the css of the page does not get in and the css of the
 * modal does not get out. React: PopoverModal.tsx next to this file (a thin wrapper of this element).
 *
 *   <script type="module" src="modal.js"></script>
 *
 *   <button popovertarget="confirm">Delete</button>
 *
 *   <popover-modal id="confirm" header="Delete the file?" width="400px">
 *     <p>This can not be undone.</p>
 *     <button slot="footer" popovertarget="confirm" popovertargetaction="hide">Cancel</button>
 *     <button slot="footer" id="yes">Delete</button>
 *   </popover-modal>
 *
 * The element is a popover (popover="manual", set by itself), so everything of the Popover API works on it:
 * popovertarget buttons open / close it with no JavaScript, showPopover() / hidePopover(), the toggle and
 * beforetoggle events, :popover-open, and the top layer puts it above the page with no z-index.
 *
 * Attributes (a flag: present or "true" = on, "false" = off):
 *   open                  shown. Set / remove it, or use the property .open, show(), close(), toggle()
 *   header="text"         title as text. Markup: <span slot="header">. Neither: no header bar
 *   width="500px"         any css length: 400px, 90%, 60rem (a bare number is px). Default 500px.
 *                         Never wider than the window: --modal-margin (24px) is kept on every side
 *   backdrop="false"      no dimmed + blurred layer: the page behind stays usable. Default: on, the page is blocked
 *   light-dismiss         a click on the backdrop closes the modal. Default: off
 *   close-button="false"  no × in the header. Default: on
 *   animation="scale"     entry and exit: none (default), scale, fade, slide-up, slide-down
 *   buttons="right"       where the footer puts its content: right (default), left, center, between
 *
 * Position: horizontally centered, vertically its center is on the line at 1/3 of the window height (not
 * 1/2). A taller dialog moves up to --modal-margin from the top and grows down to the same margin from the
 * bottom, never past the window: then only its content scrolls, header and footer stay.
 *
 * Slots: header (instead of the attribute), footer (any buttons / text), the rest is the content. The content
 * scrolls when it is taller than the window, the header and the footer stay in place.
 *
 * Closing: Esc (only the modal opened last), ×, the backdrop (with light-dismiss) fire a cancelable event
 * "close" with detail.reason "escape" | "close-button" | "backdrop". preventDefault() keeps the modal open.
 * close(), a popovertargetaction="hide" button and hidePopover() close it without asking. After any change
 * of the state: the native "toggle" event (event.newState "open" | "closed").
 *
 * Keyboard: with the backdrop on, focus moves into the modal when it opens ([autofocus] inside, or the
 * dialog), Tab stays inside of it, and focus returns where it was when it closes.
 *
 * Look: the dialog of the Google Cloud console (white, round corners, Google Sans title, no lines, deep
 * shadow). From the outside: custom properties on the element or any parent (--modal-background,
 * --modal-color, --modal-title-color, --modal-font, --modal-title-font, --modal-border (lines around and
 * between the parts, none by default), --modal-radius, --modal-shadow, --modal-padding, --modal-width,
 * --modal-margin, --modal-backdrop, --modal-blur, --modal-duration) and parts:
 * popover-modal::part(dialog | header | close | body | footer | backdrop) { ... }
 * Buttons are yours. With gcp-css (https://github.com/stopsopa/gcp-css): class="gcp-css" on the modal,
 * class="secondary" on a button for the text-only look of the console.
 *
 * Before modal.js is loaded the element is unknown to the browser and would show its content in the page:
 * popover-modal:not(:defined) { display: none } in the css of the page prevents that.
 *
 * It blocks the clicks (backdrop) and keeps Tab inside, but the page behind is not inert for assistive
 * technology the way <dialog>.showModal() makes it.
 */

export type ModalAnimation = "none" | "scale" | "fade" | "slide-up" | "slide-down";

export const animations = ["none", "scale", "fade", "slide-up", "slide-down"] as const;

/** where the footer puts its content */
export type ModalButtons = "right" | "left" | "center" | "between";

/** what asked the modal to close */
export type ModalCloseReason = "escape" | "close-button" | "backdrop";

/** the "close" event: cancelable, preventDefault() keeps the modal open */
export type ModalCloseEvent = CustomEvent<{ reason: ModalCloseReason }>;

const css = `
:host {
  /* no animation by default: the attribute animation turns one on */
  --_duration: 0s;
  --_scale: 1;
  --_translate: 0 0;
  /* !important: a rule of the page for [popover] must not break the layout of the modal */
  position: fixed !important;
  inset: 0 !important;
  width: auto !important;
  height: auto !important;
  max-width: none !important;
  max-height: none !important;
  margin: 0 !important;
  padding: 0 !important;
  border: 0 !important;
  background: none !important;
  overflow: visible !important;
  /* the element covers the window, only the backdrop and the dialog catch the pointer */
  pointer-events: none !important;
  /* here, not under :popover-open: the exit is animated when the element is not "open" anymore.
     3 equal rows, the dialog sits in the first two: its center is at 1/3 of the window height, not 1/2.
     minmax(0, ...): a tall dialog must not stretch the rows */
  grid-template-rows: repeat(3, minmax(0, 1fr)) !important;
  justify-items: center !important;
  transition:
    display var(--_duration) allow-discrete,
    overlay var(--_duration) allow-discrete;
}
:host(:popover-open) {
  display: grid !important;
}
:host(:not(:popover-open)) {
  display: none !important;
}
:host(:is([animation="scale"], [animation="fade"], [animation="slide-up"], [animation="slide-down"])) {
  --_duration: var(--modal-duration, 0.25s);
}
:host([animation="scale"]) {
  --_scale: 0.9;
}
:host([animation="slide-up"]) {
  --_translate: 0 48px;
}
:host([animation="slide-down"]) {
  --_translate: 0 -48px;
}
@media (prefers-reduced-motion: reduce) {
  :host {
    --_scale: 1 !important;
    --_translate: 0 0 !important;
  }
}

.backdrop {
  position: absolute;
  inset: 0;
  background: var(--modal-backdrop, rgb(0 0 0 / 0.32));
  backdrop-filter: blur(var(--modal-blur, 3px));
  opacity: 0;
  transition: opacity var(--_duration);
}
:host(:popover-open) .backdrop {
  opacity: 1;
  pointer-events: auto;
}
:host([backdrop="false"]) .backdrop {
  display: none;
}

.dialog {
  position: relative;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  /* centered in the top 2/3 of the window = its center on the line at 1/3 of the height.
     safe: when it does not fit there it sticks to the top margin and grows down, never past the window */
  grid-row: 1 / span 2;
  align-self: safe center;
  margin-block: var(--modal-margin, 24px);
  width: var(--modal-width, 500px);
  max-width: calc(100% - 2 * var(--modal-margin, 24px));
  /* the grid area is 2/3 of the window: 150% of it = the whole window height */
  max-height: calc(150% - 2 * var(--modal-margin, 24px));
  border: 1px solid var(--modal-border, transparent);
  border-radius: var(--modal-radius, 8px);
  background: var(--modal-background, #fff);
  color: var(--modal-color, #3c4043);
  font: var(--modal-font, 400 14px/20px Roboto, "Helvetica Neue", Arial, sans-serif);
  box-shadow: var(
    --modal-shadow,
    0 11px 15px -7px rgb(0 0 0 / 0.2),
    0 24px 38px 3px rgb(0 0 0 / 0.14),
    0 9px 46px 8px rgb(0 0 0 / 0.12)
  );
  overflow: hidden;
  outline: none;
  text-align: start;
  pointer-events: auto;
  /* closed, and where the exit ends */
  opacity: 0;
  scale: var(--_scale);
  translate: var(--_translate);
  transition:
    opacity var(--_duration),
    scale var(--_duration),
    translate var(--_duration);
}
:host(:popover-open) .dialog {
  opacity: 1;
  scale: 1;
  translate: 0 0;
}
/* where the entry starts from */
@starting-style {
  :host(:popover-open) .backdrop {
    opacity: 0;
  }
  :host(:popover-open) .dialog {
    opacity: 0;
    scale: var(--_scale);
    translate: var(--_translate);
  }
}

.header {
  flex: none;
  display: flex;
  align-items: flex-start;
  gap: 12px;
  padding: 16px 16px 8px 24px;
  border-bottom: 1px solid var(--modal-border, transparent);
  color: var(--modal-title-color, var(--modal-color, #202124));
  font: var(--modal-title-font, 400 20px/28px "Google Sans", Roboto, "Helvetica Neue", Arial, sans-serif);
}
/* long titles wrap, the × keeps its place */
.title {
  flex: 1 1 auto;
  min-width: 0;
  padding: 2px 0;
  overflow-wrap: anywhere;
}
.close {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  margin: 0;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: none;
  color: var(--modal-color, #5f6368);
  cursor: pointer;
}
.close:hover {
  background: color-mix(in srgb, currentColor 10%, transparent);
}
.close:focus-visible {
  outline: 2px solid #1a73e8;
  outline-offset: 1px;
}

/* the only part which scrolls */
.body {
  flex: 1 1 auto;
  min-height: 0;
  overflow: auto;
  overscroll-behavior: contain;
  padding: var(--modal-padding, 8px 24px 16px);
}
/* no header bar: the content starts where the title would */
.header[hidden] + .body {
  padding-top: 24px;
}

.footer {
  flex: none;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  padding: 8px 16px 12px;
  border-top: 1px solid var(--modal-border, transparent);
}
:host([buttons="left"]) .footer {
  justify-content: flex-start;
}
:host([buttons="center"]) .footer {
  justify-content: center;
}
:host([buttons="between"]) .footer {
  justify-content: space-between;
}

[hidden] {
  display: none !important;
}
`;

// Material icon "close" (Apache License 2.0)
const template = `
<div class="backdrop" part="backdrop"></div>
<div class="dialog" part="dialog" role="dialog" tabindex="-1">
  <header class="header" part="header" hidden>
    <div class="title" id="title"><slot name="header"></slot></div>
    <button class="close" part="close" type="button" aria-label="Close">
      <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="currentColor"><path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/></svg>
    </button>
  </header>
  <div class="body" part="body"><slot></slot></div>
  <footer class="footer" part="footer" hidden><slot name="footer"></slot></footer>
</div>
`;

const focusable =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"]), [contenteditable]:not([contenteditable="false"])';

// one stylesheet for all modals of the page
let sheet: CSSStyleSheet | undefined;

// open modals, the one opened last at the end: Esc closes only that one
const stack: ModalElement[] = [];

/**
 * <popover-modal> - see the top of this file. Attributes: open, header, width, backdrop, light-dismiss,
 * close-button, animation, buttons. Property: open. Methods: show, close, toggle, requestClose.
 * Events: close (cancelable, detail.reason), toggle (native).
 */
export class ModalElement extends HTMLElement {
  static observedAttributes = ["open", "header", "width", "backdrop", "close-button"];

  #root: ShadowRoot;
  #dialog: HTMLElement;
  #header: HTMLElement;
  #footer: HTMLElement;
  #close: HTMLElement;
  #headerSlot: HTMLSlotElement;
  #footerSlot: HTMLSlotElement;
  /** what had focus before the modal opened */
  #previous: HTMLElement | null = null;

  constructor() {
    super();
    this.#root = this.attachShadow({ mode: "open" });
    if (!sheet) {
      sheet = new CSSStyleSheet();
      sheet.replaceSync(css);
    }
    this.#root.adoptedStyleSheets = [sheet];
    this.#root.innerHTML = template;

    const get = <T extends HTMLElement>(selector: string) => this.#root.querySelector<T>(selector)!;
    this.#dialog = get(".dialog");
    this.#header = get(".header");
    this.#footer = get(".footer");
    this.#close = get(".close");
    this.#headerSlot = get<HTMLSlotElement>('slot[name="header"]');
    this.#footerSlot = get<HTMLSlotElement>('slot[name="footer"]');

    this.#headerSlot.addEventListener("slotchange", () => this.#layout());
    this.#footerSlot.addEventListener("slotchange", () => this.#layout());

    this.#close.addEventListener("click", () => this.requestClose("close-button"));

    const backdrop = get(".backdrop");
    backdrop.addEventListener("click", () => {
      if (this.#flag("light-dismiss", false)) this.requestClose("backdrop");
    });
    // the page behind does not scroll while the pointer is over the backdrop
    const block = (event: Event) => event.preventDefault();
    backdrop.addEventListener("wheel", block, { passive: false });
    backdrop.addEventListener("touchmove", block, { passive: false });

    this.addEventListener("beforetoggle", (event) => {
      if ((event as ToggleEvent).newState === "open") {
        this.#previous = deepActiveElement();
      }
    });
    this.addEventListener("toggle", () => this.#toggled());
    this.addEventListener("keydown", (event) => this.#trap(event));
  }

  connectedCallback() {
    this.popover = "manual";
    this.#layout();
    this.#sync();
  }

  disconnectedCallback() {
    // a removed popover is closed by the browser with no event. The attribute stays: connected again, it opens
    const index = stack.indexOf(this);
    if (index >= 0) stack.splice(index, 1);
  }

  attributeChangedCallback(name: string, _old: string | null, value: string | null) {
    if (name === "open") {
      if (this.isConnected) this.#sync();
      return;
    }
    if (name === "width") {
      this.#dialog.style.width = "";
      if (value) {
        this.#dialog.style.width = /^\d+(\.\d+)?$/.test(value.trim()) ? `${value.trim()}px` : value;
      }
      return;
    }
    if (name === "header") {
      // fallback content of the slot: shown when nothing is slotted
      this.#headerSlot.textContent = value || "";
    }
    this.#layout();
  }

  /** is it shown. Setting it shows / closes the modal (the attribute follows) */
  get open(): boolean {
    return this.matches(":popover-open");
  }

  set open(value: boolean) {
    this.toggleAttribute("open", Boolean(value));
  }

  show(): void {
    this.open = true;
  }

  /** closes without asking: no "close" event */
  close(): void {
    this.open = false;
  }

  toggle(force?: boolean): void {
    this.open = force ?? !this.open;
  }

  /**
   * what Esc, × and the backdrop do: fires the cancelable "close" event and closes the modal unless a
   * listener called preventDefault(). Returns true when it closed
   */
  requestClose(reason: ModalCloseReason): boolean {
    const event: ModalCloseEvent = new CustomEvent("close", {
      detail: { reason },
      cancelable: true,
    });
    if (!this.dispatchEvent(event)) return false;
    this.close();
    return true;
  }

  /** a flag attribute: absent = the default, "false" = off, anything else = on */
  #flag(name: string, fallback: boolean): boolean {
    const value = this.getAttribute(name);
    return value === null ? fallback : value !== "false";
  }

  /** the attribute open -> the popover */
  #sync() {
    const want = this.hasAttribute("open");
    if (want === this.open) return;
    if (want) {
      this.showPopover();
      // a beforetoggle listener refused to open it
      if (!this.open) this.removeAttribute("open");
    } else {
      this.hidePopover();
    }
  }

  /** the popover -> the attribute open, the stack of Esc, focus. Whatever changed it: us, an invoker, script */
  #toggled() {
    const open = this.open;
    this.toggleAttribute("open", open);
    const index = stack.indexOf(this);
    if (open && index < 0) {
      stack.push(this);
      if (this.#flag("backdrop", true) && !this.#hasFocus()) {
        this.#dialog.focus();
      }
    }
    if (!open && index >= 0) {
      stack.splice(index, 1);
      const previous = this.#previous;
      this.#previous = null;
      // only when focus was left in the modal: the user may be already somewhere else
      if (previous?.isConnected && (this.#hasFocus() || document.activeElement === document.body)) {
        previous.focus();
      }
    }
  }

  #hasFocus(): boolean {
    return (
      this.#root.activeElement !== null ||
      (document.activeElement !== null && this !== document.activeElement && this.contains(document.activeElement))
    );
  }

  /** header and footer are rendered only when they have content */
  #layout() {
    const header = this.hasAttribute("header") || this.#headerSlot.assignedNodes().length > 0;
    this.#header.hidden = !header;
    this.#close.hidden = !this.#flag("close-button", true);
    this.#footer.hidden = this.#footerSlot.assignedNodes().length === 0;

    const blocking = this.#flag("backdrop", true);
    this.#dialog.setAttribute("aria-modal", String(blocking));
    if (header) this.#dialog.setAttribute("aria-labelledby", "title");
    else this.#dialog.removeAttribute("aria-labelledby");
  }

  /** focusable elements in the order of the screen: header, ×, content, footer */
  #focusable(): HTMLElement[] {
    const slotted = (slot: string) =>
      [...this.children]
        .filter((child) => (child.getAttribute("slot") || "") === slot)
        .flatMap((child) => [child, ...child.querySelectorAll<HTMLElement>(focusable)])
        .filter(
          (element): element is HTMLElement =>
            element instanceof HTMLElement && element.matches(focusable) && element.checkVisibility()
        );
    return [
      ...slotted("header"),
      ...(this.#header.hidden || this.#close.hidden ? [] : [this.#close]),
      ...slotted(""),
      ...slotted("footer"),
    ];
  }

  /** Tab does not leave a modal which blocks the page */
  #trap(event: KeyboardEvent) {
    if (event.key !== "Tab" || !this.open || !this.#flag("backdrop", true)) {
      return;
    }
    const items = this.#focusable();
    if (items.length === 0) {
      event.preventDefault();
      this.#dialog.focus();
      return;
    }
    const active = this.#root.activeElement ?? document.activeElement;
    const first = items[0];
    const last = items[items.length - 1];
    if (event.shiftKey ? active === first || active === this.#dialog : active === last) {
      event.preventDefault();
      (event.shiftKey ? last : first).focus();
    }
  }
}

/** the focused element, also inside of shadow roots */
function deepActiveElement(): HTMLElement | null {
  let active = document.activeElement;
  while (active?.shadowRoot?.activeElement) {
    active = active.shadowRoot.activeElement;
  }
  return active instanceof HTMLElement ? active : null;
}

if (!customElements.get("popover-modal")) {
  customElements.define("popover-modal", ModalElement);

  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) {
      return;
    }
    const top = stack[stack.length - 1];
    if (!top) return;
    // a dropdown / tooltip open inside of the modal takes this Esc: the browser closes it
    if (top.querySelector(':popover-open:not([popover="manual"])')) return;
    top.requestClose("escape");
  });
}

declare global {
  interface HTMLElementTagNameMap {
    "popover-modal": ModalElement;
  }
}
