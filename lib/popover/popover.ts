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

const SHOW_DELAY = 300;
const HIDE_DELAY = 500;

const HOVER = "[popovertarget][data-popover-hover]";

function popoverOf(invoker: Element): HTMLElement | null {
  const popover = document.getElementById(invoker.getAttribute("popovertarget") || "");
  return popover && popover.hasAttribute("popover") ? popover : null;
}

const isOpen = (popover: HTMLElement) => popover.matches(":popover-open");

function show(popover: HTMLElement, source: HTMLElement) {
  if (!isOpen(popover)) {
    // source: the element the popover is anchored to (implicit anchor) - the same thing the browser
    // does for <button popovertarget>
    popover.showPopover({ source });
  }
}

function hide(popover: HTMLElement) {
  if (isOpen(popover)) {
    popover.hidePopover();
  }
}

// ─── 1. [popovertarget] on any element ───────────────────────────────────────

/** invoker which is NOT handled by the browser itself and was not pressed inside of its own popover */
function customInvoker(target: EventTarget | null): { invoker: HTMLElement; popover: HTMLElement } | null {
  if (!(target instanceof Element)) return null;
  const invoker = target.closest<HTMLElement>("[popovertarget]");
  if (!invoker || invoker.matches("button, input")) return null;
  const popover = popoverOf(invoker);
  if (!popover || popover.contains(target)) return null;
  return { invoker, popover };
}

function act(invoker: HTMLElement, popover: HTMLElement, wasOpen: boolean) {
  const action = invoker.getAttribute("popovertargetaction") || "toggle";
  if (action === "show" || (action === "toggle" && !wasOpen)) {
    show(popover, invoker);
  } else {
    hide(popover);
  }
}

/**
 * State of the popover at the moment the invoker was pressed. Needed because for the browser our
 * invoker is "outside" of the popover: light dismiss closes popover="auto" on pointerup, BEFORE the
 * click event. Without it "toggle" would see a closed popover and open it again.
 */
let pressed: { invoker: HTMLElement; wasOpen: boolean } | null = null;

function onPointerDown(event: PointerEvent) {
  const found = customInvoker(event.target);
  pressed = found ? { invoker: found.invoker, wasOpen: isOpen(found.popover) } : null;
}

function onClick(event: MouseEvent) {
  const found = customInvoker(event.target);
  if (!found) return;
  const wasOpen = pressed?.invoker === found.invoker ? pressed.wasOpen : isOpen(found.popover);
  pressed = null;
  act(found.invoker, found.popover, wasOpen);
}

function onKeyDown(event: KeyboardEvent) {
  if (event.key !== "Enter" && event.key !== " ") return;
  const found = customInvoker(event.target);
  // only when the invoker itself has focus. <a href> gets "click" from Enter on its own
  if (!found || found.invoker !== event.target || found.invoker.matches("a[href]")) return;
  event.preventDefault();
  act(found.invoker, found.popover, isOpen(found.popover));
}

// ─── 2. [data-popover-hover] ─────────────────────────────────────────────────

type Hover = {
  invoker: HTMLElement;
  showTimer?: ReturnType<typeof setTimeout>;
  hideTimer?: ReturnType<typeof setTimeout>;
};

/** popovers shown (or about to be shown) by hover: popover -> the element it is shown for */
const hovered = new Map<HTMLElement, Hover>();

function delays(invoker: HTMLElement): { show: number; hide: number } {
  const [s, h] = (invoker.getAttribute("data-popover-hover") || "").split(":").map((v) => parseInt(v, 10));
  return { show: s >= 0 ? s : SHOW_DELAY, hide: h >= 0 ? h : HIDE_DELAY };
}

/**
 * the pointer is "inside" while it is over the invoker or the popover, by DOM, not by the screen: a submenu
 * placed inside of its row (or inside of the popover) counts, wherever the top layer shows it. So moving from
 * a row to a row of its submenu, any level deep, never closes the levels above
 */
const inside = (node: EventTarget | null, popover: HTMLElement, { invoker }: Hover) =>
  node instanceof Node && (popover.contains(node) || invoker.contains(node));

