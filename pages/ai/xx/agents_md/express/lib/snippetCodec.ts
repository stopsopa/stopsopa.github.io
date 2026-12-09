/**
 * Snippet file <-> object, both ways:
 *
 *   decodeSnippet(content) - file content -> { meta, body } (null when there is no valid metadata section)
 *   encodeSnippet(object)  - { meta, body } -> file content
 *
 * File format (rules the same as in matcher: ../../matcher/MATCHER.md "Metadata section of a snippet"):
 *
 *   ---
 *   description: Some description of this snippet
 *   created: 2025-06-10 12:50:40
 *   ---
 *
 *   body
 *
 * Decoding:
 *   - optional leading separator (line of 3 or more dashes, only whitespace before it)
 *   - some text is required in the metadata, "key: value" lines are read, other lines are ignored
 *   - yaml list: "key:" with nothing behind it followed by "- item" lines is read as "key: item, item"
 *     (that is how tags can be written in the front matter)
 *   - the first separator after that text closes the section, next separators are part of the body
 *   - empty lines at the beginning and at the end of the body are removed
 *
 * Encoding always writes the form with the leading separator (prettier safe, see MATCHER.md WARNING),
 * one empty line after the closing separator and a new line at the end of the file.
 * Round trip: decodeSnippet(encodeSnippet(x)) gives back x (keys/values trimmed, null/undefined values skipped,
 * body without empty lines around).
 *
 *   decodeSnippet("---\ndescription: x\ncreated: 2025-06-10\n---\n\nbody\n")
 *     -> { meta: { description: "x", created: "2025-06-10" }, body: "body" }
 *   decodeSnippet("just text") -> null
 *   decodeSnippet("---\ntags:\n  - ts\n  - node.js\n---\nbody")
 *     -> { meta: { tags: "ts, node.js" }, body: "body" }
 *
 *   encodeSnippet({ meta: { description: "x", created: null }, body: "body" })
 *     -> "---\ndescription: x\n---\n\nbody\n"
 *   encodeSnippet({ meta: {}, body: "body" }) -> throws (metadata section can't be empty)
 */

export type Snippet = {
  meta: Record<string, string>;
  body: string;
};

// meta accepted by encodeSnippet: null / undefined values are skipped
export type SnippetInput = {
  meta: Record<string, string | null | undefined>;
  body: string;
};

// separator of the metadata section: line with only 3 or more dashes (whitespace around is ignored)
const isSeparator = (line: string) => /^\s*-{3,}\s*$/.test(line);

// removes empty (whitespace only) lines from the beginning and from the end
function trimEmptyLines(lines: string[]): string[] {
  const result = [...lines];

  while (result.length > 0 && result[0].trim() === "") {
    result.shift();
  }

  while (result.length > 0 && result[result.length - 1].trim() === "") {
    result.pop();
  }

  return result;
}

const th = (msg: string) => new Error(`snippetCodec.ts encodeSnippet error: ${msg}`);

/**
 * File content -> { meta, body }.
 * Returns null when there is no valid metadata section (matcher reports such snippet as an error).
 */
export function decodeSnippet(content: string): Snippet | null {
  const lines = content.split(/\r?\n/);

  let i = 0;

  while (i < lines.length && lines[i].trim() === "") {
    i += 1;
  }

  if (i < lines.length && isSeparator(lines[i])) {
    i += 1;
  }

  const meta: Record<string, string> = {};

  let hasText = false;

  // key which had no value: "- item" lines which follow are its elements
  let listKey: string | null = null;

  for (; i < lines.length; i += 1) {
    if (isSeparator(lines[i])) {
      break;
    }

    if (lines[i].trim() !== "") {
      hasText = true;
    }

    // checked before "key: value": element of a list can have ":" inside
    const item = lines[i].match(/^\s*-\s+(.*?)\s*$/);

    if (item && listKey !== null) {
      meta[listKey] = meta[listKey] === "" ? item[1] : `${meta[listKey]}, ${item[1]}`;

      continue;
    }

    const m = lines[i].match(/^\s*([^:]+?)\s*:\s*(.*?)\s*$/);

    if (m) {
      meta[m[1]] = m[2];

      listKey = m[2] === "" ? m[1] : null;
    }
  }

  // no closing separator or nothing between separators
  if (i >= lines.length || !hasText) {
    return null;
  }

  return { meta, body: trimEmptyLines(lines.slice(i + 1)).join("\n") };
}

/**
 * { meta, body } -> file content.
 * Throws when meta can't be written so that decodeSnippet reads it back the same:
 * no entries, key empty / with ":" / with new line, value with new line.
 */
export function encodeSnippet({ meta, body }: SnippetInput): string {
  const metaLines: string[] = [];

  for (const [rawKey, rawValue] of Object.entries(meta)) {
    if (rawValue === null || rawValue === undefined) {
      continue;
    }

    const key = rawKey.trim();

    const value = String(rawValue).trim();

    if (key === "" || key.includes(":") || /[\r\n]/.test(key)) {
      throw th(`invalid meta key >${rawKey}< (can't be empty, can't contain ':' or new line)`);
    }

    if (/[\r\n]/.test(value)) {
      throw th(`invalid value of meta key >${key}< (can't contain new line)`);
    }

    metaLines.push(`${key}: ${value}`);
  }

  if (metaLines.length === 0) {
    throw th(`meta is empty (metadata section needs at least one "key: value" line)`);
  }

  const bodyLines = trimEmptyLines(body.split(/\r?\n/));

  return ["---", ...metaLines, "---", "", ...bodyLines].join("\n") + "\n";
}
