import { extractSearchParams, stringifySearchParams } from "./queryParams.ts";

import type {
  CtxArg,
  ParamUpdates,
  QueryLocation,
  QueryParams,
  ReadableURLSearchParams,
  ReadonlyValues,
} from "./queryParams.ts";

/**
 * Browser binding: the url of the page is the state. Used directly by pages without a framework,
 * and by the React hook (react/useQueryParams.ts) which is a thin layer over it.
 *
 * const qp = createQueryParams({ text: { default: "", key: "t", encode: (v) => v, decode: (v) => v } });
 * const store = createLocationStore(qp);
 *
 * store.getParams().text;                       // read
 * store.setParam("text", "abc");                // write -> ?t=abc (history.replaceState)
 * store.setParams({ text: "abc" });             // many keys, one url change
 *                                               // (a new history entry only for params with history: "push")
 * const off = store.subscribe((params) => {});  // called when governed part of the url changes
 * store.remove();                               // removes all keys of this store from the url
 *
 * Nothing is copied: every read decodes the current url, every write starts from the current url.
 */

const EVENT = "queryparams:change";

const hasWindow = () => typeof window !== "undefined";

/**
 * The url the state is read from: the address bar, or - for the moment between a change being
 * refused by the browser and written later - the url which is waiting to be written
 * (see "A write refused by the browser" below).
 */
const effective = (): { pathname: string; search: string; hash: string; href: string } => {
  if (!hasWindow()) {
    return { pathname: "", search: "", hash: "", href: "" };
  }
  return waitingUrl === null ? window.location : new URL(waitingUrl, window.location.href);
};

const currentSearch = () => effective().search;

/**
 * Tells all stores and onLocationChange() listeners that the url might have changed.
 * Needed only after changing the url with something which is not this library (history.pushState of
 * a router) in a browser without the Navigation API - see onLocationChange().
 */
export function notify(): void {
  window.dispatchEvent(new Event(EVENT));
}

/**
 * Writes query string of the current url (path and hash stay) without reloading the page
 * and notifies all stores and onLocationChange() listeners.
 *
 * history: "replace" (default) replaces the current entry of the history of the browser,
 *          "push" adds a new one, so the back button returns to the url from before the call.
 *
 * Never throws. Returns false when the browser refused the change (see onWriteRefused() below).
 */
export function navigate(search: string | URLSearchParams, history: "replace" | "push" = "replace"): boolean {
  // string is taken as it is, any URLSearchParams (also a plain one) is written readable: : , / not percent encoded
  const query = (typeof search === "string" ? search : stringifySearchParams(search)).replace(/^\?/, "");
  return writeUrl(window.location.pathname + (query ? `?${query}` : "") + window.location.hash, history);
}

/**
 * Calls listener after every change of the url, once per change:
 *   - navigate() / notify() from this module
 *   - browser back / forward (popstate)
 *   - any other change (history.pushState / replaceState called by a router or other code) in
 *     browsers with the Navigation API. Elsewhere such code has to call notify() after its change.
 * Returns function which removes the listener.
 */
export function onLocationChange(listener: () => void): () => void {
  if (!hasWindow()) {
    return () => {};
  }

  let last = effective().href;

  // one change of the url can arrive through more than one of the events below
  const once = () => {
    if (effective().href === last) {
      return;
    }
    last = effective().href;
    listener();
  };

  const navigation = (window as { navigation?: EventTarget }).navigation;

  window.addEventListener(EVENT, once);
  window.addEventListener("popstate", once);
  window.addEventListener("hashchange", once);
  navigation?.addEventListener("currententrychange", once);

  return () => {
    window.removeEventListener(EVENT, once);
    window.removeEventListener("popstate", once);
    window.removeEventListener("hashchange", once);
    navigation?.removeEventListener("currententrychange", once);
  };
}

// ─── A write refused by the browser ──────────────────────────────────────────

const refusedListeners = new Set<(error: unknown, url: string) => void>();

let refusedWarned = false;

