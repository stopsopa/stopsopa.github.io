// GENERATED from queryParams.ts by scripts/transpile.ts - do not edit, edit the .ts file
/**
 * Framework-free core of the library: typed values stored in the URL query string.
 * No React, no DOM - only URLSearchParams. Nothing here reads or writes the url of the page.
 *
 * const qp = createQueryParams(
 *   {
 *     text:  { default: "",    key: "t", encode: (v) => v, decode: (v) => v },
 *     open:  { default: false, key: "o", encode: (v) => (v ? "1" : "0"), decode: (v) => v === "1" },
 *   },
 *   (key, i: number) => `${key}-${i}`, // optional: final url key, here "t-1", "o-1" (then the index is required below)
 * );
 *
 * qp.decode("?t-1=abc&x=1", 1);                    // { text: "abc", open: false }
 * qp.apply("?t-1=abc&x=1", { open: true }, 1);     // URLSearchParams "t-1=abc&x=1&o-1=1"
 * qp.apply("?t-1=abc&x=1", { text: "" }, 1);       // URLSearchParams "x=1"  (default -> key removed)
 *
 * // returned URLSearchParams have readable toString() - : , / are not percent encoded
 * qp.apply("", { text: "a:b,c/d" }, 1).toString();   // "t-1=a:b,c/d"   (plain URLSearchParams: "t-1=a%3Ab%2Cc%2Fd")
 * qp.remove("?t-1=abc&x=1", 1);                      // URLSearchParams "x=1"  (governed keys removed)
 */
/** Version of the library - the same as metadata.version in SKILL.md. To tell which version a copy is. */
export declare const VERSION = "1.0.0";
/**
 * Definition of one param. The same shape in every flavour (core, locationStore, the React hook),
 * so one config object can be used with any of them.
 *
 * The type of the param is taken from "default" only - arguments of encode / decode don't have
 * to be annotated:   { default: "", encode: (value) => value, decode: (value) => value }
 * (NoInfer: result of decode is checked against that type, but can't change it - otherwise
 * a decode returning "any", like JSON.parse(), would turn the param into "any". Needs TypeScript 5.4+)
 */
export type ParamDef<T> = {
    /** value used when the key is not present in the url; its type is the type of the param */
    default: T;
    /**
     * Key of this param in the url: { text: { key: "t", ... } }  ->  ?t=abc
     * When omitted the name of the param in the config is used (?text=abc). Keep it short.
     */
    key?: string;
    encode: (value: T) => string;
    decode: (value: string) => NoInfer<T>;
    /**
     * What a change of this param does to the history of the browser:
     *   "replace" (default)  the current entry is replaced - the back button does not undo the change.
     *                        Right for text typed character by character.
     *   "push"               a new entry is added - the back button returns to the previous value.
     *                        Right for a step the user thinks of as "going somewhere": page number,
     *                        selected tab, opened item.
     * When one setParams() changes several params, one "push" among them is enough for a new entry.
     */
    history?: "replace" | "push";
    /**
     * Declare it for a value which can change many times a second: a text field (a key held down),
     * a slider, a position while dragging.
     *
     * Why: browsers limit how often a page may change its url. Safari (and every browser on
     * iPhone / iPad) refuses everything above 100 changes in 10 seconds. A refused change of a
     * normal param is lost. A refused change of a fastChanging param is NOT lost: the library keeps
     * the value itself, everything reading the state gets it at once, and the url is written a
     * moment later, when the browser accepts again.
     *
     * It is adaptive: nothing is different until a browser actually refuses. In a browser which
     * never refuses (Chromium) the flag does nothing at all. See "A write refused by the browser"
     * in core/locationStore.ts for the details and for when a waiting value is dropped.
     */
    fastChanging?: boolean;
};
/** C: names of the params with the types of their values, e.g. { text: string; open: boolean } */
export type ParamConfig<C> = {
    [K in keyof C]: ParamDef<C[K]>;
};
/**
 * Builds the final url key from the base key and a context (usually an index of a repeated component):
 *   (key, i: number) => `${key}-${i}`
 */
export type KeyFn<Ctx> = (key: string, ctx: Ctx) => string;
/**
 * The "ctx" argument at the end of every function which takes it:
 *   config without key function  ->  no such argument
 *   config with key function     ->  REQUIRED (forgetting it would silently produce keys like "t-undefined")
 */
export type CtxArg<Ctx> = [Ctx] extends [undefined] ? [ctx?: undefined] : [ctx: Ctx];
/**
 * Type of the values which come OUT of the library (decode(), params of a store / of the hook):
 * the same as C, but read only all the way down (arrays, objects, Map, Set).
 *
 * Decoded values are shared: the same array is returned to every reader until the url changes.
 * Changing one in place (params.tags.push("x")) would change it for everybody and would not be
 * written to the url - so it does not compile. Give a new value to setParam() instead:
 *   setParam("tags", [...params.tags, "x"]);
 */
export type ReadonlyValues<T> = T extends (...args: never[]) => unknown ? T : T extends readonly (infer U)[] ? readonly ReadonlyValues<U>[] : T extends ReadonlyMap<infer K, infer V> ? ReadonlyMap<ReadonlyValues<K>, ReadonlyValues<V>> : T extends ReadonlySet<infer U> ? ReadonlySet<ReadonlyValues<U>> : T extends Date ? T : T extends object ? {
    readonly [K in keyof T]: ReadonlyValues<T[K]>;
} : T;
/**
 * Values which go IN (setParam / setParams / apply). Normal and read only values are both accepted,
 * so a value taken from params can be given back. null resets the param to its default (removes
 * the key from the url), undefined is ignored.
 */
