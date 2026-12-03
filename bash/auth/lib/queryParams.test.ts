/**
 * Tests of queryParams.ts (pure functions only) - native node.js test runner, no dependencies.
 *
 * Run from the root of the project:
 *   node --test bash/auth/lib/queryParams.test.ts
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { decodeParams, encodeParams } from "./queryParams.ts";

const config = {
  text: {
    default: "",
    encode: (value: string) => value,
    decode: (value: string) => value,
  },
  checkbox: {
    default: true,
    encode: (value: boolean) => (value ? "true" : "false"),
    decode: (value: string) => value === "true",
  },
  list: {
    default: [] as string[],
    encode: (value: string[]) => JSON.stringify(value),
    decode: (value: string): string[] => {
      try {
        return JSON.parse(value);
      } catch {
        return [];
      }
    },
  },
};

describe("decodeParams", () => {
  it("empty query gives defaults", () => {
    assert.deepEqual(decodeParams(config, ""), { text: "", checkbox: true, list: [] });
  });

  it("values from the query", () => {
    assert.deepEqual(decodeParams(config, "?text=a%20b&checkbox=false&list=%5B%22x%22%5D"), {
      text: "a b",
      checkbox: false,
      list: ["x"],
    });
  });

  it("broken value is handled by decode of the parameter", () => {
    assert.deepEqual(decodeParams(config, "?list=not_json").list, []);
  });

  it("default is cloned - changing the result doesn't change the config", () => {
    decodeParams(config, "").list.push("x");

    assert.deepEqual(config.list.default, []);
  });
});

describe("encodeParams", () => {
  it("defaults are not written", () => {
    assert.equal(encodeParams(config, { text: "", checkbox: true, list: [] }), "");
  });

  it("not default values are written", () => {
    assert.equal(encodeParams(config, { text: "abc", checkbox: false, list: [] }), "?text=abc&checkbox=false");
  });

  it("value changed back to default is removed from the query", () => {
    assert.equal(encodeParams(config, { text: "", checkbox: true, list: [] }, "?text=abc&checkbox=false"), "");
  });

  it("parameters not in the config survive", () => {
    assert.equal(encodeParams(config, { text: "abc", checkbox: true, list: [] }, "?other=1"), "?other=1&text=abc");
  });

  it("FIX: : , / are not percent encoded and are read back correctly", () => {
    const values = { text: "https://github.com/a/b,c:d", checkbox: true, list: [] };

    const query = encodeParams(config, values);

    assert.equal(query, "?text=https://github.com/a/b,c:d");

    assert.deepEqual(decodeParams(config, query), values);
  });

  it("FIX: literal %3A typed by the user is not confused with the restored colon", () => {
    const values = { text: "a%3Ab:c", checkbox: true, list: [] };

    const query = encodeParams(config, values);

    assert.equal(query, "?text=a%253Ab:c");

    assert.deepEqual(decodeParams(config, query), values);
  });

  it("round trip", () => {
    const values = { text: "a&b=c #d", checkbox: false, list: ["x", "y z"] };

    assert.deepEqual(decodeParams(config, encodeParams(config, values)), values);
  });
});
