/**
 * Tests of uncovered() of cutMd.ts (lines of an md file which belong to no snippet), native node.js test runner.
 * From the root of the project:
 *
 *   /bin/bash test__node.sh pages/ai/xx/agents_md/ui/cutMd.test.ts
 */
import { describe, it } from "node:test";

import assert from "node:assert";

import { uncovered } from "./cutMd.ts";

describe("uncovered", () => {
  it("above, between and below, without empty lines at the edges", () => {
    assert.deepStrictEqual(
      uncovered("top\n\nA\nA\n\nown 1\n\nown 2\n\nB\n\nend\n", [
        { start: 3, end: 4 },
        { start: 10, end: 10 },
      ]),
      [
        { start: 1, end: 1 },
        { start: 6, end: 8 },
        { start: 12, end: 12 },
      ]
    );
  });

  it("only empty lines between snippets: nothing", () => {
    assert.deepStrictEqual(
      uncovered("A\n\n  \nB\n\n", [
        { start: 1, end: 1 },
        { start: 4, end: 4 },
      ]),
      []
    );
  });

  it("overlapping, nested and not sorted ranges", () => {
    assert.deepStrictEqual(
      uncovered("1\n2\n3\n4\n5\n6\n7", [
        { start: 4, end: 5 },
        { start: 3, end: 3 },
        { start: 2, end: 6 },
      ]),
      [
        { start: 1, end: 1 },
        { start: 7, end: 7 },
      ]
    );
  });

  it("no snippets: the whole file, empty file: nothing", () => {
    assert.deepStrictEqual(uncovered("\na\nb\n", []), [{ start: 2, end: 3 }]);

    assert.deepStrictEqual(uncovered("", []), []);
  });
});
