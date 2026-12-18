/**
 * Conversion of plain text to "strikethrough" (and similar) text and back, used by ./index.html.
 *
 * It is not a font: every visible character gets a Unicode combining character appended (drawn over or under
 * the preceding one), so the result is still plain text which can be pasted where no formatting is available.
 *
 * First six styles replicate https://www.piliapp.com/cool-text/strikethrough-text/ , the rest is own addition.
 *
 * Pure functions, no DOM, no imports: the file is only transpiled (not bundled) to strikethrough.js right next
 * to it (see block "strikethrough text generator" in /transpile.ignore) and that file is loaded by the browser.
 *
 *   import { STYLES, encode, decode, detect } from "./strikethrough.js";
 *
 * All three functions work with a LIST of styles: a text can be encoded with several styles at once.
 * Tests: ./strikethrough.test.ts (/bin/bash test__node.sh pages/services/strikethrough/strikethrough.test.ts)
 *
 *   const styles = [STYLES[2], STYLES[0]];
 *   const encoded = encode("ab\nc", styles); // styles applied from the first to the last
 *   decode(encoded, styles); // "ab\nc", styles undone from the last to the first
 *   detect(encoded); // [STYLES[2], STYLES[0]], [] when nothing recognised
 */

export type Style = {
  /** value kept in the url (?s=) */
  id: string;
  label: string;
  /** combining character appended to every grapheme */
  mark: string;
  /** mark also in front of every line (data-prefix="1" on the replicated page) */
  prefix: boolean;
};

