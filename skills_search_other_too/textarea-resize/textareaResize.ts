import { addCss, removeCss } from "./addCss.js";

/**
 * Don't forget to import both
 *
 * import '../components/textareaResize.css';
 * import '../components/textareaResize';
 *
 * To take exclusive control (don't allow user to resize textarea himself) add
 *   resize: none;
 */

let count = 0;
let handleInput: ((e: Event) => void) | null = null;
let observer: MutationObserver | null = null;
let resizeObserver: ResizeObserver | null = null;

let originalValueDescriptor: PropertyDescriptor | undefined;

const th = (msg: string) => new Error(`TextareaResize.ts error: ${msg}`);

/**
 * Measuring needs "height: auto" for a moment: a long textarea collapses to its minimal height, everything which
 * scrolls around it (modal, any overflow container, the window) gets shorter and the browser clamps its scroll
 * position. The height comes back right after, the scroll position doesn't - the page jumps up while typing
 * at the bottom of a long textarea.
 *
 * So: remember scroll of every scrolled parent before measuring, put it back after the final height is applied.
 * All in the same task - nothing of it is painted.
 *
 *   const restore = rememberScroll(textarea);
 *   ... collapse, measure, apply height ...
 *   restore();
 *
 * Parents are walked also through shadow DOM (slot -> shadow tree -> host): the scrolling element of a web
 * component (e.g. body of a modal) lives in its shadow root, not among parentElement-s of the textarea.
 */
function rememberScroll(target: Element) {
  const list: { element: Element; top: number; left: number }[] = [];

  let node: Node | null = target;

  while (node) {
    if (node instanceof Element && (node.scrollTop !== 0 || node.scrollLeft !== 0)) {
      list.push({ element: node, top: node.scrollTop, left: node.scrollLeft });
    }

    if (node instanceof Element && node.assignedSlot) {
      node = node.assignedSlot;
    } else if (node instanceof ShadowRoot) {
      node = node.host;
    } else {
      node = node.parentNode;
    }
  }

  const x = window.scrollX;

  const y = window.scrollY;

  return () => {
    // behavior "instant": with css "scroll-behavior: smooth" on a parent a plain assignment would animate the way back
    list.forEach(({ element, top, left }) => {
      if (element.scrollTop !== top || element.scrollLeft !== left) {
        element.scrollTo({ top, left, behavior: "instant" });
      }
    });

    if (window.scrollX !== x || window.scrollY !== y) {
      window.scrollTo({ top: y, left: x, behavior: "instant" });
    }
  };
}

/**
 * What has to be added to scrollHeight to get the css "height" under which the whole content is visible (px).
 * scrollHeight is only the content with its padding. Two things can take a part of the box away from it:
 *
 * 1. a horizontal scrollbar. A textarea which doesn't wrap its lines (white-space: pre / nowrap + overflow-x:
 *    auto | scroll) gets one when a line is longer than the textarea. Where scrollbars are classic (always visible,
 *    taking space: Windows, Linux, macOS with "Show scroll bars: always" or with a mouse connected) it is drawn
 *    INSIDE of the box, over its bottom - a textarea exactly scrollHeight high has its last line covered by it.
 *    Detected from the geometry, no guessing from css: offsetHeight (whole box) - clientHeight (box without
 *    borders and without the horizontal scrollbar) - borders = what the scrollbar takes. Overlay scrollbars (drawn
 *    over the content, taking no space) and no scrollbar at all give 0.
 *
 * 2. borders, with "box-sizing: border-box": css height is then the height with the borders, so they come off
 *    the room for the content (2px of the last line cut with the usual 1px border).
 *
 * A textarea which is not displayed gives 0. To be called while the textarea is at "height: auto" (any height
 * works: neither of the two depends on it).
 */
function extraHeight(target: HTMLTextAreaElement) {
  const style = getComputedStyle(target);

  const borders = (parseFloat(style.borderTopWidth) || 0) + (parseFloat(style.borderBottomWidth) || 0);

  // not displayed: no geometry, nothing to add
  if (target.offsetHeight === 0) {
    return 0;
  }

  const scrollbar = Math.max(0, Math.round(target.offsetHeight - target.clientHeight - borders));

  return scrollbar + (style.boxSizing === "border-box" ? Math.round(borders) : 0);
}

function resizeTextarea(target: HTMLTextAreaElement, mode: "update" | "delete") {
  if (target.matches("textarea[data-textareaautoresize]")) {
    const id = target.getAttribute("data-textareaautoresize");

    if (typeof id !== "string" || !id.trim()) {
      console.error(
        `textarea[data-textareaautoresize] should have non-empty data-textareaautoresize attribute, target:`,
        target
      );
      return;
    }

    {
      const selector = `textarea[data-textareaautoresize="${id}"]`;
      const list = Array.from(document.querySelectorAll(selector));

      if (list.length > 1) {
        throw th(`There should be just one ${selector} but there are ${list.length}`);
      }
    }

    // console.log("triggered", target, mode, log);

    if (mode === "update") {
      /**
       * Measure and apply in the same task (no requestAnimationFrame, no opacity: 0).
       * Reading scrollHeight forces synchronous reflow, so browser never paints
       * the intermediate "height: auto" state - no blinking while typing.
       */
      const restoreScroll = rememberScroll(target);

      addCss(`textarea[data-textareaautoresize="${id}"]{overflow-y: hidden;resize: none;height: auto;}`, {
        id,
      });

      // content + what the horizontal scrollbar and (border-box) the borders take from the box, see the function
      const height = target.scrollHeight + extraHeight(target);

      addCss(`textarea[data-textareaautoresize="${id}"]{overflow-y: hidden;resize: none;height:${height}px;}`, {
        id,
      });

      restoreScroll();

      return;
    }

    removeCss({ id });
  }
}

