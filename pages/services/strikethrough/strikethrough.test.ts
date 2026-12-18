/*
 * Native node.js tests for pages/services/strikethrough/strikethrough.ts
 *
 * What is guarded here:
 *   - encode() with one style and with a list of styles, each time decode() with the same list gives the text back
 *   - detect(): the text is encoded with one or more styles, detect() guesses the list, the guess is given to
 *     decode() and the result has to be the original text
 *
 * /bin/bash test__node.sh pages/services/strikethrough/strikethrough.test.ts
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import { STYLES, decode, detect, encode, type Style } from "./strikethrough.ts";

const relativeFilename = "pages/services/strikethrough/strikethrough.test.ts";

// several lines, spaces, punctuation and an emoji built from several code points
const TEXT = "Hello world,\nsecond line 👨‍👩‍👧 end\n\nlast one";

const style = (id: string): Style => {
  const found = STYLES.find((item) => item.id === id);
  assert.ok(found, `style ${id} doesn't exist`);
  return found;
};

const ids = (styles: Style[]) => styles.map((item) => item.id);

// styles with mark in front of every line and without it, mixed
const LISTS: string[][] = [
  ["u", "d"],
  ["d", "u"],
  ["st", "sl"],
  ["st", "u", "w"],
  ["ov", "st", "ll", "sl"],
  ["x", "do", "to", "ss", "o"],
];

describe(`describe_test: ${relativeFilename} encode and decode`, () => {
  it("one style, without mark in front of the line", () => {
    const styles = [style("u")];
    const encoded = encode("ab\nc", styles);

    assert.strictEqual(encoded, "a\u035fb\u035f\nc\u035f");
    assert.strictEqual(decode(encoded, styles), "ab\nc");
  });

  it("one style, with mark in front of the line", () => {
    const styles = [style("st")];
    const encoded = encode("ab\nc", styles);

    assert.strictEqual(encoded, "\u0336a\u0336b\u0336\n\u0336c\u0336");
    assert.strictEqual(decode(encoded, styles), "ab\nc");
  });

  it("every style alone", () => {
    for (const item of STYLES) {
      const encoded = encode(TEXT, [item]);

      assert.notStrictEqual(encoded, TEXT, item.id);
      assert.strictEqual(decode(encoded, [item]), TEXT, item.id);
    }
  });

  it("multiple styles, marks in the order of the list", () => {
    const styles = [style("u"), style("d")];
    const encoded = encode("ab", styles);

    assert.strictEqual(encoded, "a\u035f\u0347b\u035f\u0347");
    assert.strictEqual(decode(encoded, styles), "ab");
  });

  it("multiple styles, order of the list changes the result", () => {
    const first = encode("ab", [style("u"), style("d")]);
    const second = encode("ab", [style("d"), style("u")]);

    assert.notStrictEqual(first, second);
    assert.strictEqual(decode(first, [style("u"), style("d")]), "ab");
    assert.strictEqual(decode(second, [style("d"), style("u")]), "ab");
  });

  it("multiple styles with mark in front of the line", () => {
    const styles = [style("st"), style("sl")];
    const encoded = encode("a", styles);

    assert.strictEqual(encoded, "\u0337\u0336\u0337a\u0336\u0337");
    assert.strictEqual(decode(encoded, styles), "a");
  });

  it("multiple styles, longer text", () => {
    for (const list of LISTS) {
      const styles = list.map(style);
      const encoded = encode(TEXT, styles);

      assert.notStrictEqual(encoded, TEXT, list.join(","));
      assert.strictEqual(decode(encoded, styles), TEXT, list.join(","));
    }
  });

  it("all styles at once", () => {
    const encoded = encode(TEXT, STYLES);

    assert.strictEqual(decode(encoded, STYLES), TEXT);
  });

  it("empty list changes nothing", () => {
    assert.strictEqual(encode(TEXT, []), TEXT);
    assert.strictEqual(decode(TEXT, []), TEXT);
  });

  it("encoding encoded text again doesn't double the marks", () => {
    const styles = [style("st"), style("u")];
    const once = encode(TEXT, styles);

    assert.strictEqual(encode(once, styles), once);
    assert.strictEqual(decode(encode(once, styles), styles), TEXT);
  });

  it("decode removes only marks of given styles", () => {
    const encoded = encode("abc", [style("u"), style("w")]);

    assert.strictEqual(decode(encoded, [style("w")]), encode("abc", [style("u")]));
  });
});

describe(`describe_test: ${relativeFilename} detect`, () => {
  it("plain text: nothing", () => {
    assert.deepStrictEqual(detect(TEXT), []);
    assert.deepStrictEqual(detect(""), []);
  });

  it("every style alone", () => {
    for (const item of STYLES) {
      const encoded = encode(TEXT, [item]);
      const guess = detect(encoded);

      assert.deepStrictEqual(ids(guess), [item.id]);
      assert.strictEqual(decode(encoded, guess), TEXT, item.id);
    }
  });

  it("multiple styles, in the order they were applied", () => {
    for (const list of LISTS) {
      const encoded = encode(TEXT, list.map(style));
      const guess = detect(encoded);

      assert.deepStrictEqual(ids(guess), list);
      assert.strictEqual(decode(encoded, guess), TEXT, list.join(","));
    }
  });

  it("all styles at once", () => {
    const encoded = encode(TEXT, STYLES);
    const guess = detect(encoded);

    assert.deepStrictEqual(ids(guess), ids(STYLES));
    assert.strictEqual(decode(encoded, guess), TEXT);
  });

  it("all styles at once, reversed", () => {
    const reversed = [...STYLES].reverse();
    const encoded = encode(TEXT, reversed);
    const guess = detect(encoded);

    assert.deepStrictEqual(ids(guess), ids(reversed));
    assert.strictEqual(decode(encoded, guess), TEXT);
  });

  it("short text", () => {
    const styles = [style("u"), style("st")];
    const encoded = encode("ab", styles);
    const guess = detect(encoded);

    assert.deepStrictEqual(ids(guess), ["u", "st"]);
    assert.strictEqual(decode(encoded, guess), "ab");
  });

  it("single mark is a diacritic, not an encoded text", () => {
    assert.deepStrictEqual(detect("a\u0330bcdef"), []);
  });

  it("marks on a small part of the text: not certain", () => {
    const text = `${encode("ab", [style("u")])} and a long plain text behind it`;

    assert.deepStrictEqual(detect(text), []);
  });
});