export const STYLES: Style[] = [
  { id: "st", label: "Strike-through", mark: "\u0336", prefix: true },
  { id: "sl", label: "Slash symbol", mark: "\u0337", prefix: true },
  { id: "u", label: "Underline", mark: "\u035f", prefix: false },
  { id: "d", label: "Double underline", mark: "\u0347", prefix: false },
  { id: "o", label: "Dotted line", mark: "\u0324", prefix: false },
  { id: "w", label: "Wave line", mark: "\u0330", prefix: false },
  /*
   * Beyond the replicated page, group 1: marks from the basic "Combining Diacritical Marks" block
   * (U+0300 - U+036F) which practically every font draws properly and which are not common diacritics of real
   * languages (so decode() and detect() are not confused by ordinary text). The safe ones.
   */
  { id: "ss", label: "Short strike-through", mark: "\u0335", prefix: true },
  { id: "ls", label: "Long slash", mark: "\u0338", prefix: true },
  { id: "to", label: "Wave strike-through", mark: "\u0334", prefix: true },
  { id: "ll", label: "Low line", mark: "\u0332", prefix: false },
  { id: "dl", label: "Double low line", mark: "\u0333", prefix: false },
  { id: "ov", label: "Overline", mark: "\u0305", prefix: false },
  { id: "do", label: "Double overline", mark: "\u033f", prefix: false },
  { id: "x", label: "Crosses above", mark: "\u033d", prefix: false },
  /*
   * Group 2: all the other combining marks worth having ("as many as possible"), see extra() for their ids.
   * Less safe than everything above, know what you pick:
   *   - "above" and "below" contain real diacritics (acute, tilde, diaeresis, cedilla, dot below ...):
   *     decode() with such style removes them also from ordinary text written with separate (decomposed)
   *     accents. Letters with built in accent (one code point, the usual case) are not touched
   *   - "over two characters" marks join a character with the next one, the look is uneven
   *   - "symbols" (U+20D0 - U+20F0, U+0488, U+0489) are missing or misplaced in many fonts
   * Not added: U+0345 (changes with letter case), letters above (U+0363 - U+036F) and marks from blocks
   * hardly any font has (U+1AB0 - U+1AFF, U+1DC0 - U+1DFF).
   */
  // above
  extra(0x0300, "Grave above"),
  extra(0x0301, "Acute above"),
  extra(0x0302, "Circumflex above"),
  extra(0x0303, "Tilde above"),
  extra(0x0304, "Macron above"),
  extra(0x0306, "Breve above"),
  extra(0x0307, "Dot above"),
  extra(0x0308, "Two dots above"),
  extra(0x0309, "Hook above"),
  extra(0x030a, "Ring above"),
  extra(0x030b, "Double acute above"),
  extra(0x030c, "Caron above"),
  extra(0x030d, "Vertical line above"),
  extra(0x030e, "Double vertical line above"),
  extra(0x030f, "Double grave above"),
  extra(0x0310, "Candrabindu above"),
  extra(0x0311, "Inverted breve above"),
  extra(0x0312, "Turned comma above"),
  extra(0x0313, "Comma above"),
  extra(0x0314, "Reversed comma above"),
  extra(0x0315, "Comma above right"),
  extra(0x031a, "Left angle above"),
  extra(0x033e, "Vertical tilde above"),
  extra(0x0342, "Perispomeni above"),
  extra(0x0346, "Bridge above"),
  extra(0x034a, "Not tilde above"),
  extra(0x034b, "Homothetic above"),
  extra(0x034c, "Almost equal above"),
  extra(0x0350, "Right arrowhead above"),
  extra(0x0351, "Left half ring above"),
  extra(0x0352, "Fermata above"),
  extra(0x0357, "Right half ring above"),
  extra(0x0358, "Dot above right"),
  extra(0x035b, "Zigzag above"),
  // below
  extra(0x0316, "Grave below"),
  extra(0x0317, "Acute below"),
  extra(0x0318, "Left tack below"),
  extra(0x0319, "Right tack below"),
  extra(0x031c, "Left half ring below"),
  extra(0x031d, "Up tack below"),
  extra(0x031e, "Down tack below"),
  extra(0x031f, "Plus below"),
  extra(0x0320, "Minus below"),
  extra(0x0321, "Palatalized hook below"),
  extra(0x0322, "Retroflex hook below"),
  extra(0x0323, "Dot below"),
  extra(0x0325, "Ring below"),
  extra(0x0326, "Comma below"),
  extra(0x0327, "Cedilla"),
  extra(0x0328, "Ogonek"),
  extra(0x0329, "Vertical line below"),
  extra(0x032a, "Bridge below"),
  extra(0x032b, "Inverted double arch below"),
  extra(0x032c, "Caron below"),
  extra(0x032d, "Circumflex below"),
  extra(0x032e, "Breve below"),
  extra(0x032f, "Inverted breve below"),
  extra(0x0331, "Macron below"),
  extra(0x0339, "Right half ring below"),
  extra(0x033a, "Inverted bridge below"),
  extra(0x033b, "Square below"),
  extra(0x033c, "Seagull below"),
  extra(0x0348, "Double vertical line below"),
  extra(0x0349, "Left angle below"),
  extra(0x034d, "Left right arrow below"),
  extra(0x034e, "Up arrow below"),
  extra(0x0353, "X below"),
  extra(0x0354, "Left arrowhead below"),
  extra(0x0355, "Right arrowhead below"),
  extra(0x0356, "Right and up arrowhead below"),
  extra(0x0359, "Asterisk below"),
  extra(0x035a, "Double ring below"),
  // over two characters
  extra(0x035c, "Double breve below"),
  extra(0x035d, "Double breve above"),
  extra(0x035e, "Double macron above"),
  extra(0x0360, "Double tilde above"),
  extra(0x0361, "Double inverted breve above"),
  extra(0x0362, "Double right arrow below"),
  // symbols
  extra(0x20d2, "Long vertical line overlay", true),
  extra(0x20d3, "Short vertical line overlay", true),
  extra(0x20e5, "Backslash overlay", true),
  extra(0x20e6, "Double vertical stroke overlay", true),
  extra(0x20ea, "Left arrow overlay", true),
  extra(0x20eb, "Long double slash overlay", true),
  extra(0x20d6, "Left arrow above"),
  extra(0x20d7, "Right arrow above"),
  extra(0x20e1, "Left right arrow above"),
  extra(0x20db, "Three dots above"),
  extra(0x20dc, "Four dots above"),
  extra(0x20e9, "Wide bridge above"),
  extra(0x20f0, "Asterisk above"),
  extra(0x20e8, "Three dots below"),
  extra(0x20ee, "Left arrow below"),
  extra(0x20ef, "Right arrow below"),
  extra(0x20dd, "Enclosing circle"),
  extra(0x20de, "Enclosing square"),
  extra(0x20df, "Enclosing diamond"),
  extra(0x20e0, "Enclosing prohibition sign"),
  extra(0x20e3, "Enclosing keycap"),
  extra(0x20e4, "Enclosing triangle"),
  extra(0x0488, "Enclosing dots (Cyrillic hundred thousands)"),
  extra(0x0489, "Enclosing commas (Cyrillic millions)"),
];

