/*
  Unicode styler: "formatting" of plain text done only with Unicode characters (see ./README.md).

  Why: places which accept only plain text (titles, bios, commit messages, chats) can't carry bold, italic,
  monospace... But Unicode holds lookalike copies of latin letters and digits (Mathematical Alphanumeric
  Symbols, fullwidth forms, enclosed alphanumerics...) and combining marks (strikethrough, underline...).
  Swapping characters for those copies gives text which looks formatted and still is plain text.

  Used by ./index.html (loaded in the browser as native esm module: ./unicode-styler.js transpiled from this file,
  so no imports here) and tested by ./unicode-styler.test.ts.

  Two kinds of styles (list: STYLES):
    - "font": a character is replaced with its lookalike (a -> 𝐚). A character has one font at a time.
    - "mark": a combining character is appended after every character (a -> a̶). Marks can be stacked,
      also on top of a font.

  Main rule: only reversible transformations.
    - a character is transformed only when the style has its own, unique equivalent of it. Everything else
      (ą, punctuation, emoji, characters already in another font) stays as it is.
      E.g. "negative circled" has only capital letters, so small ones are not touched: mapping both a and A
      to 🅐 could not be reverted.
    - tables of all font styles are disjoint: a styled character belongs to exactly one style, so decode()
      never has to guess.
    - decode(encode(text, start, end, style), start, newEnd, style) === text, where
      newEnd = end + (encoded.length - text.length), holds when the section [start, end) of the source didn't
      already contain characters of that style (decode can't know which ones were there before).

  Indexes: start (inclusive) and end (exclusive) are UTF-16 indexes, the same as selectionStart / selectionEnd
  of a textarea. Most of the styled characters are surrogate pairs ("𝙸".length === 2), so the section gets
  longer after encode(): new end = end + (result.length - string.length). Out of range indexes are clamped,
  swapped ones are put in order, one pointing in the middle of a surrogate pair is moved outwards.

  API:
    encode(string, start, end, style)  section -> styled
    decode(string, start, end, style)  section -> plain, only characters of that one style are reverted
    apply(string, start, end, style)   what UI needs: font replaces any font of the section, mark is added
    reset(string, start, end)          removes all styles from the section (whole string by default)
*/

export type StyleKind = "font" | "mark";

export type Style = {
  // short id, argument "style" of encode() / decode()
  id: string;
  label: string;
  kind: StyleKind;
};

type Definition = Style & {
  // kind "font": plain -> styled and styled -> plain
  forward: Map<string, string>;
  backward: Map<string, string>;
  // kind "mark": the combining character
  mark: string;
};

const UPPER = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const LOWER = "abcdefghijklmnopqrstuvwxyz";
const DIGITS = "0123456789";

// pairs("abc", "ᴀʙᴄ"): a -> ᴀ, b -> ʙ, c -> ᴄ
function pairs(from: string, to: string): [string, string][] {
  const a = Array.from(from);
  const b = Array.from(to);
  if (a.length !== b.length) {
    throw new Error(`unicode-styler: pairs() of different length: ${from} (${a.length}) / ${to} (${b.length})`);
  }
  return a.map((ch, i) => [ch, b[i]]);
}

// run("ABC", 0x1d400): contiguous run of code points in the same order as characters of "from"
function run(from: string, first: number): [string, string][] {
  return Array.from(from).map((ch, i) => [ch, String.fromCodePoint(first + i)]);
}

const definitions: Definition[] = [];

function font(id: string, label: string, ...lists: [string, string][][]) {
  const forward = new Map<string, string>();
  for (const list of lists) {
    // later lists override earlier ones: used for "holes" of Mathematical Alphanumeric Symbols
    for (const [plain, styled] of list) forward.set(plain, styled);
  }
  const backward = new Map<string, string>();
  for (const [plain, styled] of forward) backward.set(styled, plain);
  definitions.push({ id, label, kind: "font", forward, backward, mark: "" });
}

function mark(id: string, label: string, codePoint: number) {
  definitions.push({
    id,
    label,
    kind: "mark",
    forward: new Map(),
    backward: new Map(),
    mark: String.fromCodePoint(codePoint),
  });
}

/*
  Mathematical Alphanumeric Symbols (U+1D400 - U+1D7FF): A, a, 0 are first code points of the runs.
  holes: letters which existed earlier in Letterlike Symbols block, their slots in the run are unassigned.
*/
function math(id: string, label: string, A: number, a: number, zero: number | null, holes: [string, string][] = []) {
  const lists = [run(UPPER, A), run(LOWER, a)];
  if (zero !== null) lists.push(run(DIGITS, zero));
  font(id, label, ...lists, holes);
}

