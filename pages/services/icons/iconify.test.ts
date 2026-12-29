/**
 * Pure functions of ./iconify.ts, no requests are made.
 */
import { describe, it } from "node:test";
import assert from "node:assert";

import { idsOfCollection } from "./iconify.ts";

describe("idsOfCollection", () => {
  it("merges categories and uncategorized, without duplicates, sorted", () => {
    const ids = idsOfCollection("x", { uncategorized: ["c"], categories: { one: ["b", "a"], two: ["a"] } });

    assert.deepStrictEqual(ids, ["x:a", "x:b", "x:c"]);
  });

  it("empty response", () => {
    assert.deepStrictEqual(idsOfCollection("x", {}), []);
  });
});
