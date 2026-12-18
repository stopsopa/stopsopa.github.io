/**
 * Tests of blockLines() of markdownBlocks.ts (lines of the source taken by top level blocks of markdown) and of
 * overlaps() / validRanges() of ContentBridge.ts, native node.js test runner. From the root of the project:
 *
 *   /bin/bash test__node.sh pages/ai/xx/agents_md/ui/bridge/markdownBlocks.test.ts
 *
 * "raw" of tokens is written by hand here, as marked's lexer gives it (concatenated = the whole source).
 */
import { describe, it } from "node:test";

import assert from "node:assert";

import { blockLines } from "./markdownBlocks.ts";

import { overlaps, validRanges } from "./ContentBridge.ts";

describe("blockLines", () => {
  it("heading, space, paragraph of two lines, list", () => {
    assert.deepStrictEqual(blockLines(["# title\n", "\n", "para\ngraph\n\n", "- a\n- b"]), [
      [1, 1],
      null,
      [3, 4],
      [6, 7],
    ]);
  });

  it("empty lines before and after the text of a block are not part of it", () => {
    assert.deepStrictEqual(blockLines(["\n\n", "text\n\n\n", "```js\ncode\n\n```\n", "  \n\nend"]), [
      null,
      [3, 3],
      [6, 9],
      [12, 12],
    ]);
  });

  it("token of only spaces and new lines: null", () => {
    assert.deepStrictEqual(blockLines(["  \n \n"]), [null]);
  });

  it("no tokens", () => {
    assert.deepStrictEqual(blockLines([]), []);
  });
});

describe("overlaps", () => {
  it("shares at least one line", () => {
    assert.strictEqual(overlaps([3, 5], [[5, 9]]), true);
    assert.strictEqual(overlaps([3, 5], [[1, 3]]), true);
    assert.strictEqual(overlaps([3, 5], [[4, 4]]), true);
    assert.strictEqual(overlaps([3, 5], [[1, 10]]), true);
  });

  it("no common line", () => {
    assert.strictEqual(overlaps([3, 5], [[6, 9]]), false);
    assert.strictEqual(overlaps([3, 5], [[1, 2]]), false);
    assert.strictEqual(overlaps([3, 5], []), false);
  });
});

describe("validRanges", () => {
  it("only integers, 1 <= first <= last", () => {
    assert.deepStrictEqual(
      validRanges([
        [1, 1],
        [0, 3],
        [5, 4],
        [2.5, 3],
        [NaN, 3],
        [3, 7],
      ]),
      [
        [1, 1],
        [3, 7],
      ]
    );
  });
});
