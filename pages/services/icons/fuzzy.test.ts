/**
 * "Filter by name" of the service "Icons": ./fuzzy.ts
 */
import { describe, it } from "node:test";
import assert from "node:assert";

import { fuzzyFilter, fuzzyMatch } from "./fuzzy.ts";

describe("fuzzy", () => {
  it("letters in order, not next to each other", () => {
    assert.deepStrictEqual(fuzzyMatch("x:download", "DW d")?.positions, [2, 4, 9]);
  });

  it("no match", () => {
    assert.strictEqual(fuzzyMatch("x:trash", "hs"), null);
  });

  it("highlights the tightest occurrence", () => {
    assert.deepStrictEqual(fuzzyMatch("a-x-abxc", "abc")?.positions, [4, 5, 7]);
  });

  it("whole piece first, empty query keeps the order", () => {
    const ids = ["x:b-i-n", "x:trash", "x:bin"];

    assert.deepStrictEqual(fuzzyFilter(ids, "bin"), ["x:bin", "x:b-i-n"]);
    assert.deepStrictEqual(fuzzyFilter(ids, " "), ids);
  });
});
