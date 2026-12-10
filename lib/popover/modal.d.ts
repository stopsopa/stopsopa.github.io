// GENERATED from modal.ts by popover/scripts/transpile.ts - do not edit, edit the .ts file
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
export declare const animations: readonly ["none", "scale", "fade", "slide-up", "slide-down"];
/** where the footer puts its content */
export type ModalButtons = "right" | "left" | "center" | "between";
/** what asked the modal to close */
export type ModalCloseReason = "escape" | "close-button" | "backdrop";
/** the "close" event: cancelable, preventDefault() keeps the modal open */
export type ModalCloseEvent = CustomEvent<{
  reason: ModalCloseReason;
}>;
/**
 * <popover-modal> - see the top of this file. Attributes: open, header, width, backdrop, light-dismiss,
 * close-button, animation, buttons. Property: open. Methods: show, close, toggle, requestClose.
 * Events: close (cancelable, detail.reason), toggle (native).
 */
export declare class ModalElement extends HTMLElement {
  #private;
  static observedAttributes: string[];
  constructor();
  connectedCallback(): void;
  disconnectedCallback(): void;
  attributeChangedCallback(name: string, _old: string | null, value: string | null): void;
  /** is it shown. Setting it shows / closes the modal (the attribute follows) */
  get open(): boolean;
  set open(value: boolean);
  show(): void;
  /** closes without asking: no "close" event */
  close(): void;
  toggle(force?: boolean): void;
  /**
   * what Esc, × and the backdrop do: fires the cancelable "close" event and closes the modal unless a
   * listener called preventDefault(). Returns true when it closed
   */
  requestClose(reason: ModalCloseReason): boolean;
}
declare global {
  interface HTMLElementTagNameMap {
    "popover-modal": ModalElement;
  }
}
