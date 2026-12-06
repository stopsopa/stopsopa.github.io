/**
 * Framework-free core of the library: typed values stored in the URL query string.
 * No React, no DOM - only URLSearchParams. Nothing here reads or writes the url of the page.
 *
 * Copy in this project (source: queryparams skill), see pages/queryparams/react/useQueryParams.ts for where it is used.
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
export const VERSION = "1.0.0";

// ─── Types ───────────────────────────────────────────────────────────────────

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
export type ParamConfig<C> = { [K in keyof C]: ParamDef<C[K]> };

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
export type ReadonlyValues<T> = T extends (...args: never[]) => unknown
  ? T
  : T extends readonly (infer U)[]
    ? readonly ReadonlyValues<U>[]
    : T extends ReadonlyMap<infer K, infer V>
      ? ReadonlyMap<ReadonlyValues<K>, ReadonlyValues<V>>
      : T extends ReadonlySet<infer U>
        ? ReadonlySet<ReadonlyValues<U>>
        : T extends Date
          ? T
          : T extends object
            ? { readonly [K in keyof T]: ReadonlyValues<T[K]> }
            : T;

/**
 * Values which go IN (setParam / setParams / apply). Normal and read only values are both accepted,
 * so a value taken from params can be given back. null resets the param to its default (removes
 * the key from the url), undefined is ignored.
 */
export type ParamUpdates<C> = { [K in keyof C]?: C[K] | ReadonlyValues<C[K]> | null };

export type SearchInput = string | URLSearchParams;

// ─── extractSearchParams ─────────────────────────────────────────────────────

/**
 * Accepts any url-like input and returns a new URLSearchParams (never the passed instance):
 *   - full url:       "http://example.com/path?foo=bar#hash"
 *   - path:           "/path?foo=bar#hash"
 *   - query only:     "?foo=bar"
 *   - bare pairs:     "foo=bar&baz=qux"
 *   - URLSearchParams
 */
export function extractSearchParams(input: SearchInput): ReadableURLSearchParams {
  if (typeof input !== "string") {
    return new ReadableURLSearchParams(input);
  }

  const withoutHash = input.split("#")[0];

  const questionMark = withoutHash.indexOf("?");

  if (questionMark !== -1) {
    return new ReadableURLSearchParams(withoutHash.slice(questionMark + 1));
  }

  // no "?" at all: it is either url/path without query or bare "a=b&c=d" pairs
  if (withoutHash.startsWith("/") || /^[a-z][a-z0-9+.-]*:\/\//i.test(withoutHash)) {
    return new ReadableURLSearchParams();
  }

  return new ReadableURLSearchParams(withoutHash);
}

// ─── stringifySearchParams ───────────────────────────────────────────────────