/**
 * `textarea.value = "..."` from js has to measure the textarea again: the "value" setter of
 * HTMLTextAreaElement.prototype is replaced with one which calls the original and then measures.
 * Only the prototype is touched - never an element.
 *
 * WHEN it is installed matters, and that is why it is done at once when this module is imported (bottom of the
 * file) and not together with the listeners on DOMContentLoaded: code which keeps a reference to the setter it
 * found on the prototype calls that one forever. Frameworks do it for a controlled textarea (React: "value
 * tracking" on mount), so a textarea created BEFORE the patch is never measured on a value set by the framework -
 * e.g. a form inside of a modal which is rendered once on start and filled later (fetch -> setState): the loaded
 * text stayed in a textarea with the height of the empty one. The prototype needs no DOM, so there is nothing to
 * wait for.
 *
 * So: IMPORT THIS MODULE BEFORE THE APP RENDERS (the first import of the entry file). Imported later, textareas
 * created before it are resized only by typing and by ResizeObserver.
 *
 * Safe to call many times: installed once, until tearDownListener() puts the original setter back.
 */
function patchValueSetter() {
  if (originalValueDescriptor || typeof HTMLTextAreaElement === "undefined") {
    return;
  }

  const descriptor = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value");

  if (!descriptor?.get || !descriptor?.set) {
    return;
  }

  originalValueDescriptor = descriptor;

  const originalGet = descriptor.get;
  const originalSet = descriptor.set;

  Object.defineProperty(HTMLTextAreaElement.prototype, "value", {
    configurable: descriptor.configurable,
    enumerable: descriptor.enumerable,

    get() {
      return originalGet.call(this);
    },

    set(value: string) {
      originalSet.call(this, value);

      resizeTextarea(this, "update");
    },
  });
}

function handleAddedNode(node: Node) {
  if (!(node instanceof Element)) {
    return;
  }

  if (node instanceof HTMLTextAreaElement) {
    resizeTextarea(node, "update");
    resizeObserver?.observe(node);
  }

  node.querySelectorAll<HTMLTextAreaElement>("textarea").forEach((textarea) => {
    resizeTextarea(textarea, "update");
    resizeObserver?.observe(textarea);
  });
}

function handleRemovedNode(node: Node) {
  if (!(node instanceof Element)) {
    return;
  }

  if (node instanceof HTMLTextAreaElement) {
    resizeTextarea(node, "delete");
    resizeObserver?.unobserve(node);
  }

  node.querySelectorAll<HTMLTextAreaElement>("textarea").forEach((textarea) => {
    resizeTextarea(textarea, "delete");
    resizeObserver?.unobserve(textarea);
  });
}

function initListener() {
  if (count === 0) {
    handleInput = (e: Event) => {
      const target = e.target;

      if (target instanceof HTMLTextAreaElement) {
        resizeTextarea(target, "update");
      }
    };

    document.addEventListener("input", handleInput);

    observer = new MutationObserver((mutations) => {
      mutations.forEach((mutation) => {
        mutation.addedNodes.forEach(handleAddedNode);
        mutation.removedNodes.forEach(handleRemovedNode);

        if (
          mutation.type === "attributes" &&
          mutation.attributeName === "width" &&
          mutation.target instanceof HTMLTextAreaElement
        ) {
          resizeTextarea(mutation.target, "update");
        }
      });
    });

    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["width"],
    });

    resizeObserver = new ResizeObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.target instanceof HTMLTextAreaElement) {
          resizeTextarea(entry.target, "update");
        }
      });
    });

    // textareas which are already in the DOM: rendered before this library was initialised
    document.querySelectorAll<HTMLTextAreaElement>("textarea[data-textareaautoresize]").forEach((textarea) => {
      resizeObserver?.observe(textarea);
    });

    // normally already done when this module was imported, see patchValueSetter()
    patchValueSetter();
  }

  count++;
}

function tearDownListener() {
  if (count > 0) {
    count--;

    if (count === 0) {
      if (handleInput !== null) {
        document.removeEventListener("input", handleInput);
        handleInput = null;
      }

      if (observer !== null) {
        observer.disconnect();
        observer = null;
      }

      if (resizeObserver !== null) {
        resizeObserver.disconnect();
        resizeObserver = null;
      }

      if (originalValueDescriptor) {
        Object.defineProperty(HTMLTextAreaElement.prototype, "value", originalValueDescriptor);

        originalValueDescriptor = undefined;
      }
    }
  }
}

// Auto-initialize if in browser
if (typeof window !== "undefined" && typeof document !== "undefined") {
  // at once, also while the document is still loading: has to be there before anything creates a textarea
  patchValueSetter();

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initListener);
  } else {
    initListener();
  }
}

// Named exports
export { initListener as initTextareaAutoResize, tearDownListener as tearDownTextareaAutoResize };

// Default export
export default {
  initTextareaAutoResize: initListener,
  tearDownTextareaAutoResize: tearDownListener,
};
