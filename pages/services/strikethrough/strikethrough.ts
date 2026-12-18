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
 *   encode("ab\nc", STYLES[2]); // "a͟b͟\nc͟"
 *   decode("a͟b͟\nc͟", STYLES[2]); // "ab\nc"
 *   detect(encode("ab\nc", STYLES[2])); // STYLES[2], null when not certain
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
 * decode("a͟b͟", STYLES[2]) -> "ab"
 * Only the mark of the given style is removed: marks of other styles might be a legitimate part of the text
 * (U+0324 and U+0330 are used as diacritics in some languages).
 */
export function decode(text: string, style: Style): string {
  return text.replaceAll(style.mark, "");
}

/**
 * detect("a͟b͟\nc͟") -> STYLES[2], detect("abc") -> null
 * Guess of the style a text was encoded with, used to preselect the style after paste. Only a helper:
 * it counts marks of every style and returns the winner only when it is clearly one style, otherwise null:
 *   - no marks, or just one (single mark is more likely a diacritic than an encoded text)
 *   - mixed styles: the second most frequent mark has more than half of the count of the first
 *   - marks on less than half of the visible characters (text with diacritics, not an encoded one)
 */
export function detect(text: string): Style | null {
  const counted = STYLES.map((style) => ({ style, count: text.split(style.mark).length - 1 })).sort(
    (a, b) => b.count - a.count
  );
  const [first, second] = counted;

  if (first.count < 2) return null;
  if (second.count * 2 > first.count) return null;

  let visible = 0;
  for (const { segment } of segmenter.segment(text)) {
    if (segment.trim() !== "") visible += 1;
  }
  if (first.count * 2 < visible) return null;

  return first.style;
}

/**
 * encode("ab\nc", STYLES[2]) -> "a͟b͟\nc͟"
 * Mark goes after a whole grapheme (emoji built from several code points stays in one piece).
 * Line breaks are left alone. Marks of that style already present are removed first,
 * so encoding already encoded text doesn't double them.
 */
export function encode(text: string, style: Style): string {
  const clean = decode(text, style);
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
