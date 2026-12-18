// GENERATED from locationStore.ts by scripts/transpile.ts - do not edit, edit the .ts file
import type { CtxArg, ParamUpdates, QueryLocation, QueryParams, ReadableURLSearchParams, ReadonlyValues } from "./queryParams.js";
/**
 * Tells all stores and onLocationChange() listeners that the url might have changed.
 * Needed only after changing the url with something which is not this library (history.pushState of
 * a router) in a browser without the Navigation API - see onLocationChange().
 */
export declare function notify(): void;
/**
 * Writes query string of the current url (path and hash stay) without reloading the page
 * and notifies all stores and onLocationChange() listeners.
 *
 * history: "replace" (default) replaces the current entry of the history of the browser,
 *          "push" adds a new one, so the back button returns to the url from before the call.
 *
 * Never throws. Returns false when the browser refused the change (see onWriteRefused() below).
 */
export declare function navigate(search: string | URLSearchParams, history?: "replace" | "push"): boolean;
/**
 * Calls listener after every change of the url, once per change:
 *   - navigate() / notify() from this module
 *   - browser back / forward (popstate)
 *   - any other change (history.pushState / replaceState called by a router or other code) in
 *     browsers with the Navigation API. Elsewhere such code has to call notify() after its change.
 * Returns function which removes the listener.
 */
export declare function onLocationChange(listener: () => void): () => void;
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
export declare function onWriteRefused(listener: (error: unknown, url: string) => void): () => void;
/** true while a change is kept by the library and not yet in the address bar */
export declare function isWaitingToWrite(): boolean;
/**
 * The default: query string of the address bar, https://example.com/path?a=b
 */
export declare const browserLocation: QueryLocation;
/**
 * For applications with a hash router, which keeps its path AND its query string inside the hash:
 *   https://example.com/app#/users/5?t=abc&o=1
 * The library reads and writes the part of the hash after "?" and leaves the rest of the url alone.
 *
 *   const { useQueryParams } = createUseQueryParams(config, undefined, { location: createHashLocation() });
 */
export declare function createHashLocation(): QueryLocation;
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
export declare function createMemoryLocation(initial?: string): QueryLocation;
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
export declare function createLocationStore<C, Ctx = undefined>(queryParams: QueryParams<C, Ctx>, ...ctxArg: CtxArg<Ctx>): LocationStore<C>;