math("b", "Bold", 0x1d400, 0x1d41a, 0x1d7ce);
math("i", "Italic", 0x1d434, 0x1d44e, null, pairs("h", "ℎ"));
math("bi", "Bold italic", 0x1d468, 0x1d482, null);
math("ss", "Sans-serif", 0x1d5a0, 0x1d5ba, 0x1d7e2);
math("ssb", "Sans-serif bold", 0x1d5d4, 0x1d5ee, 0x1d7ec);
math("ssi", "Sans-serif italic", 0x1d608, 0x1d622, null);
math("ssbi", "Sans-serif bold italic", 0x1d63c, 0x1d656, null);
math("mo", "Monospace", 0x1d670, 0x1d68a, 0x1d7f6);
math("sc", "Script", 0x1d49c, 0x1d4b6, null, pairs("BEFHILMRego", "ℬℰℱℋℐℒℳℛℯℊℴ"));
math("bsc", "Bold script", 0x1d4d0, 0x1d4ea, null);
math("fr", "Fraktur", 0x1d504, 0x1d51e, null, pairs("CHIRZ", "ℭℌℑℜℨ"));
math("bfr", "Bold fraktur", 0x1d56c, 0x1d586, null);
math("ds", "Double-struck", 0x1d538, 0x1d552, 0x1d7d8, pairs("CHNPQRZ", "ℂℍℕℙℚℝℤ"));

// all printable ascii except space: ! (U+0021) ... ~ (U+007E) -> U+FF01 ... U+FF5E
font(
  "fw",
  "Fullwidth",
  run(
    Array.from({ length: 94 }, (_, i) => String.fromCodePoint(0x21 + i)).join(""),
    0xff01,
  ),
);
font("ci", "Circled", run(UPPER, 0x24b6), run(LOWER, 0x24d0), run("123456789", 0x2460), pairs("0", "⓪"));
// capital letters only: there are no negative circled small letters
font("nci", "Negative circled", run(UPPER, 0x1f150), run("123456789", 0x2776), pairs("0", "⓿"));
// capital letters only
font("sq", "Squared", run(UPPER, 0x1f130));
font("pa", "Parenthesized", run(UPPER, 0x1f110), run(LOWER, 0x249c), run("123456789", 0x2474));
// no small capital x
font("smc", "Small capitals", pairs("abcdefghijklmnopqrstuvwyz", "ᴀʙᴄᴅᴇꜰɢʜɪᴊᴋʟᴍɴᴏᴘꞯʀꜱᴛᴜᴠᴡʏᴢ"));
// only letters which have superscript form in commonly available fonts
font(
  "sup",
  "Superscript",
  pairs("ABDEGHIJKLMNOPRTUVW", "ᴬᴮᴰᴱᴳᴴᴵᴶᴷᴸᴹᴺᴼᴾᴿᵀᵁⱽᵂ"),
  pairs("abcdefghijklmnoprstuvwxyz", "ᵃᵇᶜᵈᵉᶠᵍʰⁱʲᵏˡᵐⁿᵒᵖʳˢᵗᵘᵛʷˣʸᶻ"),
  pairs("0123456789+-=()", "⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾"),
);
font("sub", "Subscript", pairs("aehijklmnoprstuvx", "ₐₑₕᵢⱼₖₗₘₙₒₚᵣₛₜᵤᵥₓ"), pairs("0123456789+-=()", "₀₁₂₃₄₅₆₇₈₉₊₋₌₍₎"));

mark("st", "Strikethrough", 0x0336);
mark("sl", "Slash through", 0x0338);
mark("un", "Underline", 0x0332);
mark("dun", "Double underline", 0x0333);
mark("ov", "Overline", 0x0305);

// public list, in the order for UI
export const STYLES: Style[] = definitions.map(({ id, label, kind }) => ({ id, label, kind }));

function find(style: string): Definition {
  const found = definitions.find((item) => item.id === style);
  if (found) return found;
  throw new Error(`unicode-styler: unknown style "${style}", known: ${definitions.map((item) => item.id).join(", ")}`);
}

