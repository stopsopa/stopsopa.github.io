/**
 * keys - keyboard shortcuts declared in the DOM.
 *
 * An element says which shortcut triggers it: <button data-keybinding="save::mod+s|alt+5">.
 * After activate() the library tracks such elements (MutationObserver) and on keydown "clicks" the one
 * which should get the press. Importing this file does nothing by itself.
 *
 *   import { activate } from "./keys.js";
 *
 *   const deactivate = activate();   // every detected shortcut clicks its element
 *   deactivate();                    // stops everything
 *
 * Two parts:
 *   1. pure functions, no DOM: parseAttr, normaliseShortcut, eventToShortcut, pickTarget, formatShortcutValue,
 *      shortcutWithMod
 *      (unit tests: tests/keys.test.ts)
 *   2. thin DOM glue calling them: activate, formatShortcut (e2e tests: e2e/)
 *
 * No listener is ever bound to a tracked element. Listeners are only on the document (keydown, toggle) and on
 * tracked shadow roots (toggle: this event doesn't leave a shadow root).
 *
 * Design, format of the attribute, API and all decisions: PLAN.md
 */

/** name of the attribute by which elements declare their shortcut */
export const ATTRIBUTE = "data-keybinding";

/** elements which count as an open modal (PLAN.md 4.1) */
export const MODAL_SELECTOR = "dialog:modal, popover-modal:popover-open";

export type Platform = "mac" | "other";

export type ParsedAttr = {
  /** text before the first "::", trimmed. null when there is no "::" */
  prefix: string | null;
  /** normalised, "mod" not resolved yet: that depends on the platform */
  shortcuts: string[];
};

export type KeyEvent = {
  code: string;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  metaKey: boolean;
};

export type DetectContext = {
  event: KeyboardEvent;
  /** the shortcut which matched, normalised */
  shortcut: string;
  /** all elements left after the modal filter, in order of registration */
  candidates: HTMLElement[];
};

export type ElementContext = {
  /** all shortcuts of the element, normalised */
  shortcuts: string[];
};

export type Action = "click" | "focus";

export type ActivateOptions = {
  /** shortcut pressed and element found. Returned string = action to execute, anything else = do nothing */
  onDetect?: (
    el: HTMLElement,
    prefix: string | null,
    attrValue: string,
    ctx: DetectContext,
  ) => Action | null | undefined | void;
  /** element with data-keybinding appeared in the DOM */
  onCreated?: (el: HTMLElement, prefix: string | null, attrValue: string, ctx: ElementContext) => void;
  /** element with data-keybinding left the DOM */
  onRemoved?: (el: HTMLElement, prefix: string | null, attrValue: string, ctx: ElementContext) => void;
  /** shadow roots which autoBindShadowDom can't find, or the only ones to track when it is off */
  roots?: ShadowRoot[];
  /**
   * Finds open shadow roots by itself: existing ones, added later, nested, of components defined later.
   * Not found: closed roots, and attachShadow() called on an element which is already on the page (the browser
   * reports it in no way) - use roots for them. Default true. false: only the document and roots are tracked,
   * nothing searches through added parts of the page.
   */
  autoBindShadowDom?: boolean;
  /** what counts as an open modal */
  modalSelector?: string;
};

// ---------------------------------------------------------------------------------------------------------
// pure functions
// ---------------------------------------------------------------------------------------------------------

// this order is the normalised order
const MODIFIERS = ["mod", "ctrl", "alt", "shift", "meta"];

/** symbol of the key -> event.code (physical position, independent of the keyboard layout) */
const KEY_TO_CODE: Record<string, string> = {
  up: "ArrowUp",
  down: "ArrowDown",
  left: "ArrowLeft",
  right: "ArrowRight",
  home: "Home",
  end: "End",
  pageup: "PageUp",
  pagedown: "PageDown",
  enter: "Enter",
  escape: "Escape",
  tab: "Tab",
  space: "Space",
  backspace: "Backspace",
  delete: "Delete",
  insert: "Insert",
  minus: "Minus",
  equal: "Equal",
  comma: "Comma",
  period: "Period",
  slash: "Slash",
  backslash: "Backslash",
  semicolon: "Semicolon",
  quote: "Quote",
  backquote: "Backquote",
  bracketleft: "BracketLeft",
  bracketright: "BracketRight",
};

