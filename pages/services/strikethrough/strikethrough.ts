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
   * Beyond the replicated page. Only marks from the basic "Combining Diacritical Marks" block (U+0300 - U+036F),
   * which practically every font draws properly, and which are not common diacritics of real languages
   * (so decode() and detect() are not confused by ordinary text). Deliberately not added:
   *   - enclosing marks and arrows (U+20D0 - U+20F0): missing or misplaced in many fonts
   *   - tilde / dot / diaeresis above, dot below (U+0303, U+0307, U+0308, U+0323): real diacritics
   *   - double tilde / breve / macron above (U+0360, U+035D, U+035E): join two characters, uneven look
   */
  { id: "ss", label: "Short strike-through", mark: "\u0335", prefix: true },
  { id: "ls", label: "Long slash", mark: "\u0338", prefix: true },
  { id: "to", label: "Wave strike-through", mark: "\u0334", prefix: true },
  { id: "ll", label: "Low line", mark: "\u0332", prefix: false },
  { id: "dl", label: "Double low line", mark: "\u0333", prefix: false },
  { id: "ov", label: "Overline", mark: "\u0305", prefix: false },
  { id: "do", label: "Double overline", mark: "\u033f", prefix: false },
  { id: "x", label: "Crosses above", mark: "\u033d", prefix: false },
];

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