/**
 * URLSearchParams -> query string (without "?") for the url. Use it instead of .toString()
 * every time the result goes to the address bar / router / link.
 *
 * It fixes how the url LOOKS, not what it contains: URLSearchParams.toString() percent encodes
 * everything except a-z A-Z 0-9 * - . _  - also characters which are perfectly legal in a query
 * string. This function puts three of them back:
 *
 *        %3A -> :      %2C -> ,      %2F -> /
 *
 * WHEN YOU NEED TO CALL IT:
 *   Never for anything the library gave you. Every URLSearchParams returned by the library
 *   (qp.apply(), qp.separate(), qp.remove(), extractSearchParams(), setParam() / setParams() of
 *   createUseQueryParams, updatedURLSearchParams, store.getSearchParams()...) is an instance of
 *   ReadableURLSearchParams (below), whose toString() already does this. So all of these are
 *   readable on their own:   next.toString()    `/list?${next}`    url.search = next
 *   And the library uses it everywhere it writes the url itself (navigate(), stores, hooks).
 *
 *   It is needed only for URLSearchParams YOU created with "new URLSearchParams(...)" - and
 *   even then it is easier to not create one: extractSearchParams(window.location.search)
 *   gives the same thing with readable toString().
 *
 * THE PROBLEM - replicate it in the console of the browser (DevTools):
 *
 *   const params = new URLSearchParams();
 *   params.set("m", "item2,item3");
 *   params.set("p", "https://github.com/a/b");
 *   params.set("f", "abc:ABC");
 *
 *   params.toString();
 *   // "m=item2%2Citem3&p=https%3A%2F%2Fgithub.com%2Fa%2Fb&f=abc%3AABC"
 *
 *   The values are intact, but nobody can read that url. "encode" of a param can't prevent it:
 *   it returned "item2,item3" and the percent encoding happened afterwards, inside toString().
 *
 * THE FIX - the whole body of this function:
 *
 *   params.toString().replace(/%3A/g, ":").replace(/%2C/g, ",").replace(/%2F/g, "/");
 *   // "m=item2,item3&p=https://github.com/a/b&f=abc:ABC"
 *
 * NOTHING IS LOST - read the nice string back:
 *
 *   const back = new URLSearchParams("m=item2,item3&p=https://github.com/a/b&f=abc:ABC");
 *   back.get("m"); // "item2,item3"
 *   back.get("p"); // "https://github.com/a/b"
 *   back.get("f"); // "abc:ABC"
 *
 *   The same values: these three characters are allowed in a query string as they are (RFC 3986),
 *   both spellings mean the same.
 *
 * WHY ONLY THESE THREE, AND WHY IT IS SAFE:
 *
 *   Characters which have a job in a query string stay encoded, restoring them would change the meaning:
 *
 *     const p = new URLSearchParams();
 *     p.set("a", "x&y=z");
 *     p.toString(); // "a=x%26y%3Dz"   <- & and = have to stay encoded
 *
 *   A literal "%3A" typed by the user is not corrupted, because toString() encodes the "%" itself first:
 *
 *     const p = new URLSearchParams();
 *     p.set("a", "%3A");
 *     p.toString(); // "a=%253A"       <- there is no "%3A" in it for the replace to find
 *
 * THE LAST CHARACTER: a "," or ":" at the very end of the query string stays percent encoded.
 *
 *   Applications which turn text into links (chat, e-mail, issue trackers) usually treat punctuation
 *   at the end of a url as the end of the sentence and leave it out of the link. A url ending
 *   with "," or ":" would lose that character - and with it a part of the state - when shared.
 *
 *     value "see this:"   ->  ?t=see+this%3A      not  ?t=see+this:
 *     value "a,b,"        ->  ?t=a,b%2C           not  ?t=a,b,       (only the last one)
 *
 *   "/" at the end is kept readable: links are not cut before it.
 *
 * SEE IT IN THE DEMOS: type https://github.com/a/b,c:d to the text input
 *   with the fix:     ?t=https://github.com/a/b,c:d
 *   without the fix:  ?t=https%3A%2F%2Fgithub.com%2Fa%2Fb%2Cc%3Ad
 */
const READABLE: Record<string, string> = { "%3A": ":", "%2C": ",", "%2F": "/" };

export function stringifySearchParams(params: URLSearchParams): string {
  return (
    URLSearchParams.prototype.toString
      .call(params)
      .replace(/%(?:3A|2C|2F)/g, (encoded) => READABLE[encoded])
      // see "THE LAST CHARACTER" above: a "," or ":" at the very end goes back to its encoded form
      .replace(/[,:]$/, (last) => (last === "," ? "%2C" : "%3A"))
  );
}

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
export class ReadableURLSearchParams extends URLSearchParams {
  toString(): string {
    return stringifySearchParams(this);
  }
}