for (const letter of "abcdefghijklmnopqrstuvwxyz") {
  KEY_TO_CODE[letter] = `Key${letter.toUpperCase()}`;
}

for (let i = 0; i <= 9; i += 1) {
  KEY_TO_CODE[String(i)] = `Digit${i}`;
}

for (let i = 1; i <= 12; i += 1) {
  KEY_TO_CODE[`f${i}`] = `F${i}`;
}

// Map, not an object: names like "constructor" must not be found
const KEYS = new Map(Object.entries(KEY_TO_CODE));

const CODES = new Map(Object.entries(KEY_TO_CODE).map(([key, code]) => [code, key]));

/** all accepted symbols, in the order they are listed in error messages */
export const SYMBOLS: readonly string[] = ["ctrl", "alt", "shift", "meta", "mod", ...KEYS.keys()];

/** texts for humans, keys missing here are shown in upper case */
const LABELS: Record<string, string> = {
  up: "↑",
  down: "↓",
  left: "←",
  right: "→",
  home: "Home",
  end: "End",
  pageup: "Page Up",
  pagedown: "Page Down",
  enter: "Enter",
  escape: "Esc",
  tab: "Tab",
  space: "Space",
  backspace: "Backspace",
  delete: "Delete",
  insert: "Insert",
  minus: "-",
  equal: "=",
  comma: ",",
  period: ".",
  slash: "/",
  backslash: "\\",
  semicolon: ";",
  quote: "'",
  backquote: "`",
  bracketleft: "[",
  bracketright: "]",
};

const MODIFIER_LABELS: Record<Platform, Record<string, string>> = {
  mac: { ctrl: "⌃", alt: "⌥", shift: "⇧", meta: "⌘" },
  other: { ctrl: "Ctrl", alt: "Alt", shift: "Shift", meta: "Win" },
};

/** modifier which "mod" stands for */
function primaryModifier(platform: Platform): string {
  return platform === "mac" ? "meta" : "ctrl";
}

/** error for the developer. where: what was being parsed */
function invalid(cause: unknown, where: string): Error {
  return new Error(`keys: ${(cause as Error).message} ${where}. Allowed: ${SYMBOLS.join(", ")}`, { cause });
}

/** "Shift + MOD+s" -> "mod+shift+s". Throws only the reason, the caller adds what was being parsed */
function parseShortcut(text: string): string {
  const shortcut = text.trim();

  const modifiers = new Set<string>();

  let key: string | null = null;

  if (shortcut === "") {
    throw new Error("empty shortcut");
  }

  for (const symbol of shortcut.split("+").map((part) => part.trim().toLowerCase())) {
    if (symbol === "") {
      throw new Error(`empty symbol in shortcut "${shortcut}"`);
    }

    if (MODIFIERS.includes(symbol)) {
      if (modifiers.has(symbol)) {
        throw new Error(`repeated modifier "${symbol}" in shortcut "${shortcut}"`);
      }

      modifiers.add(symbol);
    } else if (KEYS.has(symbol)) {
      if (key !== null) {
        throw new Error(`two keys "${key}" and "${symbol}" in shortcut "${shortcut}"`);
      }

      key = symbol;
    } else {
      throw new Error(`unknown symbol "${symbol}"`);
    }
  }

  // mod is one of these two, depending on the platform. Rejected everywhere: otherwise the shortcut would
  // work on the machine of the developer and throw on the other platform
  for (const other of ["ctrl", "meta"]) {
    if (modifiers.has("mod") && modifiers.has(other)) {
      throw new Error(`repeated modifier in shortcut "${shortcut}", "mod" already means "${other}" on some platforms,`);
    }
  }

  if (key === null) {
    throw new Error(`shortcut "${shortcut}" has no key, only modifiers,`);
  }

  return [...MODIFIERS.filter((modifier) => modifiers.has(modifier)), key].join("+");
}

/** normalised shortcut with "mod" -> normalised shortcut of the platform */
function resolveMod(shortcut: string, platform: Platform): string {
  const symbols = shortcut.split("+");

  const resolved = symbols.map((symbol) => (symbol === "mod" ? primaryModifier(platform) : symbol));

  const key = resolved.pop();

  return [...MODIFIERS.filter((modifier) => resolved.includes(modifier)), key].join("+");
}

/**
 * Value of the attribute -> prefix and shortcuts. Throws when it is not valid (PLAN.md 2.4).
 * on: description of the element for the error message, for example <button id="save">
 */
