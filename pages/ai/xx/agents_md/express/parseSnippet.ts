/**
 * Splits content of a snippet into metadata ("key: value" lines) and body.
 * Rules of the metadata section are the same as in matcher (../matcher/MATCHER.md "Metadata section of a snippet"):
 *   - optional leading separator (line of 3 or more dashes, only whitespace before it)
 *   - some text is required
 *   - the first separator after that text closes the section, next separators are part of the body
 *   - empty lines at the beginning and at the end of the body are removed
 *
 * Returns null when there is no valid metadata section (matcher reports such snippet as an error).
 *
 *   parseSnippet("---\ndescription: x\ncreated: 2025-06-10\n---\n\nbody\n")
 *     -> { meta: { description: "x", created: "2025-06-10" }, body: "body" }
 *   parseSnippet("just text") -> null
 */
export type ParsedSnippet = {
  meta: Record<string, string>;
  body: string;
};

// separator of the metadata section: line with only 3 or more dashes (whitespace around is ignored)
const isSeparator = (line: string) => /^\s*-{3,}\s*$/.test(line);

export default function parseSnippet(content: string): ParsedSnippet | null {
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

  for (; i < lines.length; i += 1) {
    if (isSeparator(lines[i])) {
      break;
    }

    if (lines[i].trim() !== "") {
      hasText = true;
    }

    const m = lines[i].match(/^\s*([^:]+?)\s*:\s*(.*?)\s*$/);

    if (m) {
      meta[m[1]] = m[2];
    }
  }

  // no closing separator or nothing between separators
  if (i >= lines.length || !hasText) {
    return null;
  }

  const body = lines.slice(i + 1);

  while (body.length > 0 && body[0].trim() === "") {
    body.shift();
  }

  while (body.length > 0 && body[body.length - 1].trim() === "") {
    body.pop();
  }

  return { meta, body: body.join("\n") };
}
