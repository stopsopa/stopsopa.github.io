/**
 * Makes sure vite config has given globs in server.watch.ignored. Adds only what is missing, in place:
 * nothing existing is rewritten, comments and formatting stay untouched.
 *
 * Why: ./__linked (created by "ai linkrepo") holds symlinks to whole other repositories. Watcher of vite dev server
 * follows symlinks, so without ignoring it crawls all of them (node at 140% of cpu, gigabytes of memory,
 * every request waiting hundreds of ms). build/ and cdn/ are products of the build - no reason to watch them too.
 *
 * Used by linkrepo_vite_patch.sh (next to this file), which is a step of "ai linkrepo". Design: linkrepo.md
 *
 * Vite config is code (ts / js), not data, so it can't be parsed and printed back. Decision the same as for
 * bash/node/json/jsonInPlace.ts: no library, own small scanner which finds only POSITIONS of things
 * and missing pieces are inserted to the text at these positions.
 *
 * Steps:
 *   1. mask(): copy of the source with comments, content of strings / template literals and regex literals
 *      blanked (the same length), so brackets and commas found in it are real code
 *   2. find object literal of the config, supported shapes:
 *        defineConfig({ ... })
 *        defineConfig(() => ({ ... }))   defineConfig(async ({ mode }) => ({ ... }))
 *        defineConfig(() => { ...; return { ... } })      (first "return {" after defineConfig)
 *        export default { ... }
 *        module.exports = { ... }
 *        const config = { ... }  +  defineConfig(config) / export default config / module.exports = config
 *          (also let / var and with a type: "const config: UserConfig = {")
 *   3. walk server -> watch -> ignored, the first missing level is added with everything below it:
 *        no server            -> server: { watch: { ignored: [...] } } added as first property of the config
 *        no server.watch      -> watch: { ignored: [...] } added as first property of server
 *        no ignored           -> ignored: [...] added as first property of watch
 *        ignored is an array  -> missing elements added after its last element
 *      Element counts as present only when it is exactly the same string literal.
 *   4. anything not being literal on the way (server: someVariable, watch: null, ignored: "one glob",
 *      config object not found ...) = error, nothing is guessed, has to be added by hand
 *   5. write: result is analysed again before saving, still something missing = nothing written
 *
 * Usage:
 *   node linkrepo_vite_patch.ts check path/to/vite.config.ts   # only report (stdout), file not touched
 *   node linkrepo_vite_patch.ts write path/to/vite.config.ts   # add what is missing
 *
 * Exit code:
 *   0  - everything is in place (check: nothing to add, write: added or nothing to add)
 *   10 - check only: something is missing and can be added, report says what and where
 *   1  - error: can't read / write the file or config has shape not supported (report says which)
 *
 * Test it on a copy:
 *   cp vite.config.ts /tmp/vite.config.ts
 *   NODE_OPTIONS= node pages/ai/xx/linkrepo/linkrepo_vite_patch.ts check /tmp/vite.config.ts; echo "exit: ${?}"
 *   NODE_OPTIONS= node pages/ai/xx/linkrepo/linkrepo_vite_patch.ts write /tmp/vite.config.ts; diff vite.config.ts /tmp/vite.config.ts
 */
import fs from "node:fs";

// what has to be in server.watch.ignored
const REQUIRED = ["**/__linked/**", "**/build/**", "**/cdn/**"];

// added above "ignored" when it is created by this tool (not when only elements are appended)
const COMMENT =
  "// __linked/ holds symlinks to other repositories (ai linkrepo): the watcher follows symlinks, without this it crawls all of them. build/ and cdn/ are products of the build";

type Edit = { start: number; end: number; text: string };

type Prop = { keyStart: number; valueStart: number };

type Analysis = {
  status: "ok" | "add" | "error";
  report: string[];
  edits: Edit[];
};

/**
 * Index just after closing backtick of template literal starting at i (src[i] is the backtick).
 * ${ ... } can contain nested template literals.
 */
