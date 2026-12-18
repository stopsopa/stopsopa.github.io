// GENERATED from locationStore.ts by scripts/transpile.ts - do not edit, edit the .ts file
import { extractSearchParams, stringifySearchParams } from "./queryParams.js";
const EVENT = "queryparams:change";
const hasWindow = () => typeof window !== "undefined";
const effective = () => {
  if (!hasWindow()) {
    return { pathname: "", search: "", hash: "", href: "" };
  }
  return waitingUrl === null ? window.location : new URL(waitingUrl, window.location.href);
};
const currentSearch = () => effective().search;
function notify() {
  window.dispatchEvent(new Event(EVENT));
}
function navigate(search, history = "replace") {
  const query = (typeof search === "string" ? search : stringifySearchParams(search)).replace(/^\?/, "");
  return writeUrl(window.location.pathname + (query ? `?${query}` : "") + window.location.hash, history);
}
function onLocationChange(listener) {
  if (!hasWindow()) {
    return () => {
    };
  }
  let last = effective().href;
  const once = () => {
    if (effective().href === last) {
      return;
    }
    last = effective().href;
    listener();
  };
  const navigation = window.navigation;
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
const refusedListeners = /* @__PURE__ */ new Set();
let refusedWarned = false;
function onWriteRefused(listener) {
  refusedListeners.add(listener);
  return () => refusedListeners.delete(listener);
}
const RETRY_EVERY = 1e3;
const HOLD_AFTER_REFUSAL = 1e4;
let waitingUrl = null;
let waitingSince = "";
let holdUntil = 0;
let retryTimer = null;
const waitingOwners = /* @__PURE__ */ new Set();
function isWaitingToWrite() {
  return waitingUrl !== null;
}
const addressBarChangedByOthers = () => {
  if (waitingUrl !== null && window.location.href !== waitingSince) {
    dropWaiting();
  }
};
function watchAddressBar(on) {
  const navigation = window.navigation;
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
function dropWaiting() {
  if (waitingUrl === null) {
    return;
  }
  stopWaiting();
  notify();
}
function startWaiting(url, owner) {
  if (waitingUrl === null) {
    waitingSince = window.location.href;
    watchAddressBar(true);
  }
  waitingUrl = url;
  if (owner !== void 0) {
    waitingOwners.add(owner);
  }
  if (retryTimer === null) {
    retryTimer = setTimeout(retry, RETRY_EVERY);
  }
  notify();
}
function retry() {
  retryTimer = null;
  if (waitingUrl === null) {
    return;
  }
  if (window.location.href !== waitingSince) {
    dropWaiting();
    return;
  }
  if (attempt(waitingUrl, "replace")) {
    stopWaiting();
  } else {
    retryTimer = setTimeout(retry, RETRY_EVERY);
  }
}
function releaseWaiting(owner) {
  if (waitingOwners.has(owner)) {
    dropWaiting();
  }
}
function attempt(url, history) {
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
      refusedWarned = true;
      console.warn(
        "queryparams: the browser refused to change the url (too many changes in a short time?). Changes of params defined with fastChanging: true are kept and written later, other changes are lost until the browser accepts again. See onWriteRefused() in core/locationStore.ts.",
        error
      );
    }
    return false;
  }
}
function writeUrl(url, history, options = {}) {
  if (waitingUrl !== null && window.location.href !== waitingSince) {
    stopWaiting();
  }
  const mayWait = options.hold === true || waitingUrl !== null;
  if (history === "replace" && mayWait && Date.now() < holdUntil) {
    startWaiting(url, options.owner);
    return true;
  }
  if (attempt(url, history)) {
    if (waitingUrl !== null) {
      stopWaiting();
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
const browserLocation = {
  getSearch: currentSearch,
  setSearch(search, history, options) {
    const query = search.replace(/^\?/, "");
    writeUrl(window.location.pathname + (query ? `?${query}` : "") + window.location.hash, history, options);
  },
  release: releaseWaiting,
  subscribe: onLocationChange
};
function createHashLocation() {
  const split = () => {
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
    subscribe: onLocationChange
  };
}
function createMemoryLocation(initial = "") {
  const withQuestionMark = (search) => {
    const query = search.replace(/^\?/, "");
    return query ? `?${query}` : "";
  };
  let current = withQuestionMark(initial);
  const listeners = /* @__PURE__ */ new Set();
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
    }
  };
}
function createLocationStore(queryParams, ...ctxArg) {
  const qp = queryParams;
  const ctx = ctxArg[0];
  const location = qp.location ?? browserLocation;
  const currentSearch2 = location.getSearch;
  const listeners = /* @__PURE__ */ new Set();
  const getSearchParams = () => qp.separate(currentSearch2(), ctx);
  let snapshot = null;
  function getParams() {
    const key = getSearchParams().toString();
    if (!snapshot || snapshot.key !== key) {
      snapshot = { key, params: qp.decode(currentSearch2(), ctx) };
    }
    return snapshot.params;
  }
  const owner = {};
  function write(next, current, history = "replace", hold = false) {
    if (next.toString() !== current.toString()) {
      location.setSearch(stringifySearchParams(next), history, { hold, owner });
    }
  }
  function setParams(updates) {
    const current = extractSearchParams(currentSearch2());
    const next = qp.apply(current, updates, ctx);
    write(next, current, qp.historyMode(current, next, ctx), qp.fastChanging(current, next, ctx));
  }
  let off = null;
  let lastKey = "";
  function subscribe(listener) {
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
        location.release?.(owner);
      }
    };
  }
  return {
    getParams,
    getDiff: () => qp.diff(currentSearch2(), ctx),
    getSearchParams,
    setParams,
    setParam: (name, value) => setParams({ [name]: value }),
    remove() {
      const current = extractSearchParams(currentSearch2());
      write(qp.remove(current, ctx), current);
    },
    subscribe,
    destroy() {
      off?.();
      off = null;
      listeners.clear();
      location.release?.(owner);
    }
  };
}
export {
  browserLocation,
  createHashLocation,
  createLocationStore,
  createMemoryLocation,
  isWaitingToWrite,
  navigate,
  notify,
  onLocationChange,
  onWriteRefused
};
