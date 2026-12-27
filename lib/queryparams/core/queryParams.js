// GENERATED from queryParams.ts by scripts/transpile.ts - do not edit, edit the .ts file
const VERSION = "1.0.0";
function extractSearchParams(input) {
  if (typeof input !== "string") {
    return new ReadableURLSearchParams(input);
  }
  const withoutHash = input.split("#")[0];
  const questionMark = withoutHash.indexOf("?");
  if (questionMark !== -1) {
    return new ReadableURLSearchParams(withoutHash.slice(questionMark + 1));
  }
  if (withoutHash.startsWith("/") || /^[a-z][a-z0-9+.-]*:\/\//i.test(withoutHash)) {
    return new ReadableURLSearchParams();
  }
  return new ReadableURLSearchParams(withoutHash);
}
const READABLE = { "%3A": ":", "%2C": ",", "%2F": "/" };
function stringifySearchParams(params) {
  return URLSearchParams.prototype.toString
    .call(params)
    .replace(/%(?:3A|2C|2F)/g, (encoded) => READABLE[encoded])
    .replace(/[,:]$/, (last) => (last === "," ? "%2C" : "%3A"));
}
class ReadableURLSearchParams extends URLSearchParams {
  toString() {
    return stringifySearchParams(this);
  }
}
function createQueryParams(config, keyFn, options = {}) {
  const names = Object.keys(config);
  const usedBy = /* @__PURE__ */ new Map();
  for (const name of names) {
    const key = config[name].key ?? name;
    if (key === "") {
      throw new Error(`queryParams: param "${name}" has an empty "key" - the key in the url can't be empty`);
    }
    const other = usedBy.get(key);
    if (other !== void 0) {
      throw new Error(
        `queryParams: params "${other}" and "${name}" use the same key in the url: "${key}" - give them different "key"`
      );
    }
    usedBy.set(key, name);
  }
  const encodedDefault = {};
  for (const name of names) {
    encodedDefault[name] = config[name].encode(config[name].default);
  }
  function urlKey(name, ctx) {
    const base = config[name].key ?? name;
    return keyFn ? keyFn(base, ctx) : base;
  }
  function urlKeys(ctx) {
    return names.map((name) => urlKey(name, ctx));
  }
  const decoded = /* @__PURE__ */ new Map();
  function separate(search, ctx) {
    const all = extractSearchParams(search);
    const result = new ReadableURLSearchParams();
    for (const key of urlKeys(ctx)) {
      all.getAll(key).forEach((value) => result.append(key, value));
    }
    return result;
  }
  function inConfigOrder(params, ctx) {
    const keys = urlKeys(ctx);
    const governed = new Set(keys);
    const entries = [...params.entries()];
    const first = entries.findIndex(([key]) => governed.has(key));
    if (first === -1) {
      return params;
    }
    const result = new ReadableURLSearchParams();
    const foreign = (from, to) => {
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
  function remove(search, ctx) {
    const next = extractSearchParams(search);
    for (const key of urlKeys(ctx)) {
      next.delete(key);
      decoded.delete(key);
    }
    return next;
  }
  function decode(search, ctx) {
    const params = extractSearchParams(search);
    const result = {};
    for (const name of names) {
      const key = urlKey(name, ctx);
      const raw = params.get(key);
      if (raw === null) {
        result[name] = config[name].default;
        continue;
      }
      let hit = decoded.get(key);
      if (!hit || hit.raw !== raw) {
        let value = config[name].default;
        try {
          value = config[name].decode(raw);
        } catch (error) {
          options.onError?.(name, raw, error);
        }
        hit = { raw, value };
        decoded.set(key, hit);
      }
      result[name] = hit.value;
    }
    return result;
  }
  function diff(search, ctx) {
    const all = decode(search, ctx);
    const result = {};
    for (const name of names) {
      if (config[name].encode(all[name]) !== encodedDefault[name]) {
        result[name] = all[name];
      }
    }
    return result;
  }
  function apply(search, updates, ctx) {
    const next = extractSearchParams(search);
    for (const name of names) {
      const value = updates[name];
      if (value === void 0) {
        continue;
      }
      const key = urlKey(name, ctx);
      const encoded = value === null ? null : config[name].encode(value);
      if (encoded === null || encoded === encodedDefault[name]) {
        next.delete(key);
      } else {
        next.set(key, encoded);
      }
    }
    return inConfigOrder(next, ctx);
  }
  function fastChanging(before, after, ctx) {
    const from = extractSearchParams(before);
    const to = extractSearchParams(after);
    return names.some((name) => {
      const key = urlKey(name, ctx);
      return config[name].fastChanging === true && from.get(key) !== to.get(key);
    });
  }
  function historyMode(before, after, ctx) {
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
  };
}
export { ReadableURLSearchParams, VERSION, createQueryParams, extractSearchParams, stringifySearchParams };
