/**
 * FIX APPLIED TO THIS LIBRARY (difference to the original idea it is based on - see links below):
 *   What: encodeParams() restores three characters after URLSearchParams.toString():
 *           %3A -> :      %2C -> ,      %2F -> /
 *   Why:  URLSearchParams percent encodes everything except a-z A-Z 0-9 * - . _ - much more than
 *         a query string needs. The mapping ("encode" of a parameter) can't prevent that: it only returns
 *         a string which is encoded later, here. Without the fix the urls are unreadable:
 *           ?fields=abc%3AABC%2Cdef%3ADEF&project=https%3A%2F%2Fgithub.com%2Fa%2Fb
 *         with it:
 *           ?fields=abc:ABC,def:DEF&project=https://github.com/a/b
 *   Safe: these three characters are allowed in a query string as they are (RFC 3986) and reading
 *         such url back (URLSearchParams in decodeParams()) gives exactly the same values.
 *   Where: search this file for "FIX" (one line in encodeParams()).
 *
 *
 *
 *
 *
 *
 *
 *
 * State of a page kept in the query string of its url - so the url can be bookmarked / shared
 * and it restores the page exactly as it was.
 *
 * Vanilla (no React) version of the idea from
 *   https://github.com/stopsopa/select-component/tree/main/vite-project/src/pages/params
 *   https://stopsopa.github.io/select-component/vite-project/dist/url-serialiser
 * with the same shape of the config: each parameter has "default", "encode" and "decode".
 *
 * Rules:
 *   - parameter equal to its default is not present in the url (short urls)
 *   - parameters of the url which are not in the config are left untouched
 *   - values are serialised by URLSearchParams: a-z A-Z 0-9 * - . _ stay as they are (space becomes +),
 *     also : , / stay as they are (the fix described above), everything else is percent encoded
 *   - the url is changed with history.replaceState (no reload, no new entry in the history), hash stays
 *
 * Used by: auth.html in the root of the project (direct mode - generator), loaded there as transpiled
 * queryParams.js (see TRANSPILATION.md and transpile.ignore).
 * Tests: node --test bash/auth/lib/queryParams.test.ts
 *
 * Only erasable typescript syntax here - the file is also executed directly by node (native type stripping).
 *
 * Example:
 *   const params = createQueryParams({
 *     text: {
 *       default: "",
 *       encode: (value: string) => value,
 *       decode: (value: string) => value,
 *     },
 *     checkbox: {
 *       default: true,
 *       encode: (value: boolean) => (value ? "true" : "false"),
 *       decode: (value: string) => value === "true",
 *     },
 *     list: {
 *       default: [] as string[],
 *       encode: (value: string[]) => JSON.stringify(value),
 *       decode: (value: string) => {
 *         try {
 *           return JSON.parse(value);
 *         } catch {
 *           return [];
 *         }
 *       },
 *     },
 *   });
 *
 *   const state = params.get();   // url: ?text=abc         -> { text: "abc", checkbox: true, list: [] }
 *   state.checkbox = false;
 *   params.set(state);            // url: ?text=abc&checkbox=false
 *
 *   pure functions (no browser needed):
 *   decodeParams(config, "?text=abc")                                          // { text: "abc", checkbox: true, list: [] }
 *   encodeParams(config, { text: "", checkbox: false, list: [] }, "?other=1")  // ?other=1&checkbox=false
 */

export type Param<T> = {
  // value used when the parameter is not in the url. Value equal to it is not written to the url
  default: T;
  encode: (value: T) => string;
  decode: (value: string) => T;
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Config = Record<string, Param<any>>;

export type Values<C extends Config> = { [K in keyof C]: C[K]["default"] };

/**
 * Query string -> values of all parameters from the config (default when the parameter is not there).
 * Default is cloned, so changing returned array / object never changes the config.
 */
export function decodeParams<C extends Config>(config: C, search: string): Values<C> {
  const params = new URLSearchParams(search);

  const values = {} as Values<C>;

  for (const key of Object.keys(config) as (keyof C & string)[]) {
    const raw = params.get(key);

    values[key] = raw === null ? structuredClone(config[key].default) : config[key].decode(raw);
  }

  return values;
}

/**
 * Values -> query string ("" or "?a=b&c=d"). Starts from given query string (search),
 * so parameters which are not in the config survive.
 */
export function encodeParams<C extends Config>(config: C, values: Values<C>, search: string = ""): string {
  const params = new URLSearchParams(search);

  for (const key of Object.keys(config)) {
    const encoded: string = config[key].encode(values[key]);

    if (encoded === config[key].encode(config[key].default)) {
      params.delete(key);
    } else {
      params.set(key, encoded);
    }
  }

  // FIX (described at the top of this file): keep : , / readable in the url
  const query = params.toString().replace(/%3A/g, ":").replace(/%2C/g, ",").replace(/%2F/g, "/");

  return query === "" ? "" : `?${query}`;
}

/**
 * Binds the config to the url of the current page (browser only).
 *   get() - values read from the address bar
 *   set() - writes the values to the address bar
 */
export default function createQueryParams<C extends Config>(config: C) {
  return {
    get: (): Values<C> => decodeParams(config, window.location.search),
    set: (values: Values<C>): void => {
      const { pathname, search, hash } = window.location;

      const next = encodeParams(config, values, search);

      if (next !== search) {
        window.history.replaceState(null, "", pathname + next + hash);
      }
    },
  };
}