function templateEnd(src: string, i: number): number {
  let j = i + 1;

  while (j < src.length) {
    if (src[j] === "\\") {
      j += 2;
    } else if (src[j] === "`") {
      return j + 1;
    } else if (src[j] === "$" && src[j + 1] === "{") {
      let depth = 1;

      j += 2;

      while (j < src.length && depth > 0) {
        if (src[j] === "`") {
          j = templateEnd(src, j);

          continue;
        }

        if (src[j] === "{") {
          depth += 1;
        } else if (src[j] === "}") {
          depth -= 1;
        }

        j += 1;
      }
    } else {
      j += 1;
    }
  }

  return src.length;
}

/**
 * Copy of the source of exactly the same length (positions match the original) where:
 *   comments                     -> spaces
 *   content of '...' "..." `...` -> spaces (quotes stay)
 *   body of regex literal        -> underscores (slashes stay)
 * New lines are never replaced. After that brackets, commas and colons found in the result are real code.
 */
function mask(src: string): string {
  const out = src.split("");

  const n = src.length;

  const fill = (from: number, to: number, char: string) => {
    for (let k = from; k < to && k < n; k += 1) {
      if (out[k] !== "\n") {
        out[k] = char;
      }
    }
  };

  // last not white character of code: tells regex literal from division
  let prev = "";

  let i = 0;

  while (i < n) {
    const c = src[i];

    const d = src[i + 1];

    if (c === "/" && d === "/") {
      let j = src.indexOf("\n", i);

      if (j === -1) {
        j = n;
      }

      fill(i, j, " ");

      i = j;

      continue;
    }

    if (c === "/" && d === "*") {
      let j = src.indexOf("*/", i + 2);

      j = j === -1 ? n : j + 2;

      fill(i, j, " ");

      i = j;

      continue;
    }

    if (c === '"' || c === "'") {
      let j = i + 1;

      while (j < n && src[j] !== c && src[j] !== "\n") {
        if (src[j] === "\\") {
          j += 1;
        }

        j += 1;
      }

      fill(i + 1, j, " ");

      i = j + 1;

      prev = c;

      continue;
    }

    if (c === "`") {
      const j = templateEnd(src, i);

      fill(i + 1, j - 1, " ");

      i = j;

      prev = c;

      continue;
    }

    if (c === "/" && (prev === "" || "(,=:[!&|?{};+-*%<>~^".includes(prev))) {
      let j = i + 1;

      let inClass = false;

      while (j < n && src[j] !== "\n") {
        if (src[j] === "\\") {
          j += 2;

          continue;
        }

        if (src[j] === "[") {
          inClass = true;
        } else if (src[j] === "]") {
          inClass = false;
        } else if (src[j] === "/" && !inClass) {
          break;
        }

        j += 1;
      }

      // closing slash found in the same line = regex literal, otherwise it was something else: leave it
      if (j < n && src[j] === "/") {
        fill(i + 1, j, "_");

        i = j + 1;

        prev = "/";

        continue;
      }
    }

    if (!/\s/.test(c)) {
      prev = c;
    }

    i += 1;
  }

  return out.join("");
}

/**
 * Index of bracket closing the one at "open" ( ( [ { ), -1 when not found. m = masked source.
 */
function matchClose(m: string, open: number): number {
  let depth = 0;

  for (let i = open; i < m.length; i += 1) {
    if ("([{".includes(m[i])) {
      depth += 1;
    } else if (")]}".includes(m[i])) {
      depth -= 1;

      if (depth === 0) {
        return i;
      }
    }
  }

  return -1;
}

/**
 * Finds property "name" (name: ... or "name": ...) being direct child of object literal opening at objOpen.
 * Properties of nested objects are not considered. Returns position of the key and of the first character of the value.
 */
