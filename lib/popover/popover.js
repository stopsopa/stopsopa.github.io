/**
 * =================
 * Transpiled with transpile.ts, see transpile.ignore
 * =================
 */
const SHOW_DELAY = 300;
const HIDE_DELAY = 500;
const HOVER = "[popovertarget][data-popover-hover]";
function popoverOf(invoker) {
  const popover = document.getElementById(invoker.getAttribute("popovertarget") || "");
  return popover && popover.hasAttribute("popover") ? popover : null;
}
const isOpen = (popover) => popover.matches(":popover-open");
function show(popover, source) {
  if (!isOpen(popover)) {
    popover.showPopover({ source });
  }
}
function hide(popover) {
  if (isOpen(popover)) {
    popover.hidePopover();
  }
}
function customInvoker(target) {
  if (!(target instanceof Element)) return null;
  const invoker = target.closest("[popovertarget]");
  if (!invoker || invoker.matches("button, input")) return null;
  const popover = popoverOf(invoker);
  if (!popover || popover.contains(target)) return null;
  return { invoker, popover };
}
function act(invoker, popover, wasOpen) {
  const action = invoker.getAttribute("popovertargetaction") || "toggle";
  if (action === "show" || action === "toggle" && !wasOpen) {
    show(popover, invoker);
  } else {
    hide(popover);
  }
}
let pressed = null;
function onPointerDown(event) {
  const found = customInvoker(event.target);
  pressed = found ? { invoker: found.invoker, wasOpen: isOpen(found.popover) } : null;
}
function onClick(event) {
  const found = customInvoker(event.target);
  if (!found) return;
  const wasOpen = pressed?.invoker === found.invoker ? pressed.wasOpen : isOpen(found.popover);
  pressed = null;
  act(found.invoker, found.popover, wasOpen);
}
function onKeyDown(event) {
  if (event.key !== "Enter" && event.key !== " ") return;
  const found = customInvoker(event.target);
  if (!found || found.invoker !== event.target || found.invoker.matches("a[href]")) return;
  event.preventDefault();
  act(found.invoker, found.popover, isOpen(found.popover));
}
const hovered = /* @__PURE__ */ new Map();
function delays(invoker) {
  const [s, h] = (invoker.getAttribute("data-popover-hover") || "").split(":").map((v) => parseInt(v, 10));
  return { show: s >= 0 ? s : SHOW_DELAY, hide: h >= 0 ? h : HIDE_DELAY };
}
const inside = (node, popover, { invoker }) => node instanceof Node && (popover.contains(node) || invoker.contains(node));
function scheduleShow(invoker, popover) {
  const state = hovered.get(popover);
  if (state?.invoker === invoker && (isOpen(popover) || state.showTimer)) {
    clearTimeout(state.hideTimer);
    return;
  }
  if (state) {
    clearTimeout(state.showTimer);
    clearTimeout(state.hideTimer);
  }
  const next = { invoker };
  if (isOpen(popover) && state?.invoker !== invoker) {
    hide(popover);
    show(popover, invoker);
    hovered.set(popover, next);
    return;
  }
  next.showTimer = setTimeout(() => {
    next.showTimer = void 0;
    if (!invoker.isConnected || !popover.isConnected) return;
    if (isOpen(popover) && state?.invoker !== invoker) hide(popover);
    show(popover, invoker);
  }, delays(invoker).show);
  hovered.set(popover, next);
}
function scheduleHide(popover, state) {
  clearTimeout(state.showTimer);
  state.showTimer = void 0;
  clearTimeout(state.hideTimer);
  state.hideTimer = setTimeout(() => {
    if (hovered.get(popover) === state) hovered.delete(popover);
    if (popover.isConnected) hide(popover);
  }, delays(state.invoker).hide);
}
const left = (from, to, popover, state) => inside(from, popover, state) && !inside(to, popover, state);
const hasFocus = (popover, { invoker }) => invoker.matches(":focus-visible") || popover.matches(":has(:focus-visible)");
const hasMouse = (popover, { invoker }) => invoker.matches(":hover") || popover.matches(":hover");
function onMouseOver(event) {
  for (const [popover2, state] of hovered) {
    if (inside(event.target, popover2, state)) clearTimeout(state.hideTimer);
  }
  const invoker = event.target instanceof Element ? event.target.closest(HOVER) : null;
  const popover = invoker && popoverOf(invoker);
  if (invoker && popover) scheduleShow(invoker, popover);
}
function onMouseOut(event) {
  for (const [popover, state] of hovered) {
    if (left(event.target, event.relatedTarget, popover, state) && !hasFocus(popover, state))
      scheduleHide(popover, state);
  }
}
function onFocusIn(event) {
  const invoker = event.target;
  if (!(invoker instanceof HTMLElement) || !invoker.matches(HOVER) || !invoker.matches(":focus-visible")) return;
  const popover = popoverOf(invoker);
  if (!popover || popover.contains(event.relatedTarget)) return;
  scheduleShow(invoker, popover);
}
function onFocusOut(event) {
  for (const [popover, state] of hovered) {
    if (left(event.target, event.relatedTarget, popover, state) && !hasMouse(popover, state))
      scheduleHide(popover, state);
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