// index between two halves of a surrogate pair (in the middle of one character)
function insidePair(string: string, index: number): boolean {
  if (index <= 0 || index >= string.length) return false;
  const high = string.charCodeAt(index - 1);
  const low = string.charCodeAt(index);
  return high >= 0xd800 && high <= 0xdbff && low >= 0xdc00 && low <= 0xdfff;
}

// Clamps to the string and puts in order. A boundary in the middle of a surrogate pair is moved outwards,
// so the section always holds whole characters (half of a pair can't be styled nor reverted).
function range(string: string, start: number, end: number): [number, number] {
  const clamp = (value: number) => Math.min(Math.max(Math.trunc(Number(value)) || 0, 0), string.length);
  let a = clamp(start);
  let b = clamp(end);
  if (a > b) [a, b] = [b, a];
  if (insidePair(string, a)) a -= 1;
  if (insidePair(string, b)) b += 1;
  return [a, b];
}

// replaces section [start, end) with result of the callback
function section(string: string, start: number, end: number, fn: (part: string) => string): string {
  const [from, to] = range(string, start, end);
  return string.slice(0, from) + fn(string.slice(from, to)) + string.slice(to);
}

// character by character (code points, not UTF-16 units) through the table
function translate(part: string, table: Map<string, string>): string {
  return Array.from(part, (ch) => table.get(ch) ?? ch).join("");
}

let segmenter: Intl.Segmenter | null = null;

// Mark goes after every grapheme cluster (not code point): this way it doesn't break emoji sequences
// and letters with accents. Line breaks get no mark.
function addMark(part: string, markChar: string): string {
  if (segmenter === null) segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
  let out = "";
  for (const { segment } of segmenter.segment(part)) {
    const lineBreak = /^[\r\n]+$/.test(segment);
    out += lineBreak ? segment : segment + markChar;
  }
  return out;
}

/*
  Styles section [start, end) of the string.

  encode("1996 INDIGO RELAY", 0, 4, "mo")   -> "𝟷𝟿𝟿𝟼 INDIGO RELAY"
  encode("abc", 1, 2, "b")                  -> "a𝐛c"
  encode("abc", 0, 3, "st")                 -> "a̶b̶c̶"
  encode("ąb!", 0, 3, "b")                  -> "ą𝐛!"   (no bold ą nor !: left as they are)
  encode("abc", 0, 3, "nope")               -> throws

  Mark styles are idempotent: the mark already present in the section is not added the second time.
*/
export function encode(string: string, start: number, end: number, style: string): string {
  const definition = find(style);
  return section(string, start, end, (part) => {
    if (definition.kind === "mark") {
      return addMark(part.replaceAll(definition.mark, ""), definition.mark);
    }
    return translate(part, definition.forward);
  });
}

/*
  Reverts given style in section [start, end) of the string. Characters of other styles are not touched.

  decode("𝟷𝟿𝟿𝟼 INDIGO", 0, 8, "mo")   -> "1996 INDIGO"   (4 characters, 8 UTF-16 units)
  decode("𝐚𝐛", 0, 4, "i")             -> "𝐚𝐛"            (it is bold, not italic)
  decode("a̶b̶c̶", 0, 6, "st")          -> "abc"
*/
export function decode(string: string, start: number, end: number, style: string): string {
  const definition = find(style);
  return section(string, start, end, (part) => {
    if (definition.kind === "mark") {
      return part.replaceAll(definition.mark, "");
    }
    return translate(part, definition.backward);
  });
}

/*
  Removes all styles (or only of given kind) from section [start, end), whole string by default.

  reset("𝐚𝐛̶ 𝙲")                  -> "ab C"
  reset("𝐚𝐛̶", 0, 5, "font")      -> "ab̶"
*/
export function reset(string: string, start: number = 0, end: number = string.length, kind?: StyleKind): string {
  return section(string, start, end, (part) => {
    let out = part;
    for (const definition of definitions) {
      if (kind === undefined || definition.kind === kind) {
        out = decode(out, 0, out.length, definition.id);
      }
    }
    return out;
  });
}

/*
  What happens when user picks a style for selected text:
    - font: other fonts are removed from the section first (a character has one font), marks stay
    - mark: added on top of whatever is there

  apply("𝐚𝐛̶c", 0, 6, "i")   -> "𝑎𝑏̶𝑐"
*/
export function apply(string: string, start: number, end: number, style: string): string {
  const definition = find(style);
  return section(string, start, end, (part) => {
    const base = definition.kind === "font" ? reset(part, 0, part.length, "font") : part;
    return encode(base, 0, base.length, style);
  });
}