function findProp(src: string, m: string, objOpen: number, name: string): Prop | null {
  const objClose = matchClose(m, objOpen);

  const identifier = /[A-Za-z_$][\w$]*/y;

  let depth = 0;

  // true right after "{" or "," of the object itself: the place where a key can start
  let expectKey = true;

  let i = objOpen + 1;

  while (i < objClose) {
    const c = m[i];

    if (/\s/.test(c)) {
      i += 1;

      continue;
    }

    if (depth === 0 && expectKey) {
      let key = "";

      let end = -1;

      identifier.lastIndex = i;

      const found = identifier.exec(m);

      if (found) {
        key = found[0];

        end = i + key.length;
      } else if (c === '"' || c === "'") {
        const close = m.indexOf(c, i + 1);

        if (close !== -1) {
          key = src.slice(i + 1, close);

          end = close + 1;
        }
      }

      if (end !== -1) {
        expectKey = false;

        const rest = /^\s*:\s*/.exec(m.slice(end, objClose));

        if (rest && key === name) {
          return { keyStart: i, valueStart: end + rest[0].length };
        }

        i = end;

        continue;
      }
    }

    if ("([{".includes(c)) {
      depth += 1;
    } else if (")]}".includes(c)) {
      depth -= 1;
    }

    expectKey = depth === 0 && c === ",";

    i += 1;
  }

  return null;
}

/**
 * Finds "{" of the object literal with vite config. Supported shapes: see comment at the top of the file.
 */
