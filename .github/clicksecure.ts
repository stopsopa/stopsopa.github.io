/**
 * Injects given html (replacement) just before the last </body> of each given file.
 * Used by .github/clicksecure.sh
 *
 * Executed directly by node (native type stripping), no transpilation needed.
 *
 * List of files is read from stdin (one path per line, empty lines ignored), to process all of them
 * in one node process. Before it was one node process per file, and starting node few hundred times
 * was taking ~10s of the build in github actions.
 *
 * node .github/clicksecure.ts "<script>...</script>" <<< "pages/a/index.html"
 *
 * find pages -type f -name "*.html" | node .github/clicksecure.ts "<script>...</script>"
 */
import fs from "node:fs";

const log = console.log;

const replacement: string | undefined = process.argv[2];

const msg = (ms: string): string => `clicksecure.ts ${ms}`;

const th = (ms: string): Error => new Error(msg(`error: ${ms}`));

if (typeof replacement !== "string") {
  throw th(`replacement is not specified, provide using first argument to this script`);
}

// 0 - file descriptor of stdin
const files: string[] = fs
  .readFileSync(0, "utf8")
  .split("\n")
  .map((file) => file.trim())
  .filter(Boolean);

if (files.length === 0) {
  throw th(`list of target files is empty, provide it through stdin, one path per line`);
}

/**
 * from: https://www.30secondsofcode.org/js/s/replace-last-occurrence/
 */
const replaceLast = (str: string, pattern: string | RegExp, replacement: string): string => {
  const match = typeof pattern === "string" ? pattern : (str.match(new RegExp(pattern.source, "g")) || []).slice(-1)[0];
  if (!match) return str;
  const last = str.lastIndexOf(match);
  return last !== -1 ? `${str.slice(0, last)}${replacement}${str.slice(last + match.length)}` : str;
};

for (const file of files) {
  if (!fs.existsSync(file)) {
    throw th(`file >${file}< doesn't exist`);
  }

  const content = fs.readFileSync(file, "utf8").toString();

  const newContent = replaceLast(content, /(<\/body>)/, `  ${replacement}\n  </body>`);

  fs.writeFileSync(file, newContent);

  log(msg(`file >${file}< saved...`));
}
