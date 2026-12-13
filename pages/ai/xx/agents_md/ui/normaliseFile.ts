/**
 * Path of a snippet as typed by a human -> the path which is sent to the server (field "file" of the form of
 * a snippet, FileField.tsx). The user types whatever is convenient ("My notes / Zażółć gęślą jaźń"), the form
 * shows live what it will become and sends that.
 *
 *   normaliseFile("  /my dir//Zażółć   gęślą.MD/ ")   // "my_dir/Zazolc_gesla.MD"
 *   normaliseFile("React Hooks")                       // "React_Hooks.md"
 *   normaliseFile("css/nesting.md")                    // "css/nesting.md"      (a valid path stays as it is)
 *   normaliseFile("   ")                               // ""                    (nothing typed: nothing, not ".md")
 *
 * Steps:
 *   1. split by "/"
 *   2. every segment: trimmed (white characters; "/" can't be there after the split, and empty segments -
 *      from "/" at the ends or repeated - are dropped, so any number of "/" on the edges disappears)
 *   3. every run of white characters inside of a segment -> one "_"
 *   4. regional characters -> the closest ascii character (ą -> a, Ł -> L, ß -> ss ...), see toAscii()
 *   5. joined back with "/"
 *   6. ".md" added at the end, unless it is already there (any case: ".MD" is kept as typed)
 * The case of letters is never changed here (the button next to the field does that: flipCase()).
 *
 * Not done here: characters the server doesn't allow in a path at all (anything except letters, digits, "_", "-",
 * "." and "/" - ../matcher/src/crud.rs validate_file()). notAllowed() lists them, the field shows them live.
 */

// letters which have no decomposition in unicode (NFD doesn't split them into a letter + a mark)
const SPECIAL: Record<string, string> = {
  ł: "l",
  Ł: "L",
  ø: "o",
  Ø: "O",
  đ: "d",
  Đ: "D",
  ß: "ss",
  ẞ: "SS",
  æ: "ae",
  Æ: "AE",
  œ: "oe",
  Œ: "OE",
  þ: "th",
  Þ: "TH",
  ð: "d",
  Ð: "D",
  ı: "i",
};

/**
 * Regional characters -> the closest ascii ones, the case is kept:
 *   toAscii("Zażółć gęślą jaźń")   // "Zazolc gesla jazn"
 *   toAscii("Straße Ærø")          // "Strasse AEro"
 * NFD splits a letter with a mark into the letter and the mark (ą -> a + ogonek), the marks are removed.
 * Letters which are not built that way come from the table above. Anything else stays as it is.
 */
export function toAscii(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^\u0000-\u007f]/g, (char) => SPECIAL[char] ?? char);
}

// steps 1 - 5 of the top comment: everything except ".md"
function segments(text: string): string {
  return text
    .split("/")
    .map((segment) => toAscii(segment.trim().replace(/\s+/g, "_")))
    .filter((segment) => segment !== "")
    .join("/");
}

export function normaliseFile(text: string): string {
  const path = segments(text);

  if (path === "") {
    return "";
  }

  return /\.md$/i.test(path) ? path : `${path}.md`;
}

/**
 * What is typed so far, in the form the paths of the library have - for looking up suggestions (existing
 * directories / files starting with it) while the path is still being typed. The same as normaliseFile(), but:
 *   - no ".md" is added: "css/nes" has to find "css/nesting.md"
 *   - "/" at the end is kept: "my dir/" means "what is inside of my_dir/"
 *
 *   normalisePrefix("My Dir/Zaż")   // "My_Dir/Zaz"
 *   normalisePrefix("my dir / ")    // "my_dir/"
 *   normalisePrefix("  ")           // ""
 */
export function normalisePrefix(text: string): string {
  const path = segments(text);

  return path !== "" && /\/\s*$/.test(text) ? `${path}/` : path;
}

/**
 * Characters of a (normalised) path which the server refuses, each once, in the order they appear:
 *   notAllowed("css/a(b)&c.md")   // ["(", ")", "&"]
 *   notAllowed("css/a.md")        // []
 */
export function notAllowed(path: string): string[] {
  return [...new Set(path.match(/[^A-Za-z0-9_\-./]/g) ?? [])];
}

/**
 * Button "aA" next to the field: flips the case of what is typed, between two forms:
 *   anything which is not all lowercase  -> everything lowercase
 *   all lowercase                        -> the file name (last segment, without ".md") uppercase, the rest as it is
 *
 *   flipCase("Style/React Hooks.md")   // "style/react hooks.md"
 *   flipCase("style/react hooks.md")   // "style/REACT HOOKS.md"
 *   flipCase("style/REACT HOOKS.md")   // "style/react hooks.md"     ... and so on
 *
 * Works on the text as typed (not normalised), so the field keeps what the user wrote, only in another case.
 */
export function flipCase(text: string): string {
  if (text !== text.toLowerCase()) {
    return text.toLowerCase();
  }

  const slash = text.lastIndexOf("/");

  const dir = text.slice(0, slash + 1);

  const name = text.slice(slash + 1);

  // ".md" at the end (with white characters after it, still being typed) is not a part of the name
  const extension = name.match(/\.md\s*$/i)?.[0] ?? "";

  return `${dir}${name.slice(0, name.length - extension.length).toUpperCase()}${extension}`;
}