export function parseAttr(value: string, on = ""): ParsedAttr {
  const where = `in ${ATTRIBUTE}="${value}"${on === "" ? "" : ` on ${on}`}`;

  const separator = value.indexOf("::");

  const prefix = separator === -1 ? null : value.slice(0, separator).trim();

  const rest = separator === -1 ? value : value.slice(separator + 2);

  try {
    const shortcuts = rest.split("|").map((text) => parseShortcut(text));

    return { prefix, shortcuts: [...new Set(shortcuts)] };
  } catch (cause) {
    throw invalid(cause, where);
  }
}

/** case, order of modifiers, whitespace, "mod" resolved for the platform */
export function normaliseShortcut(text: string, platform: Platform): string {
  try {
    return resolveMod(parseShortcut(text), platform);
  } catch (cause) {
    throw invalid(cause, `in "${text}"`);
  }
}

/**
 * The other direction: "shift+meta+s" on mac and "ctrl+shift+s" elsewhere -> "mod+shift+s". For tools which write
 * the attribute, like the generator on the homepage. Returned as it is when it can't be written with "mod":
 * no primary modifier, or ctrl and meta together.
 */
export function shortcutWithMod(shortcut: string, platform: Platform): string {
  const symbols = shortcut.split("+");

  if (symbols.includes(primaryModifier(platform)) && !(symbols.includes("ctrl") && symbols.includes("meta"))) {
    return ["mod", ...symbols.filter((symbol) => symbol !== primaryModifier(platform))].join("+");
  }

  return shortcut;
}

/** Pressed keys -> normalised shortcut. null: only modifiers, or a key which is not on the list of symbols */
export function eventToShortcut(event: KeyEvent): string | null {
  const key = CODES.get(event.code);

  if (key === undefined) {
    return null;
  }

  const modifiers: string[] = [];

  if (event.ctrlKey) {
    modifiers.push("ctrl");
  }

  if (event.altKey) {
    modifiers.push("alt");
  }

  if (event.shiftKey) {
    modifiers.push("shift");
  }

  if (event.metaKey) {
    modifiers.push("meta");
  }

  return [...modifiers, key].join("+");
}

/**
 * Which of the elements with the pressed shortcut gets the press (PLAN.md 4.1).
 * candidates: in order of registration. modals: open ones, the topmost is the last.
 * Returned candidates = everything left after the filters, target = the last of them.
 */
export function pickTarget<E, M>(
  candidates: E[],
  deps: { isActionable: (el: E) => boolean; modals: M[]; isInside: (el: E, modal: M) => boolean },
): { target: E | null; candidates: E[] } {
  let left = candidates.filter((el) => deps.isActionable(el));

  if (deps.modals.length > 0) {
    const topmost = deps.modals[deps.modals.length - 1];

    left = left.filter((el) => deps.isInside(el, topmost));
  }

  return { target: left.length > 0 ? left[left.length - 1] : null, candidates: left };
}

/** Value of the attribute -> text for humans: "⌘ S" on macOS, "Ctrl+S" elsewhere. Alternatives joined with "/" */
export function formatShortcutValue(value: string, platform: Platform): string {
  return formatParsed(parseAttr(value), platform);
}

function formatParsed({ shortcuts }: ParsedAttr, platform: Platform): string {
  const texts = shortcuts.map((shortcut) =>
    resolveMod(shortcut, platform)
      .split("+")
      .map((symbol) => MODIFIER_LABELS[platform][symbol] ?? LABELS[symbol] ?? symbol.toUpperCase())
      .join(platform === "mac" ? " " : "+"),
  );

  return [...new Set(texts)].join(" / ");
}

// ---------------------------------------------------------------------------------------------------------
// DOM glue
// ---------------------------------------------------------------------------------------------------------

/** platform of this browser. "other" where there is no navigator (server) */
export function detectPlatform(): Platform {
  if (typeof navigator === "undefined") {
    return "other";
  }

  const { userAgentData, platform } = navigator as Navigator & { userAgentData?: { platform?: string } };

  return /mac|iphone|ipad|ipod/i.test(userAgentData?.platform || platform) ? "mac" : "other";
}

/** <button id="save"> - for error messages */
function describe(el: Element): string {
  return `<${el.tagName.toLowerCase()}${el.id ? ` id="${el.id}"` : ""}>`;
}