/**
 * Browsers limit how often the url may be changed. Safari (and every browser on iPhone / iPad)
 * allows 100 calls of history.replaceState() / pushState() in 10 seconds and throws a SecurityError
 * for every call above that, until the 10 seconds have passed.
 *
 * The library catches that error: a refused write does not break the page. What happens to the change:
 *   - of a param defined with fastChanging: true: kept and written later, nothing is lost (see below),
 *   - of any other param: lost. The url keeps its previous value, and so does everything reading the state.
 * It is reached by changes which come faster than 10 per second for a while: a key held down,
 * a slider / drag / scroll bound to a param, setParam() in a loop. Not by normal typing.
 *
 * Listener is called for every refused write (to count them, to show a message, to report).
 * Returns function which removes the listener.
 */
export function onWriteRefused(listener: (error: unknown, url: string) => void): () => void {
  refusedListeners.add(listener);
  return () => refusedListeners.delete(listener);
}

/**
 * A change of a fastChanging param which the browser refused is kept here until it can be written.
 *
 *   waitingUrl      the url which should be in the address bar but is not yet. While it is set,
 *                   everything reads the state from it (effective() on the top of this file), so
 *                   nothing is lost and a field bound to the state keeps showing what was typed.
 *   retry           once a second the library tries to write it.
 *   holdUntil       after a refusal the browser keeps refusing for a while. Until this time
 *                   changes of fastChanging params are not even tried one by one: they replace
 *                   waitingUrl (the last one wins) and are written by the retry.
 *
 * A waiting value is DROPPED, not written, when it could land in the wrong place - it is better
 * not to update the url than to update it wrongly:
 *   - the address bar changed in the meantime by anything else: back / forward, a router, other code
 *     (checked on those events and once more right before writing),
 *   - the store which asked for it is not used any more (its component was unmounted, destroy()).
 * The state then is what the address bar says.
 *
 * None of this exists until a browser refuses a change: in a browser which never refuses, every
 * change is written at once, exactly as for a param without fastChanging.
 */
const RETRY_EVERY = 1000;
const HOLD_AFTER_REFUSAL = 10000;

let waitingUrl: string | null = null;
let waitingSince = ""; // address bar at the time the waiting started
let holdUntil = 0;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
const waitingOwners = new Set<unknown>();

/** true while a change is kept by the library and not yet in the address bar */
export function isWaitingToWrite(): boolean {
  return waitingUrl !== null;
}

const addressBarChangedByOthers = () => {
  if (waitingUrl !== null && window.location.href !== waitingSince) {
    dropWaiting();
  }
};

function watchAddressBar(on: boolean) {
  const navigation = (window as { navigation?: EventTarget }).navigation;
  const method = on ? "addEventListener" : "removeEventListener";
  window[method]("popstate", addressBarChangedByOthers);
  window[method]("hashchange", addressBarChangedByOthers);
  navigation?.[method]("currententrychange", addressBarChangedByOthers);
}

function stopWaiting() {
  waitingUrl = null;
  waitingOwners.clear();
  if (retryTimer !== null) {
    clearTimeout(retryTimer);
    retryTimer = null;
  }
  watchAddressBar(false);
}

/** forget the waiting change: the state is again what the address bar says */
function dropWaiting() {
  if (waitingUrl === null) {
    return;
  }
  stopWaiting();
  notify();
}

function startWaiting(url: string, owner: unknown) {
  if (waitingUrl === null) {
    waitingSince = window.location.href;
    watchAddressBar(true);
  }
  waitingUrl = url;
  if (owner !== undefined) {
    waitingOwners.add(owner);
  }
  if (retryTimer === null) {
    retryTimer = setTimeout(retry, RETRY_EVERY);
  }
  notify(); // everything reads the waiting value now
}

function retry() {
  retryTimer = null;
  if (waitingUrl === null) {
    return;
  }
  if (window.location.href !== waitingSince) {
    dropWaiting(); // somebody else changed the address bar: our value does not belong there any more
    return;
  }
  if (attempt(waitingUrl, "replace")) {
    stopWaiting(); // written: the address bar is the state again, nothing changes for the readers
  } else {
    retryTimer = setTimeout(retry, RETRY_EVERY);
  }
}

/** owner (a store) is not used any more: what waits for it is dropped */
function releaseWaiting(owner: unknown) {
  if (waitingOwners.has(owner)) {
    dropWaiting();
  }
}