function findConfigObject(m: string): { open: number; how: string } | null {
  const shapes: { how: string; reg: RegExp }[] = [
    { how: "defineConfig({ ... })", reg: /defineConfig\s*\(\s*\{/ },
    {
      how: "defineConfig(() => ({ ... }))",
      reg: /defineConfig\s*\(\s*(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>\s*\(\s*\{/,
    },
    { how: "export default { ... }", reg: /export\s+default\s*\{/ },
    { how: "module.exports = { ... }", reg: /module\.exports\s*=\s*\{/ },
  ];

  for (const { how, reg } of shapes) {
    const found = reg.exec(m);

    if (found) {
      return { open: found.index + found[0].length - 1, how };
    }
  }

  // function with body: first "return {" but only inside parentheses of defineConfig( ... ),
  // so "return {" of some helper function defined after it is never taken
  const call = /defineConfig\s*\(/.exec(m);

  if (call) {
    const open = call.index + call[0].length - 1;

    const close = matchClose(m, open);

    const found = /\breturn\s*\{/.exec(m.slice(open, close === -1 ? open : close));

    if (found) {
      return { open: open + found.index + found[0].length - 1, how: "defineConfig(() => { ... return { ... } })" };
    }
  }

  // config kept in a variable: name of the variable is taken from the place where it is handed over to vite,
  // then its declaration with object literal is searched
  const used =
    /defineConfig\s*\(\s*([A-Za-z_$][\w$]*)\s*\)/.exec(m) ||
    /export\s+default\s+([A-Za-z_$][\w$]*)\s*(?:;|$)/m.exec(m) ||
    /module\.exports\s*=\s*([A-Za-z_$][\w$]*)\s*(?:;|$)/m.exec(m);

  if (used) {
    const name = used[1].replace(/\$/g, "\\$");

    // "[^=;{]*" is optional type annotation (": any", ": UserConfig")
    const declared = new RegExp(`\\b(?:const|let|var)\\s+${name}\\b[^=;{]*=\\s*\\{`).exec(m);

    if (declared) {
      return { open: declared.index + declared[0].length - 1, how: `const ${used[1]} = { ... }` };
    }
  }

  return null;
}

// whitespace at the beginning of the line in which position pos is
function lineIndent(src: string, pos: number): string {
  const start = src.lastIndexOf("\n", pos - 1) + 1;

  return /^[ \t]*/.exec(src.slice(start))![0];
}

// one level of indentation used in the file: taken from the first indented line, two spaces when there is none
function indentUnit(src: string): string {
  const found = /^([ \t]+)\S/m.exec(src);

  if (found) {
    return found[1].startsWith("\t") ? "\t" : found[1];
  }

  return "  ";
}

function lineNumber(src: string, pos: number): number {
  return src.slice(0, pos).split("\n").length;
}

/**
 * Edit adding new property as the FIRST one of object literal opening at "open".
 * render() gives the text of the property (without trailing comma) for multiline or inline form,
 * the form follows the object: object written in one line gets inline property.
 */
function insertProp(
  src: string,
  m: string,
  open: number,
  unit: string,
  render: (indent: string, inline: boolean) => string
): Edit {
  const close = matchClose(m, open);

  const own = lineIndent(src, open);

  const inner = src.slice(open + 1, close);

  if (inner.includes("\n")) {
    // indentation of what is in the object already, own + one level when it has only empty lines
    const child = /\n([ \t]*)\S/.exec(m.slice(open + 1, close));

    const indent = child ? child[1] : own + unit;

    return { start: open + 1, end: open + 1, text: "\n" + render(indent, false) + "," };
  }

  if (m.slice(open + 1, close).trim() === "") {
    return { start: open + 1, end: close, text: "\n" + render(own + unit, false) + ",\n" + own };
  }

  return { start: open + 1, end: open + 1, text: " " + render("", true) + "," };
}

/**
 * Finds what is missing in the source and how to add it. Nothing is modified here.
 */
function analyze(src: string): Analysis {
  const m = mask(src);

  const report: string[] = [];

  const unit = indentUnit(src);

  // quotes used in the file more often (masked source has only quotes delimiting strings)
  const quote = m.split("'").length > m.split('"').length ? "'" : '"';

  const literal = (list: string[], q: string) => list.map((v) => q + v + q);

  const array = `[${literal(REQUIRED, quote).join(", ")}]`;

  const renderIgnored = (indent: string, inline: boolean) =>
    inline ? `ignored: ${array}` : `${indent}${COMMENT}\n${indent}ignored: ${array}`;

  const renderWatch = (indent: string, inline: boolean) =>
    inline
      ? `watch: { ${renderIgnored("", true)} }`
      : `${indent}watch: {\n${renderIgnored(indent + unit, false)},\n${indent}}`;

  const renderServer = (indent: string, inline: boolean) =>
    inline
      ? `server: { ${renderWatch("", true)} }`
      : `${indent}server: {\n${renderWatch(indent + unit, false)},\n${indent}}`;

  const error = (message: string): Analysis => {
    report.push("", `can't be patched automatically: ${message}`);

    return { status: "error", report, edits: [] };
  };

  const add = (edit: Edit, missing: string[]): Analysis => {
    report.push(
      `missing:               ${missing.join(", ")}`,
      "",
      `to add (line ${lineNumber(src, edit.start)}):`,
      edit.text.replace(/^\n+|\n[ \t]*$/g, "")
    );

    return { status: "add", report, edits: [edit] };
  };

  const config = findConfigObject(m);

  if (!config) {
    report.push("config object:         not found");

    return error(
      "object literal of the config not found (looked for: defineConfig({...}), defineConfig(() => ({...})), " +
        "defineConfig(() => { return {...} }), export default {...}, module.exports = {...}, const config = {...} given to one of these)"
    );
  }

  report.push(`config object:         found at line ${lineNumber(src, config.open)}: ${config.how}`);

  const server = findProp(src, m, config.open, "server");

  if (!server) {
    report.push(
      "server:                not found",
      "server.watch:          not found",
      "server.watch.ignored:  not found"
    );

    return add(insertProp(src, m, config.open, unit, renderServer), REQUIRED);
  }

  report.push(`server:                found at line ${lineNumber(src, server.keyStart)}`);

  if (m[server.valueStart] !== "{") {
    return error("server is not an object literal (variable, function call ...)");
  }

  const watch = findProp(src, m, server.valueStart, "watch");

  if (!watch) {
    report.push("server.watch:          not found", "server.watch.ignored:  not found");

    return add(insertProp(src, m, server.valueStart, unit, renderWatch), REQUIRED);
  }

  report.push(`server.watch:          found at line ${lineNumber(src, watch.keyStart)}`);

  if (m[watch.valueStart] !== "{") {
    return error(
      "server.watch is not an object literal (watch: null switches the watcher off, nothing to ignore then)"
    );
  }

  const ignored = findProp(src, m, watch.valueStart, "ignored");

  if (!ignored) {
    report.push("server.watch.ignored:  not found");

    return add(insertProp(src, m, watch.valueStart, unit, renderIgnored), REQUIRED);
  }

  const open = ignored.valueStart;

  if (m[open] !== "[") {
    report.push(`server.watch.ignored:  found at line ${lineNumber(src, ignored.keyStart)}`);

    return error("server.watch.ignored is not an array literal (single glob, function, variable ...)");
  }

  const close = matchClose(m, open);

  report.push(
    `server.watch.ignored:  found at line ${lineNumber(src, ignored.keyStart)}: ${src
      .slice(open, close + 1)
      .replace(/\s+/g, " ")}`
  );

  // elements of the array: [start, end) of each, trimmed, split by commas of the array itself
  const elements: { start: number; end: number }[] = [];

  let depth = 0;

  let from = open + 1;

  for (let i = open + 1; i <= close; i += 1) {
    const c = m[i];

    if (i === close || (depth === 0 && c === ",")) {
      const raw = m.slice(from, i);

      if (raw.trim() !== "") {
        const start = from + (raw.length - raw.trimStart().length);

        elements.push({ start, end: start + raw.trim().length });
      }

      from = i + 1;
    } else if ("([{".includes(c)) {
      depth += 1;
    } else if (")]}".includes(c)) {
      depth -= 1;
    }
  }

  // only elements being plain string literals: [quote, content]
  const values = elements.flatMap(({ start, end }) => {
    const found = /^(['"`])([^'"`]*)\1$/.exec(src.slice(start, end));

    return found ? [[found[1], found[2]]] : [];
  });

  const present = values.map((found) => found[1]);

  const missing = REQUIRED.filter((v) => !present.includes(v));

  if (missing.length === 0) {
    return { status: "ok", report, edits: [] };
  }

  // new elements are written with quotes of the existing ones
  const q = values.length > 0 ? values[0][0] : quote;

  const items = literal(missing, q);

  if (elements.length === 0) {
    return add({ start: open + 1, end: open + 1, text: items.join(", ") }, missing);
  }

  const last = elements[elements.length - 1];

  const multiline = src.slice(open, last.start).includes("\n");

  const indent = lineIndent(src, last.start);

  // comma after the last element already (trailing comma): new elements go after it and get own commas
  const comma = /^\s*,/.exec(m.slice(last.end, close));

  if (comma) {
    const pos = last.end + comma[0].length;

    const text = multiline ? items.map((v) => `\n${indent}${v},`).join("") : items.map((v) => ` ${v},`).join("");

    return add({ start: pos, end: pos, text }, missing);
  }

  // inserted right after the last element, so comment at the end of that line stays in place
  const text = multiline ? items.map((v) => `,\n${indent}${v}`).join("") : items.map((v) => `, ${v}`).join("");

  return add({ start: last.end, end: last.end, text }, missing);
}

function apply(src: string, edits: Edit[]): string {
  let out = src;

  // from the end, so positions of earlier edits stay valid
  for (const edit of [...edits].sort((a, b) => b.start - a.start)) {
    out = out.slice(0, edit.start) + edit.text + out.slice(edit.end);
  }

  return out;
}

const [mode, file] = process.argv.slice(2);

if ((mode !== "check" && mode !== "write") || !file) {
  console.error("linkrepo_vite_patch.ts error: usage: node linkrepo_vite_patch.ts check|write path/to/vite.config.ts");

  process.exit(1);
}

let source = "";

try {
  source = fs.readFileSync(file, "utf8");
} catch (e) {
  console.error(`linkrepo_vite_patch.ts error: can't read file >${file}<: ${(e as Error).message}`);

  process.exit(1);
}

const analysis = analyze(source);

if (mode === "check") {
  console.log(analysis.report.join("\n"));

  process.exit({ ok: 0, add: 10, error: 1 }[analysis.status]);
}

if (analysis.status === "error") {
  console.error(analysis.report.join("\n"));

  process.exit(1);
}

if (analysis.status === "add") {
  const result = apply(source, analysis.edits);

  // safety net: the result has to be seen by the same analysis as complete, otherwise nothing is written
  if (analyze(result).status === "ok") {
    try {
      fs.writeFileSync(file, result);
    } catch (e) {
      console.error(`linkrepo_vite_patch.ts error: can't write file >${file}<: ${(e as Error).message}`);

      process.exit(1);
    }
  } else {
    console.error(`linkrepo_vite_patch.ts error: result of patching >${file}< is not valid - nothing written`);

    process.exit(1);
  }
}