/**
 * extra(0x0303, "Tilde above") -> { id: "303", label: "Tilde above", mark: "\u0303", prefix: false }
 * Style of the group 2 of STYLES. Its id is the hex code of the mark: unique without inventing a short name
 * for a hundred of marks, and it can't collide with the ids written by hand above (those have no digits).
 */
function extra(code: number, label: string, prefix = false): Style {
  return { id: code.toString(16), label, mark: String.fromCodePoint(code), prefix };
}

const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/**
 * decode(encode("ab", [STYLES[2], STYLES[3]]), [STYLES[2], STYLES[3]]) -> "ab"
 * Undoes encode() called with the same list: styles are taken from the last one to the first one.
 * Only the marks of the given styles are removed: marks of other styles might be a legitimate part of the text
 * (U+0324 and U+0330 are used as diacritics in some languages).
 */
export function decode(text: string, styles: Style[]): string {
  let out = text;
  for (const style of [...styles].reverse()) {
    out = out.replaceAll(style.mark, "");
  }
  return out;
}

/**
 * detect(encode("abc", [STYLES[2], STYLES[3]])) -> [STYLES[2], STYLES[3]], detect("abc") -> []
 * Guess of the list of styles a text was encoded with, in the order they were applied, so the result can be
 * given straight to decode(). Only a helper, it is allowed to be wrong and it prefers to say nothing:
 * a style is reported only when
 *   - its mark is there at least twice (single mark is more likely a diacritic than an encoded text)
 *   - its mark is on at least half of the visible characters (otherwise: text with diacritics, not an encoded one)
 * Empty list = nothing recognised.
 *
 * Order: every pass of encode() appends its mark after the marks of the previous passes, so the style applied
 * first is the closest to the letter. Styles are sorted by average position of their mark behind the letter.
 * (Text which went through Unicode normalisation might have the marks reordered: the list of styles is then
 * still right, their order might not be. It doesn't matter for decode().)
 */
export function detect(text: string): Style[] {
  const byMark = new Map(STYLES.map((style) => [style.mark, style]));
  const stats = new Map(STYLES.map((style) => [style, { count: 0, positions: 0, positioned: 0 }]));

  let visible = 0;
  for (const { segment } of segmenter.segment(text)) {
    if (segment.trim() !== "") visible += 1;

    const chars = [...segment];
    // mark standing alone (the one put in front of a line) says nothing about the order
    const hasLetter = !byMark.has(chars[0]);
    chars.forEach((char, index) => {
      const style = byMark.get(char);
      if (style) {
        const stat = stats.get(style)!;
        stat.count += 1;
        if (hasLetter) {
          stat.positions += index;
          stat.positioned += 1;
        }
      }
    });
  }

  const average = (style: Style) => {
    const stat = stats.get(style)!;
    return stat.positioned > 0 ? stat.positions / stat.positioned : 0;
  };

  return STYLES.filter((style) => {
    const { count } = stats.get(style)!;
    return count >= 2 && count * 2 >= visible;
  }).sort((a, b) => average(a) - average(b));
}

/**
 * encode("ab\nc", [STYLES[2]]) -> "a͟b͟\nc͟"
 * encode("ab", [STYLES[2], STYLES[3]]) -> "a͇͟b͇͟"
 * Styles are applied one after another, from the first one to the last one: every next one works on the
 * result of the previous one. Empty list = text returned as it is.
 * Marks of all given styles already present in the text are removed first, so encoding already encoded text
 * gives the same text, nothing is doubled.
 */
export function encode(text: string, styles: Style[]): string {
  let out = decode(text, styles);
  for (const style of styles) {
    out = encodeOne(out, style);
  }
  return out;
}

/**
 * One pass of encode().
 * Mark goes after a whole grapheme (emoji built from several code points stays in one piece, marks of
 * previous passes belong to the grapheme too). Line breaks are left alone. Marks of that style already present
 * are removed first, so encoding already encoded text doesn't double them.
 */
function encodeOne(text: string, style: Style): string {
  const clean = text.replaceAll(style.mark, "");
  let out = "";
  let lineStart = true;
  for (const { segment } of segmenter.segment(clean)) {
    if (segment === "\n" || segment === "\r" || segment === "\r\n") {
      out += segment;
      lineStart = true;
    } else {
      if (lineStart && style.prefix) out += style.mark;
      out += segment + style.mark;
      lineStart = false;
    }
  }
  return out;
}