// ─── Factory ─────────────────────────────────────────────────────────────────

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
  setSearch: (search: string, history: "replace" | "push", options?: { hold?: boolean; owner?: unknown }) => void;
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
export function createQueryParams<C extends Record<string, unknown>, Ctx = undefined>(
  config: ParamConfig<C>,
  keyFn?: KeyFn<Ctx>,
  options: QueryParamsOptions = {},
): QueryParams<C, Ctx> {
  const names = Object.keys(config) as (keyof C & string)[];

  // A mistake in the config, not something to survive: fail when the config is created, which is when
  // the module loads - so on the very first run, whatever the state of the url is.
  const usedBy = new Map<string, string>();
  for (const name of names) {
    const key = config[name].key ?? name;
    if (key === "") {
      throw new Error(`queryParams: param "${name}" has an empty "key" - the key in the url can't be empty`);
    }
    const other = usedBy.get(key);
    if (other !== undefined) {
      throw new Error(
        `queryParams: params "${other}" and "${name}" use the same key in the url: "${key}" - give them different "key"`,
      );
    }
    usedBy.set(key, name);
  }

  // "Is this value the default?" is answered by comparing what would go to the url:
  // encode(value) === encode(default). It works for any type (Set, Map, Date, objects with keys
  // in another order) because it is exactly the question: "would it produce the same url".
  // Defaults are encoded once, here.
  const encodedDefault = {} as Record<keyof C, string>;
  for (const name of names) {
    encodedDefault[name] = config[name].encode(config[name].default);
  }

  function urlKey(name: keyof C, ctx: Ctx): string {
    const base = config[name].key ?? (name as string);
    return keyFn ? keyFn(base, ctx) : base;
  }

  function urlKeys(ctx: Ctx): string[] {
    return names.map((name) => urlKey(name, ctx));
  }

  // Last decoded value of every url key. While the raw string in the url stays the same, decode()
  // returns THE SAME value (the same array / object, not an equal copy), so React sees no change:
  // useEffect(..., [params.tags]) does not run because some other key of the url changed.
  // Treat decoded values as read only.
  const decoded = new Map<string, { raw: string; value: unknown }>();

  function separate(search: SearchInput, ctx: Ctx): ReadableURLSearchParams {
    const all = extractSearchParams(search);
    const result = new ReadableURLSearchParams();
    // in the order of the config, like everything the library writes
    for (const key of urlKeys(ctx)) {
      all.getAll(key).forEach((value) => result.append(key, value));
    }
    return result;
  }

  /**
   * ONE STATE = ONE URL. Puts the governed keys in the order in which the params are defined in the
   * config, whatever the order in which they were set (the user touching "radio" before "text"
   * must not give a different url than "text" before "radio").
   * The governed keys stay together at the place of the first of them, foreign keys keep their places.
   */
  function inConfigOrder(params: ReadableURLSearchParams, ctx: Ctx): ReadableURLSearchParams {
    const keys = urlKeys(ctx);
    const governed = new Set(keys);
    const entries = [...params.entries()];
    const first = entries.findIndex(([key]) => governed.has(key));

    if (first === -1) {
      return params;
    }

    const result = new ReadableURLSearchParams();
    const foreign = (from: number, to: number) => {
      for (const [key, value] of entries.slice(from, to)) {
        if (!governed.has(key)) {
          result.append(key, value);
        }
      }
    };

    foreign(0, first);
    for (const key of keys) {
      params.getAll(key).forEach((value) => result.append(key, value));
    }
    foreign(first, entries.length);

    return result;
  }

  function remove(search: SearchInput, ctx: Ctx): ReadableURLSearchParams {
    const next = extractSearchParams(search);
    for (const key of urlKeys(ctx)) {
      next.delete(key);
      // these keys are going away (an instance of a component is removed): don't keep their decoded
      // values forever. Only a cache: if a key is still used, it is decoded again on the next read.
      decoded.delete(key);
    }
    return next;
  }

  function decode(search: SearchInput, ctx: Ctx): C {
    const params = extractSearchParams(search);
    const result = {} as C;
    for (const name of names) {
      const key = urlKey(name, ctx);
      const raw = params.get(key);
      if (raw === null) {
        result[name] = config[name].default;
        continue;
      }
      let hit = decoded.get(key);
      if (!hit || hit.raw !== raw) {
        // The url is user input: a decode which throws must not crash the page (in React this runs
        // during render). Fall back to the default, once per raw value.
        let value: C[typeof name] = config[name].default;
        try {
          value = config[name].decode(raw);
        } catch (error) {
          options.onError?.(name, raw, error);
        }
        hit = { raw, value };
        decoded.set(key, hit);
      }
      result[name] = hit.value as C[typeof name];
    }
    return result;
  }

  function diff(search: SearchInput, ctx: Ctx): Partial<C> {
    const all = decode(search, ctx);
    const result: Partial<C> = {};
    for (const name of names) {
      if (config[name].encode(all[name]) !== encodedDefault[name]) {
        result[name] = all[name];
      }
    }
    return result;
  }

  function apply(search: SearchInput, updates: ParamUpdates<C>, ctx: Ctx): ReadableURLSearchParams {
    const next = extractSearchParams(search);
    for (const name of names) {
      const value = updates[name];
      if (value === undefined) {
        continue;
      }
      const key = urlKey(name, ctx);
      const encoded = value === null ? null : config[name].encode(value as C[typeof name]);
      if (encoded === null || encoded === encodedDefault[name]) {
        next.delete(key); // default is not written to the url
      } else {
        next.set(key, encoded);
      }
    }
    return inConfigOrder(next, ctx);
  }

  function fastChanging(before: SearchInput, after: SearchInput, ctx: Ctx): boolean {
    const from = extractSearchParams(before);
    const to = extractSearchParams(after);
    return names.some((name) => {
      const key = urlKey(name, ctx);
      return config[name].fastChanging === true && from.get(key) !== to.get(key);
    });
  }

  function historyMode(before: SearchInput, after: SearchInput, ctx: Ctx): "replace" | "push" {
    const from = extractSearchParams(before);
    const to = extractSearchParams(after);
    for (const name of names) {
      if (config[name].history === "push") {
        const key = urlKey(name, ctx);
        if (from.get(key) !== to.get(key)) {
          return "push";
        }
      }
    }
    return "replace";
  }

  // inside ctx is always passed on; whether the caller has to give it is decided by the types (CtxArg)
  return {
    urlKey,
    urlKeys,
    separate,
    remove,
    decode,
    diff,
    apply,
    historyMode,
    fastChanging,
    location: options.location,
  } as unknown as QueryParams<C, Ctx>;
}