/** Shortcut of the element as text for humans, null when it has no data-keybinding. Works without activate() */
export function formatShortcut(el: Element): string | null {
  const value = el.getAttribute(ATTRIBUTE);

  if (value === null) {
    return null;
  }

  return formatParsed(parseAttr(value, describe(el)), detectPlatform());
}

/** the closest element matching the selector, looking also outside of the shadow root the element lives in */
function closestComposed(el: Element, selector: string): Element | null {
  let current: Element | null = el;

  while (current) {
    const found: Element | null = current.closest(selector);

    if (found) {
      return found;
    }

    const root = current.getRootNode();

    current = root instanceof ShadowRoot ? root.host : null;
  }

  return null;
}

/** like container.contains(el), but an element in a shadow root is inside of everything its host is inside of */
function containsComposed(container: Element, el: Element): boolean {
  let current: Element | null = el;

  while (current) {
    if (container.contains(current)) {
      return true;
    }

    const root = current.getRootNode();

    current = root instanceof ShadowRoot ? root.host : null;
  }

  return false;
}

/** can the element be triggered right now (PLAN.md 4.4) */
function isActionable(el: HTMLElement): boolean {
  return (
    !el.matches(":disabled") &&
    el.getAttribute("aria-disabled") !== "true" &&
    closestComposed(el, "[inert]") === null &&
    // checkVisibilityCSS: the older name of visibilityProperty
    el.checkVisibility({ visibilityProperty: true, checkVisibilityCSS: true })
  );
}

/** inputs which take no text, so a key pressed there is not typing */
const NOT_TEXT = ["button", "checkbox", "color", "file", "image", "radio", "range", "reset", "submit"];

/** keys which operate such an input: without modifiers they belong to it */
const OPERATING_KEYS = ["space", "enter", "up", "down", "left", "right", "home", "end", "pageup", "pagedown"];

/** does the pressed key belong to the focused field and not to a shortcut (PLAN.md 4.2) */
function belongsToField(event: KeyboardEvent, shortcut: string, platform: Platform): boolean {
  const hasModifier = event.ctrlKey || event.metaKey || event.altKey;

  // AltGr types characters (ą, @, €). Windows reports it as ctrl + alt, other systems as no modifier of ours.
  // Not on mac: some browsers report plain Option as AltGraph there
  const isAltGr = platform === "other" && event.getModifierState("AltGraph");

  if (isAltGr && !hasModifier) {
    return true;
  }

  // the real target, also inside of an open shadow root
  const target = event.composedPath()[0];

  if (!(target instanceof HTMLElement) || (hasModifier && !isAltGr)) {
    return false;
  }

  if (target instanceof HTMLInputElement && NOT_TEXT.includes(target.type)) {
    return !hasModifier && OPERATING_KEYS.includes(shortcut.split("+").pop()!);
  }

  return target.isContentEditable || target.matches("input, textarea, select");
}

/** the same as a click of the user. SVG elements have no click() */
function click(el: Element) {
  if (el instanceof HTMLElement) {
    el.click();
  } else {
    el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, composed: true, view: window }));
  }
}

type Entry = { prefix: string | null; attrValue: string; shortcuts: string[] };

let isActive = false;