/** show the popover of the invoker after its delay */
function scheduleShow(invoker: HTMLElement, popover: HTMLElement) {
  const state = hovered.get(popover);
  if (state?.invoker === invoker && (isOpen(popover) || state.showTimer)) {
    clearTimeout(state.hideTimer);
    return; // shown / on its way
  }
  if (state) {
    clearTimeout(state.showTimer);
    clearTimeout(state.hideTimer); // a popover shared by many invokers: leaving the previous one must not hide it
  }
  const next: Hover = { invoker };
  /**
   * A popover shared by many invokers (one tooltip for all rows of a list) which is already shown for another
   * one: moved to the new invoker AT ONCE, no delay. The delay is for showing something which is not there yet;
   * once it is visible its content usually follows the pointer immediately (the page changes it on mouseenter),
   * so a position which follows 300ms later is a visible jump: new text first, then the box moves.
   * hide + show in the same task: nothing in between is painted.
   */
  if (isOpen(popover) && state?.invoker !== invoker) {
    hide(popover);
    show(popover, invoker);
    hovered.set(popover, next);
    return;
  }
  next.showTimer = setTimeout(() => {
    next.showTimer = undefined;
    if (!invoker.isConnected || !popover.isConnected) return;
    if (isOpen(popover) && state?.invoker !== invoker) hide(popover); // shown for another element: move it
    show(popover, invoker);
  }, delays(invoker).show);
  hovered.set(popover, next);
}

/** hide the popover after the delay of its invoker */
function scheduleHide(popover: HTMLElement, state: Hover) {
  clearTimeout(state.showTimer);
  state.showTimer = undefined;
  clearTimeout(state.hideTimer);
  state.hideTimer = setTimeout(() => {
    if (hovered.get(popover) === state) hovered.delete(popover);
    if (popover.isConnected) hide(popover);
  }, delays(state.invoker).hide);
}

/** moving inside (also into a nested level) is not leaving */
const left = (from: EventTarget | null, to: EventTarget | null, popover: HTMLElement, state: Hover) =>
  inside(from, popover, state) && !inside(to, popover, state);

/** focus given by the keyboard (not by a mouse click) is on the invoker or inside of the popover */
const hasFocus = (popover: HTMLElement, { invoker }: Hover) =>
  invoker.matches(":focus-visible") || popover.matches(":has(:focus-visible)");

const hasMouse = (popover: HTMLElement, { invoker }: Hover) => invoker.matches(":hover") || popover.matches(":hover");

function onMouseOver(event: MouseEvent) {
  // back inside: cancel the hiding
  for (const [popover, state] of hovered) {
    if (inside(event.target, popover, state)) clearTimeout(state.hideTimer);
  }

  // over an invoker (the innermost one): show its popover after the delay
  const invoker = event.target instanceof Element ? event.target.closest<HTMLElement>(HOVER) : null;
  const popover = invoker && popoverOf(invoker);
  if (invoker && popover) scheduleShow(invoker, popover);
}

function onMouseOut(event: MouseEvent) {
  for (const [popover, state] of hovered) {
    if (
      left(event.target, event.relatedTarget, popover, state) &&
      !hasFocus(popover, state) // still focused: stays until the focus leaves too
    )
      scheduleHide(popover, state);
  }
}

// the same for the keyboard: Tab to the invoker shows the popover, Tab away hides it
function onFocusIn(event: FocusEvent) {
  const invoker = event.target;
  if (!(invoker instanceof HTMLElement) || !invoker.matches(HOVER) || !invoker.matches(":focus-visible")) return;
  const popover = popoverOf(invoker);
  // focus given back by the popover which has just been closed (its "Close" button, Esc): do not open it again
  if (!popover || popover.contains(event.relatedTarget as Node | null)) return;
  scheduleShow(invoker, popover);
}

function onFocusOut(event: FocusEvent) {
  for (const [popover, state] of hovered) {
    if (
      left(event.target, event.relatedTarget, popover, state) &&
      !hasMouse(popover, state) // still under the mouse: stays until the mouse leaves too
    )
      scheduleHide(popover, state);
  }
}

// ─── bind once ───────────────────────────────────────────────────────────────

declare global {
  interface Window {
    __popoverBound?: boolean;
  }
}

if (typeof document !== "undefined" && !window.__popoverBound) {
  window.__popoverBound = true;
  document.addEventListener("pointerdown", onPointerDown, true);
  document.addEventListener("click", onClick);
  document.addEventListener("keydown", onKeyDown);
  document.addEventListener("mouseover", onMouseOver);
  document.addEventListener("mouseout", onMouseOut);
  document.addEventListener("focusin", onFocusIn);
  document.addEventListener("focusout", onFocusOut);
}

export {};
