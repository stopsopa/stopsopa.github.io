/**
 * =================
 * Transpiled with transpile.ts, see transpile.ignore
 * =================
 */
const animations = ["none", "scale", "fade", "slide-up", "slide-down"];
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
/* long titles wrap, the \xD7 keeps its place */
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
const focusable = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"]), [contenteditable]:not([contenteditable="false"])';
let sheet;
const stack = [];
class ModalElement extends HTMLElement {
  static observedAttributes = ["open", "header", "width", "backdrop", "close-button"];
  #root;
  #dialog;
  #header;
  #footer;
  #close;
  #headerSlot;
  #footerSlot;
  /** what had focus before the modal opened */
  #previous = null;
  constructor() {
    super();
    this.#root = this.attachShadow({ mode: "open" });
    if (!sheet) {
      sheet = new CSSStyleSheet();
      sheet.replaceSync(css);
    }
    this.#root.adoptedStyleSheets = [sheet];
    this.#root.innerHTML = template;
    const get = (selector) => this.#root.querySelector(selector);
    this.#dialog = get(".dialog");
    this.#header = get(".header");
    this.#footer = get(".footer");
    this.#close = get(".close");
    this.#headerSlot = get('slot[name="header"]');
    this.#footerSlot = get('slot[name="footer"]');
    this.#headerSlot.addEventListener("slotchange", () => this.#layout());
    this.#footerSlot.addEventListener("slotchange", () => this.#layout());
    this.#close.addEventListener("click", () => this.requestClose("close-button"));
    const backdrop = get(".backdrop");
    backdrop.addEventListener("click", () => {
      if (this.#flag("light-dismiss", false)) this.requestClose("backdrop");
    });
    const block = (event) => event.preventDefault();
    backdrop.addEventListener("wheel", block, { passive: false });
    backdrop.addEventListener("touchmove", block, { passive: false });
    this.addEventListener("beforetoggle", (event) => {
      if (event.newState === "open") {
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
    const index = stack.indexOf(this);
    if (index >= 0) stack.splice(index, 1);
  }
  attributeChangedCallback(name, _old, value) {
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
      this.#headerSlot.textContent = value || "";
    }
    this.#layout();
  }
  /** is it shown. Setting it shows / closes the modal (the attribute follows) */
  get open() {
    return this.matches(":popover-open");
  }
  set open(value) {
    this.toggleAttribute("open", Boolean(value));
  }
  show() {
    this.open = true;
  }
  /** closes without asking: no "close" event */
  close() {
    this.open = false;
  }
  toggle(force) {
    this.open = force ?? !this.open;
  }
  /**
   * what Esc, × and the backdrop do: fires the cancelable "close" event and closes the modal unless a
   * listener called preventDefault(). Returns true when it closed
   */
  requestClose(reason) {
    const event = new CustomEvent("close", {
      detail: { reason },
      cancelable: true
    });
    if (!this.dispatchEvent(event)) return false;
    this.close();
    return true;
  }
  /** a flag attribute: absent = the default, "false" = off, anything else = on */
  #flag(name, fallback) {
    const value = this.getAttribute(name);
    return value === null ? fallback : value !== "false";
  }
  /** the attribute open -> the popover */
  #sync() {
    const want = this.hasAttribute("open");
    if (want === this.open) return;
    if (want) {
      this.showPopover();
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
      if (previous?.isConnected && (this.#hasFocus() || document.activeElement === document.body)) {
        previous.focus();
      }
    }
  }
  #hasFocus() {
    return this.#root.activeElement !== null || document.activeElement !== null && this !== document.activeElement && this.contains(document.activeElement);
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
  #focusable() {
    const slotted = (slot) => [...this.children].filter((child) => (child.getAttribute("slot") || "") === slot).flatMap((child) => [child, ...child.querySelectorAll(focusable)]).filter(
      (element) => element instanceof HTMLElement && element.matches(focusable) && element.checkVisibility()
    );
    return [
      ...slotted("header"),
      ...this.#header.hidden || this.#close.hidden ? [] : [this.#close],
      ...slotted(""),
      ...slotted("footer")
    ];
  }
  /** Tab does not leave a modal which blocks the page */
  #trap(event) {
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
function deepActiveElement() {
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
    if (top.querySelector(':popover-open:not([popover="manual"])')) return;
    top.requestClose("escape");
  });
}
export {
  ModalElement,
  animations
};