/** one call of the history api. false: the browser refused */
function attempt(url: string, history: "replace" | "push"): boolean {
  try {
    if (history === "push") {
      window.history.pushState(window.history.state, "", url);
    } else {
      window.history.replaceState(window.history.state, "", url);
    }
    return true;
  } catch (error) {
    holdUntil = Date.now() + HOLD_AFTER_REFUSAL;
    refusedListeners.forEach((listener) => listener(error, url));
    if (!refusedWarned) {
      refusedWarned = true; // once per page, not once per keystroke
      console.warn(
        "queryparams: the browser refused to change the url (too many changes in a short time?). " +
          "Changes of params defined with fastChanging: true are kept and written later, other changes are lost " +
          "until the browser accepts again. See onWriteRefused() in core/locationStore.ts.",
        error,
      );
    }
    return false;
  }
}

/**
 * true: written, or kept to be written later (the state has the new value either way).
 * false: the browser refused and the change is lost - nothing changed, nobody is notified.
 */
function writeUrl(
  url: string,
  history: "replace" | "push",
  options: { hold?: boolean; owner?: unknown } = {},
): boolean {
  if (waitingUrl !== null && window.location.href !== waitingSince) {
    stopWaiting(); // the address bar was changed by somebody else: what waited is gone
  }

  // may this change be kept when it can't be written? yes for fastChanging params, and for anything
  // while something already waits (this url was computed from the waiting one and contains it)
  const mayWait = options.hold === true || waitingUrl !== null;

  // the browser refused a moment ago: don't ask for every single change, the retry will write the last one
  if (history === "replace" && mayWait && Date.now() < holdUntil) {
    startWaiting(url, options.owner);
    return true;
  }

  if (attempt(url, history)) {
    if (waitingUrl !== null) {
      stopWaiting(); // this write contained what was waiting
    }
    notify();
    return true;
  }

  if (mayWait) {
    startWaiting(url, options.owner);
    return true;
  }

  return false;
}

// ─── Where the query string lives (QueryLocation) ────────────────────────────

/**
 * The default: query string of the address bar, https://example.com/path?a=b
 */
export const browserLocation: QueryLocation = {
  getSearch: currentSearch,
  setSearch(search, history, options) {
    const query = search.replace(/^\?/, "");
    writeUrl(window.location.pathname + (query ? `?${query}` : "") + window.location.hash, history, options);
  },
  release: releaseWaiting,
  subscribe: onLocationChange,
};

/**
 * For applications with a hash router, which keeps its path AND its query string inside the hash:
 *   https://example.com/app#/users/5?t=abc&o=1
 * The library reads and writes the part of the hash after "?" and leaves the rest of the url alone.
 *
 *   const { useQueryParams } = createUseQueryParams(config, undefined, { location: createHashLocation() });
 */
export function createHashLocation(): QueryLocation {
  // "#/users/5?t=abc" -> ["#/users/5", "?t=abc"]
  const split = (): [string, string] => {
    const hash = effective().hash;
    const at = hash.indexOf("?");
    return at === -1 ? [hash, ""] : [hash.slice(0, at), hash.slice(at)];
  };

  return {
    getSearch: () => split()[1],
    setSearch(search, history, options) {
      const query = search.replace(/^\?/, "");
      const path = split()[0] || "#";
      writeUrl(window.location.pathname + window.location.search + path + (query ? `?${query}` : ""), history, options);
    },
    release: releaseWaiting,
    subscribe: onLocationChange,
  };
}

/**
 * Query string kept in a variable, no browser involved:
 *   - unit tests of code which uses the library
 *   - server rendering: createMemoryLocation(new URL(request.url).search) gives the values of that request
 *   - a query string which is not the page's own (editing a link, a preview)
 *
 *   const location = createMemoryLocation("?t=abc");
 *   const store = createLocationStore(createQueryParams(config, undefined, { location }));
 *   store.setParam("text", "def");
 *   location.getSearch();    // "?t=def"
 */
