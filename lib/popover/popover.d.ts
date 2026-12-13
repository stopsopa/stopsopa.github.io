// GENERATED from popover.ts by popover/scripts/transpile.ts - do not edit, edit the .ts file
/**
 * popover.ts (popover.js) - optional companion of popover.css.
 *
 * Load it once, there is nothing to call and no class to add:
 *
 *   <link rel="stylesheet" href="popover.css" />
 *   <script type="module" src="popover.js"></script>
 *
 * It extends what the browser does natively with two things, both through event delegation
 * on document (so it works for elements added later, in any framework):
 *
 * 1. [popovertarget] on ANY element
 *    Natively popovertarget works only on <button> and <input>. With this script
 *    <span popovertarget="id">, <td popovertarget="id">, <a popovertarget="id"> ... behave the same:
 *    click toggles the popover (popovertargetaction="show" | "hide" | "toggle" is respected)
 *    and the popover is anchored to the clicked element, so the classes of popover.css work.
 *    Add tabindex="0" to such element and Enter / Space will work too.
 *
 * 2. [data-popover-hover] - show on hover and on keyboard focus, hide on leave / blur
 *    <span popovertarget="id" data-popover-hover>      default delays: 300ms to show, 500ms to hide
 *    A popover shared by many elements and already shown for one of them moves to the next one at once (no
 *    delay between neighbours), the delay to show applies only when it is not visible.
 *    <span popovertarget="id" data-popover-hover="0:1000">        show:hide in milliseconds
 *    <span popovertarget="id" data-popover-hover tabindex="0">    reachable with Tab: shown on focus too
 *    The popover stays open while the mouse is over the element or over the popover itself, and while
 *    the element (or something inside of the popover) has keyboard focus.
 *    Works on any element, <button> included. (Native alternative for <button> and <a>: interestfor)
 *
 * Everything else (light dismiss, Esc, close buttons inside the popover, top layer) is native.
 */
declare global {
  interface Window {
    __popoverBound?: boolean;
  }
}
export {};