/** starts the library, returns function which stops it (PLAN.md 4.5) */
export function activate(options: ActivateOptions = {}): () => void {
  if (isActive) {
    throw new Error("keys: already active, call the function returned by the previous activate() first");
  }

  const {
    onDetect,
    onCreated,
    onRemoved,
    roots = [],
    autoBindShadowDom = true,
    modalSelector = MODAL_SELECTOR,
  } = options;

  const platform = detectPlatform();

  // document and shadow roots which are on the page right now: given in options and, with autoBindShadowDom, found
  const trackedRoots = new Set<Document | ShadowRoot>();

  // names of custom elements which are on the page, but not defined yet
  const awaitedNames = new Set<string>();

  // what is on the page right now, in order of registration
  const registry = new Map<HTMLElement, Entry>();

  // open modals in order of opening, known from "toggle" events
  let modalStack: Element[] = [];

  let stopped = false;

  function isTracked(el: Element): boolean {
    return el.isConnected && trackedRoots.has(el.getRootNode() as Document | ShadowRoot);
  }

  /** starts tracking of the root. Returns it with everything found inside: shadow roots nested in it */
  function bind(root: Document | ShadowRoot): (Document | ShadowRoot)[] {
    if (trackedRoots.has(root)) {
      return [];
    }

    trackedRoots.add(root);

    observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: [ATTRIBUTE] });

    // toggle doesn't bubble: capture. It doesn't leave a shadow root either: every root needs its own listener
    root.addEventListener("toggle", onToggle, true);

    return [root, ...discover(root)];
  }

  /** the observer can't forget one root, but whatever it still reports from there is not tracked */
  function unbind(root: Document | ShadowRoot) {
    trackedRoots.delete(root);

    root.removeEventListener("toggle", onToggle, true);
  }

  /** is the root on this page, a host can also be moved to the document of an iframe */
  function isPresent(root: Document | ShadowRoot): boolean {
    return root.isConnected && (root === document || root.ownerDocument === document);
  }

  /** autoBindShadowDom: starts tracking of all open shadow roots in node, also nested. Returns the new ones */
  function discover(node: Node): (Document | ShadowRoot)[] {
    if (!autoBindShadowDom || !(node instanceof Element || node instanceof Document || node instanceof ShadowRoot)) {
      return [];
    }

    const found: (Document | ShadowRoot)[] = [];

    for (const el of [...(node instanceof Element ? [node] : []), ...node.querySelectorAll("*")]) {
      if (el.shadowRoot) {
        if (isPresent(el.shadowRoot)) {
          found.push(...bind(el.shadowRoot));
        }
      } else if (el.localName.includes("-") && el.matches(":not(:defined)")) {
        awaitDefinition(el.localName);
      }
    }

    return found;
  }

  /** component defined later gets its shadow root without any mutation of the DOM */
  function awaitDefinition(name: string) {
    if (awaitedNames.has(name)) {
      return;
    }

    awaitedNames.add(name);

    customElements.whenDefined(name).then(
      () => {
        if (stopped) {
          return;
        }

        const touched = new Set<HTMLElement>();

        for (const root of [...trackedRoots]) {
          for (const el of root.querySelectorAll(name)) {
            for (const found of discover(el)) {
              addAll(touched, found);
            }
          }
        }

        reconcile(touched);
      },
      () => {}, // reserved name, like font-face: never a component
    );
  }

  function addAll(touched: Set<HTMLElement>, node: Node) {
    for (const el of findIn(node)) {
      touched.add(el);
    }
  }

  function read(el: HTMLElement): Entry | null {
    const attrValue = el.getAttribute(ATTRIBUTE);

    if (attrValue === null || !isTracked(el)) {
      return null;
    }

    const { prefix, shortcuts } = parseAttr(attrValue, describe(el));

    return {
      prefix,
      attrValue,
      shortcuts: [...new Set(shortcuts.map((shortcut) => resolveMod(shortcut, platform)))],
    };
  }

  function created(el: HTMLElement, entry: Entry) {
    registry.set(el, entry);

    onCreated?.(el, entry.prefix, entry.attrValue, { shortcuts: entry.shortcuts });
  }

  function removed(el: HTMLElement, entry: Entry) {
    registry.delete(el);

    onRemoved?.(el, entry.prefix, entry.attrValue, { shortcuts: entry.shortcuts });
  }

  function* findIn(node: Node): Generator<HTMLElement> {
    if (node instanceof Element && node.hasAttribute(ATTRIBUTE)) {
      yield node as HTMLElement;
    }

    if (node instanceof Element || node instanceof Document || node instanceof DocumentFragment) {
      yield* node.querySelectorAll<HTMLElement>(`[${ATTRIBUTE}]`);
    }
  }

  /**
   * All mutations of one batch together: the final state of the DOM is compared with the registry, so an
   * element which was only moved gives no events.
   */
  function onMutations(records: MutationRecord[]) {
    const touched = new Set<HTMLElement>();

    // only the top node of an added or removed subtree is reported
    for (const record of records) {
      if (record.type === "attributes") {
        touched.add(record.target as HTMLElement);
      }

      for (const node of record.removedNodes) {
        addAll(touched, node);
      }
    }

    // subtrees are searched without entering shadow roots, so a host which is gone is noticed here.
    // Its root is forgotten: when the host comes back, it is bound again like a new one
    for (const root of trackedRoots) {
      if (!isPresent(root)) {
        unbind(root);

        addAll(touched, root);
      }
    }

    for (const record of records) {
      for (const node of record.addedNodes) {
        addAll(touched, node);

        for (const root of discover(node)) {
          addAll(touched, root);
        }
      }
    }

    for (const root of roots) {
      if (isPresent(root)) {
        for (const found of bind(root)) {
          addAll(touched, found);
        }
      }
    }

    reconcile(touched);
  }

  /** brings the registry in line with the DOM. Removals first, also when they were reported later */
  function reconcile(touched: Set<HTMLElement>) {
    // one broken element or callback must not stop the rest of the batch. Lands in the console as uncaught error
    function guarded(run: () => void) {
      if (stopped) {
        return;
      }

      try {
        run();
      } catch (error) {
        reportError(error);
      }
    }

    for (const el of touched) {
      const entry = registry.get(el);

      if (entry && !isTracked(el)) {
        guarded(() => removed(el, entry));
      }
    }

    for (const el of touched) {
      const before = registry.get(el);

      if (before && el.getAttribute(ATTRIBUTE) === before.attrValue) {
        continue;
      }

      if (before) {
        guarded(() => removed(el, before));
      }

      guarded(() => {
        const entry = read(el);

        if (entry) {
          created(el, entry);
        }
      });
    }
  }

  function openModals(): Element[] {
    const open = new Set<Element>();

    for (const root of trackedRoots) {
      for (const el of root.querySelectorAll(modalSelector)) {
        open.add(el);
      }
    }

    // "toggle" is asynchronous: a modal not on the stack yet was opened a moment ago, so it is above the others
    modalStack = [...modalStack.filter((el) => open.delete(el)), ...open];

    return modalStack;
  }

  function onToggle(event: Event) {
    const el = event.target;

    if (el instanceof Element && (event as ToggleEvent).newState === "open" && el.matches(modalSelector)) {
      modalStack = [...modalStack.filter((modal) => modal !== el), el];
    }
  }

  function onKeydown(event: KeyboardEvent) {
    if (event.repeat || event.isComposing) {
      return;
    }

    const shortcut = eventToShortcut(event);

    if (shortcut === null) {
      return;
    }

    if (belongsToField(event, shortcut, platform)) {
      return;
    }

    const matching = [...registry].filter(([, entry]) => entry.shortcuts.includes(shortcut)).map(([el]) => el);

    if (matching.length === 0) {
      return;
    }

    const { target, candidates } = pickTarget(matching, {
      isActionable,
      modals: openModals(),
      isInside: (el, modal) => containsComposed(modal, el),
    });

    if (target === null) {
      return;
    }

    if (candidates.length > 1) {
      console.warn(`keys: ${candidates.length} elements with shortcut "${shortcut}", the last one gets it`, candidates);
    }

    const { prefix, attrValue } = registry.get(target)!;

    const action: unknown = onDetect ? onDetect(target, prefix, attrValue, { event, shortcut, candidates }) : "click";

    if (typeof action !== "string") {
      return;
    }

    if (action === "click") {
      event.preventDefault();

      click(target);
    } else if (action === "focus") {
      event.preventDefault();

      target.focus();
    } else {
      throw new Error(`keys: onDetect returned unknown action "${action}". Allowed: "click", "focus"`);
    }
  }

  const observer = new MutationObserver(onMutations);

  function deactivate() {
    // called again after another activate(): must not switch off the new one
    if (stopped) {
      return;
    }

    stopped = true;

    isActive = false;

    observer.disconnect();

    document.removeEventListener("keydown", onKeydown);

    for (const root of [...trackedRoots]) {
      unbind(root);
    }

    registry.clear();
  }

  isActive = true;

  try {
    const found: [HTMLElement, Entry][] = [];

    for (const root of [document, ...roots]) {
      if (isPresent(root)) {
        bind(root);
      }
    }

    // throws when modalSelector is not valid. Modals already open go to the stack
    openModals();

    // everything validated before the first callback
    for (const root of trackedRoots) {
      for (const el of findIn(root)) {
        const entry = read(el);

        if (entry) {
          found.push([el, entry]);
        }
      }
    }

    document.addEventListener("keydown", onKeydown);

    // the whole registry first: callbacks may change the DOM, the observer compares it with a complete registry
    for (const [el, entry] of found) {
      registry.set(el, entry);
    }

    for (const [el, entry] of found) {
      onCreated?.(el, entry.prefix, entry.attrValue, { shortcuts: entry.shortcuts });
    }
  } catch (error) {
    deactivate();

    throw error;
  }

  return deactivate;
}