export function createMemoryLocation(initial = ""): QueryLocation {
  const withQuestionMark = (search: string) => {
    const query = search.replace(/^\?/, "");
    return query ? `?${query}` : "";
  };

  let current = withQuestionMark(initial);

  const listeners = new Set<() => void>();

  return {
    getSearch: () => current,
    setSearch(search) {
      const next = withQuestionMark(search);
      if (next === current) {
        return;
      }
      current = next;
      listeners.forEach((listener) => listener());
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

export type LocationStore<C> = {
  /**
   * Decoded + typed values from the current url, defaults filled in.
   * Returns THE SAME object as long as the governed part of the url is the same. Read only.
   */
  getParams: () => ReadonlyValues<C>;
  /** only the params different than default */
  getDiff: () => Partial<ReadonlyValues<C>>;
  /** only the keys governed by this store, in the order of the config */
  getSearchParams: () => ReadableURLSearchParams;
  /** null = back to default */
  setParam: <K extends keyof C>(name: K, value: ParamUpdates<C>[K]) => void;
  setParams: (updates: ParamUpdates<C>) => void;
  /** removes all keys governed by this store from the url (e.g. when an instance of a component is deleted) */
  remove: () => void;
  /** listener is called only when the part of the url governed by this store changes */
  subscribe: (listener: (params: ReadonlyValues<C>) => void) => () => void;
  /** removes all listeners */
  destroy: () => void;
};

/**
 * createLocationStore(qp)        config without key function
 * createLocationStore(qp, i)     config with key function: the index (ctx) is required
 *
 * Creating a store is cheap and has no side effects: it starts listening to the url with the
 * first subscribe() and stops when the last listener is removed.
 *
 * The store works on the address bar of the browser. For a hash router, tests or the server give
 * another place in the options of the config: createQueryParams(config, keyFn, { location }) -
 * see browserLocation / createHashLocation() / createMemoryLocation() above.
 */
export function createLocationStore<C, Ctx = undefined>(
  queryParams: QueryParams<C, Ctx>,
  ...ctxArg: CtxArg<Ctx>
): LocationStore<C> {
  // inside ctx is always passed on; whether the caller has to give it is decided by the types (CtxArg)
  const qp = queryParams as unknown as QueryParams<C, unknown>;
  const ctx: unknown = ctxArg[0];

  // where the query string lives: the address bar of the browser unless the config says otherwise
  const location = qp.location ?? browserLocation;
  const currentSearch = location.getSearch;

  const listeners = new Set<(params: ReadonlyValues<C>) => void>();

  const getSearchParams = () => qp.separate(currentSearch(), ctx);

  // the same params object is returned until the governed part of the url changes
  let snapshot: { key: string; params: ReadonlyValues<C> } | null = null;

  function getParams(): ReadonlyValues<C> {
    const key = getSearchParams().toString();
    if (!snapshot || snapshot.key !== key) {
      snapshot = { key, params: qp.decode(currentSearch(), ctx) };
    }
    return snapshot.params;
  }

  // identity of this store for the location: what waits to be written for it is dropped when it is not used any more
  const owner = {};

  function write(
    next: URLSearchParams,
    current: URLSearchParams,
    history: "replace" | "push" = "replace",
    hold = false,
  ): void {
    if (next.toString() !== current.toString()) {
      location.setSearch(stringifySearchParams(next), history, { hold, owner });
    }
  }

  function setParams(updates: ParamUpdates<C>): void {
    const current = extractSearchParams(currentSearch());
    const next = qp.apply(current, updates, ctx);
    // a param defined with history: "push" changed -> new entry in the history of the browser
    // a param defined with fastChanging: true changed -> the change may be kept when the browser refuses it
    write(next, current, qp.historyMode(current, next, ctx), qp.fastChanging(current, next, ctx));
  }

  let off: (() => void) | null = null;
  let lastKey = "";

  function subscribe(listener: (params: ReadonlyValues<C>) => void): () => void {
    listeners.add(listener);

    if (!off) {
      lastKey = getSearchParams().toString();
      off = location.subscribe(() => {
        const key = getSearchParams().toString();
        if (key === lastKey) {
          return;
        }
        lastKey = key;
        const params = getParams();
        listeners.forEach((each) => each(params));
      });
    }

    return () => {
      listeners.delete(listener);
      if (listeners.size === 0 && off) {
        off();
        off = null;
        // nobody uses this store any more (in React: the component was unmounted)
        location.release?.(owner);
      }
    };
  }

  return {
    getParams,
    getDiff: () => qp.diff(currentSearch(), ctx),
    getSearchParams,
    setParams,
    setParam: (name, value) => setParams({ [name]: value } as ParamUpdates<C>),
    remove() {
      const current = extractSearchParams(currentSearch());
      write(qp.remove(current, ctx), current);
    },
    subscribe,
    destroy() {
      off?.();
      off = null;
      listeners.clear();
      location.release?.(owner);
    },
  };
}
