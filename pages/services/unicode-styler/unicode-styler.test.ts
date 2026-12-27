/*
 * Native node.js tests for pages/services/unicode-styler/unicode-styler.ts
 *
 * What is guarded here:
 *   - round trip: encode() of a section, then decode() of the (longer) encoded section gives the source back,
 *     for every style and several sections
 *   - tables: exact output for known samples, "holes" of Mathematical Alphanumeric Symbols, NFKC normalization
 *     of the styled text gives the plain one, tables of font styles are disjoint (decode never has to guess)
 *   - only the section [start, end) is touched, characters without equivalent stay as they are
 *   - apply() (font replaces font, marks stay) and reset()
 *
 * New style or new case handled in unicode-styler.ts -> extend these tests.
 *
 * /bin/bash test__node.sh pages/services/unicode-styler/unicode-styler.test.ts
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import { STYLES, apply, decode, encode, reset } from "./unicode-styler.ts";

const relativeFilename = "pages/services/unicode-styler/unicode-styler.test.ts";

const ASCII = Array.from({ length: 95 }, (_, i) => String.fromCodePoint(0x20 + i)).join("");

// plain texts: none of them holds a character of any style
const TEXTS = [
  "1996 INDIGO RELAY | Cyberpunk Synthwave & Retrowave Playlist for Study, Focus and Night Drives",
  "Hello world,\nsecond line 👨‍👩‍👧 end\r\n\nlast one",
  "Zażółć gęślą jaźń (x+1)=2 é",
  ASCII,
  "",
  "a",
];

// sections as [start, end], negative = counted from the end of the text
const SECTIONS: [number, number][] = [
  [0, Infinity],
  [0, 0],
  [0, 1],
  [5, 11],
  [3, -3],
  [-4, Infinity],
];

const position = (text: string, index: number) => {
  if (index < 0) return Math.max(text.length + index, 0);
  return Math.min(index, text.length);
};

// encode -> assert something changed only inside -> decode -> identical to the source
function roundTrip(text: string, start: number, end: number, style: string): string {
  const encoded = encode(text, start, end, style);
  const encodedEnd = end + (encoded.length - text.length);

  assert.strictEqual(encoded.slice(0, start), text.slice(0, start), "text before the section changed");
  assert.strictEqual(encoded.slice(encodedEnd), text.slice(end), "text after the section changed");

  const decoded = decode(encoded, start, encodedEnd, style);
  assert.strictEqual(decoded, text, `style ${style} [${start}, ${end}) of ${JSON.stringify(text)}`);

  return encoded;
}

describe(`describe_test: ${relativeFilename} round trip`, () => {
  for (const style of STYLES) {
    it(`${style.id} (${style.label})`, () => {
      for (const text of TEXTS) {
        for (const [a, b] of SECTIONS) {
          const start = position(text, a);
          const end = Math.max(position(text, b), start);
          roundTrip(text, start, end, style.id);
        }
      }
    });
  }

  it("every style changes something", () => {
    for (const style of STYLES) {
      const encoded = roundTrip(ASCII, 0, ASCII.length, style.id);
      assert.notStrictEqual(encoded, ASCII, style.id);
    }
  });

  it("styles stacked one on another are reverted in any order", () => {
    const text = "Hello World 123";
    const bold = encode(text, 0, 5, "b");
    const struck = encode(bold, 0, bold.length, "st");
    const underlined = encode(struck, 3, struck.length - 2, "un");

    const a = decode(underlined, 0, underlined.length, "b");
    const b = decode(a, 0, a.length, "un");
    const c = decode(b, 0, b.length, "st");
    assert.strictEqual(c, text);

    const d = decode(underlined, 0, underlined.length, "st");
    const e = decode(d, 0, d.length, "un");
    assert.strictEqual(e, bold);
  });
});

describe(`describe_test: ${relativeFilename} encode`, () => {
  it("example from README", () => {
    const text = "1996 INDIGO RELAY | Cyberpunk";
    assert.strictEqual(encode(text, 0, 17, "mo"), "𝟷𝟿𝟿𝟼 𝙸𝙽𝙳𝙸𝙶𝙾 𝚁𝙴𝙻𝙰𝚈 | Cyberpunk");
  });

  it("samples of Mathematical Alphanumeric Symbols", () => {
    const samples: Record<string, string> = {
      b: "𝐀𝐛𝐜 𝟏𝟐𝟑",
      i: "𝐴𝑏𝑐 123",
      bi: "𝑨𝒃𝒄 123",
      sc: "𝒜𝒷𝒸 123",
      bsc: "𝓐𝓫𝓬 123",
      fr: "𝔄𝔟𝔠 123",
      ds: "𝔸𝕓𝕔 𝟙𝟚𝟛",
      bfr: "𝕬𝖇𝖈 123",
      ss: "𝖠𝖻𝖼 𝟣𝟤𝟥",
      ssb: "𝗔𝗯𝗰 𝟭𝟮𝟯",
      ssi: "𝘈𝘣𝘤 123",
      ssbi: "𝘼𝙗𝙘 123",
      mo: "𝙰𝚋𝚌 𝟷𝟸𝟹",
    };
    for (const [style, expected] of Object.entries(samples)) {
      assert.strictEqual(encode("Abc 123", 0, 7, style), expected, style);
    }
  });

  it("other fonts", () => {
    assert.strictEqual(encode("Abc 123!", 0, 8, "fw"), "Ａｂｃ １２３！");
    assert.strictEqual(encode("Abc 012", 0, 7, "ci"), "Ⓐⓑⓒ ⓪①②");
    assert.strictEqual(encode("ABc 012", 0, 7, "nci"), "🅐🅑c ⓿❶❷");
    assert.strictEqual(encode("ABc 1", 0, 5, "sq"), "🄰🄱c 1");
    assert.strictEqual(encode("Ab 01", 0, 5, "pa"), "🄐⒝ 0⑴");
    assert.strictEqual(encode("Abc xyz", 0, 7, "smc"), "Aʙᴄ xʏᴢ");
    assert.strictEqual(encode("x2+(n-1) q", 0, 10, "sup"), "ˣ²⁺⁽ⁿ⁻¹⁾ q");
    assert.strictEqual(encode("H2O x(n+1) b", 0, 12, "sub"), "H₂O ₓ₍ₙ₊₁₎ b");
  });

  it("marks", () => {
    assert.strictEqual(encode("abc", 0, 3, "st"), "a\u0336b\u0336c\u0336");
    assert.strictEqual(encode("abc", 0, 3, "un"), "a\u0332b\u0332c\u0332");
    assert.strictEqual(encode("abc", 0, 3, "dun"), "a\u0333b\u0333c\u0333");
    assert.strictEqual(encode("abc", 0, 3, "ov"), "a\u0305b\u0305c\u0305");
    assert.strictEqual(encode("abc", 0, 3, "sl"), "a\u0338b\u0338c\u0338");
  });

  it("mark: not on line breaks, one per grapheme cluster, idempotent", () => {
    assert.strictEqual(encode("a\nb\r\nc", 0, 6, "st"), "a\u0336\nb\u0336\r\nc\u0336");
    // family emoji (zero width joiners) and e + combining acute accent are single clusters
    assert.strictEqual(encode("👨‍👩‍👧", 0, 8, "st"), "👨‍👩‍👧\u0336");
    assert.strictEqual(encode("e\u0301", 0, 2, "st"), "e\u0301\u0336");

    const once = encode("abc", 0, 3, "st");
    assert.strictEqual(encode(once, 0, once.length, "st"), once);
  });

  it("holes of Mathematical Alphanumeric Symbols are taken from Letterlike Symbols", () => {
    assert.strictEqual(encode("h", 0, 1, "i"), "ℎ");
    assert.strictEqual(encode("BEFHILMRego", 0, 11, "sc"), "ℬℰℱℋℐℒℳℛℯℊℴ");
    assert.strictEqual(encode("CHIRZ", 0, 5, "fr"), "ℭℌℑℜℨ");
    assert.strictEqual(encode("CHNPQRZ", 0, 7, "ds"), "ℂℍℕℙℚℝℤ");
  });

  it("NFKC normalization of styled text gives the plain one", () => {
    for (const style of [
      "b",
      "i",
      "bi",
      "sc",
      "bsc",
      "fr",
      "ds",
      "bfr",
      "ss",
      "ssb",
      "ssi",
      "ssbi",
      "mo",
      "fw",
      "ci",
    ]) {
      const encoded = encode(ASCII, 0, ASCII.length, style);
      assert.strictEqual(encoded.normalize("NFKC"), ASCII, style);
      // no unassigned code points (holes): every character is a letter, a number or a symbol
      assert.doesNotMatch(encoded, /\p{Cn}/u, style);
    }
  });

  it("only the section is transformed", () => {
    assert.strictEqual(encode("abc", 1, 2, "b"), "a𝐛c");
    assert.strictEqual(encode("abc abc", 4, 7, "b"), "abc 𝐚𝐛𝐜");
    assert.strictEqual(encode("abc", 1, 1, "b"), "abc");
  });

  it("characters without equivalent and characters of other styles stay as they are", () => {
    assert.strictEqual(encode("ąb! 👍", 0, 6, "b"), "ą𝐛! 👍");
    assert.strictEqual(encode("𝐚b", 0, 3, "i"), "𝐚𝑏");
    // no negative circled small letters: a and A would both become 🅐, not reversible
    assert.strictEqual(encode("aA", 0, 2, "nci"), "a🅐");
  });

  it("indexes: clamped, swapped, not integers", () => {
    assert.strictEqual(encode("abc", -5, 100, "b"), "𝐚𝐛𝐜");
    assert.strictEqual(encode("abc", 2, 1, "b"), "a𝐛c");
    assert.strictEqual(encode("abc", 1.9, 2.1, "b"), "a𝐛c");
    assert.strictEqual(encode("abc", NaN, 1, "b"), "𝐚bc");
  });

  it("indexes: boundary in the middle of a surrogate pair is moved outwards", () => {
    // "𝐚𝐛𝐜": every character is 2 UTF-16 units, [1, 3) cuts 𝐚 and 𝐛 in half
    assert.strictEqual(encode("𝐚𝐛𝐜", 1, 3, "st"), "𝐚\u0336𝐛\u0336𝐜");
    assert.strictEqual(decode("𝐚𝐛𝐜", 1, 3, "b"), "ab𝐜");
    assert.strictEqual(apply("𝐚𝐛𝐜", 3, 5, "i"), "𝐚𝑏𝑐");
  });

  it("unknown style throws", () => {
    assert.throws(() => encode("abc", 0, 3, "nope"), /unknown style "nope"/);
    assert.throws(() => decode("abc", 0, 3, "nope"), /unknown style "nope"/);
    assert.throws(() => apply("abc", 0, 3, "nope"), /unknown style "nope"/);
  });
});

describe(`describe_test: ${relativeFilename} decode`, () => {
  it("only given style, only in the section", () => {
    assert.strictEqual(decode("𝟷𝟿𝟿𝟼 INDIGO", 0, 8, "mo"), "1996 INDIGO");
    assert.strictEqual(decode("𝐚𝐛", 0, 4, "i"), "𝐚𝐛");
    assert.strictEqual(decode("𝐚𝐛𝐜", 2, 4, "b"), "𝐚b𝐜");
    assert.strictEqual(decode("a\u0336b\u0336c\u0336", 0, 6, "st"), "abc");
    assert.strictEqual(decode("a\u0336\u0332", 0, 3, "st"), "a\u0332");
  });

  it("styled character belongs to exactly one style", () => {
    const owner = new Map<string, string>();
    for (const style of STYLES) {
      const encoded = encode(ASCII, 0, ASCII.length, style.id);
      for (const ch of new Set(Array.from(encoded))) {
        if (ASCII.includes(ch)) continue;
        assert.strictEqual(owner.get(ch), undefined, `${ch} is in ${owner.get(ch)} and ${style.id}`);
        owner.set(ch, style.id);
      }
    }
  });

  it("ids of styles are unique", () => {
    const ids = STYLES.map((style) => style.id);
    assert.strictEqual(new Set(ids).size, ids.length);
  });
});

describe(`describe_test: ${relativeFilename} reset`, () => {
  it("everything", () => {
    for (const text of TEXTS) {
      let styled = text;
      for (const style of STYLES) {
        styled = encode(styled, 0, Math.ceil(styled.length / 2), style.id);
      }
      assert.strictEqual(reset(styled), text);
    }
  });

  it("section and kind", () => {
    assert.strictEqual(reset("𝐚𝐛\u0336 𝙲"), "ab C");
    assert.strictEqual(reset("𝐚𝐛\u0336", 0, 5, "font"), "ab\u0336");
    assert.strictEqual(reset("𝐚𝐛\u0336", 0, 5, "mark"), "𝐚𝐛");
    assert.strictEqual(reset("𝐚𝐛𝐜", 2, 4), "𝐚b𝐜");
  });
});

describe(`describe_test: ${relativeFilename} apply`, () => {
  it("font replaces font, marks stay", () => {
    assert.strictEqual(apply("𝐚𝐛\u0336c", 0, 6, "i"), "𝑎𝑏\u0336𝑐");
    assert.strictEqual(apply("𝐚𝐛𝐜", 2, 4, "mo"), "𝐚𝚋𝐜");
  });

  it("mark is added on top of the font", () => {
    assert.strictEqual(apply("𝐚b", 0, 3, "st"), "𝐚\u0336b\u0336");
  });

  it("can be reverted with reset", () => {
    for (const style of STYLES) {
      for (const text of TEXTS) {
        const styled = apply(text, 0, text.length, style.id);
        assert.strictEqual(reset(styled), text, style.id);
      }
    }
  });
});