export type ParamUpdates<C> = {
    [K in keyof C]?: C[K] | ReadonlyValues<C[K]> | null;
};
export type SearchInput = string | URLSearchParams;
/**
 * Accepts any url-like input and returns a new URLSearchParams (never the passed instance):
 *   - full url:       "http://example.com/path?foo=bar#hash"
 *   - path:           "/path?foo=bar#hash"
 *   - query only:     "?foo=bar"
 *   - bare pairs:     "foo=bar&baz=qux"
 *   - URLSearchParams
 */
export declare function extractSearchParams(input: SearchInput): ReadableURLSearchParams;
export declare function stringifySearchParams(params: URLSearchParams): string;
/**
 * URLSearchParams whose toString() gives the readable query string (see stringifySearchParams() above).
 * Everything else works exactly like in URLSearchParams (it is "instanceof URLSearchParams").
 *
 * This is how the fix is automatic: the library never returns plain URLSearchParams, always this
 * class, so the user of the library doesn't have to know or remember about stringifySearchParams():
 *
 *   const next = qp.apply("", { text: "a:b,c/d" });
 *   next.toString();        // "t=a:b,c/d"          (plain URLSearchParams: "t=a%3Ab%2Cc%2Fd")
 *   `/list?${next}`;        // "/list?t=a:b,c/d"
 *
 * NOTE: a copy made with "new URLSearchParams(readable)" is a plain one again.
 */
export declare class ReadableURLSearchParams extends URLSearchParams {
    toString(): string;
}
export type QueryParams<C, Ctx = undefined> = {
    /** final url key of one param, e.g. urlKey("text", 1) -> "t-1" */
    urlKey: (name: keyof C, ...ctx: CtxArg<Ctx>) => string;
    /** all url keys governed by this config for given ctx */
    urlKeys: (...ctx: CtxArg<Ctx>) => string[];
    /** only governed keys, in the order of the config. Foreign keys are dropped from the result. */
    separate: (search: SearchInput, ...ctx: CtxArg<Ctx>) => ReadableURLSearchParams;
    /** opposite of separate: everything EXCEPT the governed keys (e.g. to remove one instance of a component) */
    remove: (search: SearchInput, ...ctx: CtxArg<Ctx>) => ReadableURLSearchParams;
    /** decoded and typed values, defaults filled in. Read only: see ReadonlyValues */
    decode: (search: SearchInput, ...ctx: CtxArg<Ctx>) => ReadonlyValues<C>;
    /** only the params whose value differs from its default */
    diff: (search: SearchInput, ...ctx: CtxArg<Ctx>) => Partial<ReadonlyValues<C>>;
    /**
     * Returns NEW URLSearchParams with updates applied. Input is not mutated.
     * Value equal to default (or null) removes the key. Foreign keys are kept untouched.
     * Governed keys come out in the order of the config: one state = one url.
     */
    apply: (search: SearchInput, updates: ParamUpdates<C>, ...ctx: CtxArg<Ctx>) => ReadableURLSearchParams;
    /**
     * "push" when going from the url "before" to the url "after" changes a param defined with
     * history: "push", otherwise "replace". Used by whatever writes the url (core/locationStore.ts).
     */
    historyMode: (before: SearchInput, after: SearchInput, ...ctx: CtxArg<Ctx>) => "replace" | "push";
    /** true when going from the url "before" to the url "after" changes a param defined with fastChanging: true */
    fastChanging: (before: SearchInput, after: SearchInput, ...ctx: CtxArg<Ctx>) => boolean;
    /** "location" given in the options of the factory (undefined = the address bar of the browser) */
    location: QueryLocation | undefined;
};
/**
 * The place where the query string lives. By default it is the address bar of the browser
 * (window.location.search) and nothing has to be configured. Ready ones are in core/locationStore.ts:
 *
 *   browserLocation            ?a=b of the address bar (the default)
 *   createHashLocation()       for a hash router: the query inside the hash, #/path?a=b
 *   createMemoryLocation()     a variable: tests, server rendering, a query string which is not the page's own
 *
 * Give it in the options of the factory: createQueryParams(config, keyFn, { location })
 */
export type QueryLocation = {
    /** current query string: "?a=b" or "" */
    getSearch: () => string;
    /**
     * Writes the query string ("a=b", without "?"). history: replace the current entry or add a new one.
     * options.hold: a fastChanging param changed - when the change is refused it may be kept and written later.
     * options.owner: who asked (a store), for release() below. Both can be ignored by a location which never refuses.
     */
    setSearch: (search: string, history: "replace" | "push", options?: {
        hold?: boolean;
        owner?: unknown;
    }) => void;
    /** optional: owner is going away (component unmounted) - drop what is kept for it and not written yet */
    release?: (owner: unknown) => void;
    /** listener has to be called after every change, also after own setSearch(). Returns unsubscribe */
    subscribe: (listener: () => void) => () => void;
};
export type QueryParamsOptions = {
    /** where the query string lives, see QueryLocation. Default: the address bar of the browser */
    location?: QueryLocation;
    /**
     * Called when "decode" of a param throws on a value from the url. The library has already
     * replaced the value with the default of the param - this is only to see it, e.g. during development:
     *   createQueryParams(config, undefined, { onError: console.warn })
     */
    onError?: (name: string, raw: string, error: unknown) => void;
};
/**
 * createQueryParams(config)           no key function: functions take no ctx
 * createQueryParams(config, keyFn)    functions REQUIRE ctx - its type is the type of the second argument of keyFn
 *
 * Throws immediately when two params of the config use the same url key (or an empty one):
 * one would silently overwrite the other in the url.
 */
export declare function createQueryParams<C extends Record<string, unknown>, Ctx = undefined>(config: ParamConfig<C>, keyFn?: KeyFn<Ctx>, options?: QueryParamsOptions): QueryParams<C, Ctx>;
