/**
 * Edits json file IN PLACE: adds missing keys / elements described by list of rules,
 * without touching anything else in the file. Comments, order of keys and formatting survive.
 * Made for json with comments (jsonc): .vscode/settings.json, tsconfig.json, devcontainer.json ...
 * but works for plain json too (package.json) when you just don't want the whole file reformatted.
 *
 * Why not JSON.parse + JSON.stringify: comments are lost and formatting is rewritten.
 * Why no library (jsonc-parser): decision of the owner - no dependencies, works with bare node.
 * How: own minimal jsonc parser (comments, trailing commas) which only finds positions (offsets) of things,
 * then missing pieces are inserted to the text at these positions. Nothing existing is rewritten or removed.
 * It only ADDS - there is no modify / remove operation (add it here when needed).
 *
 * Created for "ai linkrepo" (pages/ai/xx/linkrepo/linkrepo_ide_patch/vscode.patch.sh), kept universal.
 *
 * Usage:
 *   node bash/node/json/jsonInPlace.ts check file.json rules.json
 *       prints what would be added, changes nothing
 *       exit code: 0 - nothing to add, 10 - something to add, 1 - error
 *   node bash/node/json/jsonInPlace.ts write file.json rules.json
 *       adds what is missing (creates the file and its directory when it doesn't exist)
 *       exit code: 0 - done or nothing to add, 1 - error
 *   rules.json given as "-" = rules are read from stdin:
 *       node bash/node/json/jsonInPlace.ts write file.json - <<< '[{ "path": ["exclude"], "element": "dist" }]'
 *   file.json is jsonc, rules.json is plain json (no comments).
 *   In vscode terminal call it with NODE_OPTIONS= (debugger bootloader injected by vscode is not wanted).
 *
 * Rules: json array, each rule makes sure one thing exists. Two kinds:
 *
 *   key in an object:      { "path": [...], "key": "name", "value": anything }
 *   element in an array:   { "path": [...], "element": "primitive" }
 *
 *   path    - keys leading from the root to the object / array, [] = the root itself.
 *             Keys are literal, so key with dots is one element: ["search.exclude"]
 *             Missing objects / array on the path are created.
 *   value   - (key rule) any json value, used only when the key doesn't exist
 *   element - (element rule) string, number, boolean or null
 *   aliases - (optional) list of other keys / elements which count as "already there",
 *             to not add "**​/dist" when "dist/" is present
 *   create  - (optional, element rule) whole array to create when the array doesn't exist at all.
 *             For settings where defining the array replaces some default list.
 *
 * Examples of rules:
 *
 *   make vscode ignore directory "dist" in search (file: .vscode/settings.json)
 *     [{ "path": ["search.exclude"], "key": "**​/dist", "value": true, "aliases": ["dist", "dist/"] }]
 *       {                                    {
 *         // my settings                       // my settings
 *         "search.exclude": {                  "search.exclude": {
 *           "var/": true // logs      ->         "var/": true, // logs
 *         }                                      "**​/dist": true
 *       }                                      }
 *                                            }
 *
 *   exclude directory from typescript (file: tsconfig.json)
 *     [{ "path": ["exclude"], "element": "__linked" }]
 *       "exclude": ["node_modules"]   ->   "exclude": ["node_modules", "__linked"]
 *
 *   nested path, everything missing is created (file: package.json)
 *     [{ "path": ["scripts"], "key": "lint", "value": "eslint ." },
 *      { "path": ["config", "tool", "list"], "element": 5 }]
 *
 *   array which replaces default of the tool when defined (file: .vscode/settings.json)
 *     [{ "path": ["git.repositoryScanIgnoredFolders"], "element": "__linked", "create": ["node_modules", "__linked"] }]
 *       key missing         -> "git.repositoryScanIgnoredFolders": ["node_modules", "__linked"]
 *       ["a"]               -> ["a", "__linked"]
 *
 *   (zero width space after ** in this comment only to not close it - real patterns don't have it)
 *   Real set of rules: pages/ai/xx/linkrepo/linkrepo_ide_patch/vscode.patch.rules.json
 *
 * Behaviour:
 *   - file doesn't exist or is empty: created with what the rules describe
 *   - key / element exists (also under alias): nothing happens.
 *     Key exists with other primitive value than in the rule (false instead of true): left alone, warning
 *   - something on the path (or the target) has unexpected type (string where object is needed ...):
 *     left alone, reported, exit 1. Other rules are still applied
 *   - file which can't be parsed: left alone, exit 1
 *   - new things go to the END of the object / array, indented like the last element,
 *     comma is added right after the last element (comment at the end of that line stays in place)
 *   - before writing the result is parsed again and checked, if something is wrong nothing is written
 *   - the same rules executed again add nothing (safe to run on every start of some tool)
 */
import fs from "node:fs";
import path from "node:path";

type Rule = {
  path: string[];
  key?: string;
  value?: unknown;
  element?: unknown;
  create?: unknown[];
  aliases?: unknown[];
};

type Node = {
  type: "object" | "array" | "string" | "other";
  // offset of the first character and offset just after the last one
  start: number;
  end: number;
  // object / array only: offset of closing bracket and if there is a comma after the last element
  close: number;
  trailingComma: boolean;
  members: { key: string; start: number; value: Node }[];
  elements: Node[];
  // string: decoded value, other (true, false, null, numbers): raw text
  value: string;
};

type Edit = { pos: number; text: string };

// things to add to one existing object (keys) or array (elements), collected from all rules
// and added with one edit - otherwise two rules for the same object would add two commas
type Pending = { keys: Map<string, unknown>; elements: unknown[] };

/**
 * Minimal jsonc parser: understands line and block comments and trailing commas.
 * It doesn't build values, only the tree of positions (see type Node).
 * Throws on anything unexpected.
 */
function parse(text: string): Node {
  let i = 0;

  function fail(message: string): never {
    const line = text.slice(0, i).split("\n").length;

    throw new Error(`${message} (line ${line}, offset ${i})`);
  }

  // whitespaces and comments
  function skip() {
    while (i < text.length) {
      const c = text[i];

      if (c === " " || c === "\t" || c === "\n" || c === "\r" || c === "﻿") {
        i += 1;
      } else if (c === "/" && text[i + 1] === "/") {
        const n = text.indexOf("\n", i);

        i = n === -1 ? text.length : n;
      } else if (c === "/" && text[i + 1] === "*") {
        const n = text.indexOf("*/", i + 2);

        if (n === -1) {
          fail("unterminated comment");
        }

        i = n + 2;
      } else {
        break;
      }
    }
  }

  function node(type: Node["type"], start: number): Node {
    return { type, start, end: start, close: -1, trailingComma: false, members: [], elements: [], value: "" };
  }

  function string(): Node {
    const n = node("string", i);

    if (text[i] !== '"') {
      fail("expected string");
    }

    i += 1;

    while (i < text.length && text[i] !== '"') {
      if (text[i] === "\n") {
        fail("unterminated string");
      }

      i += text[i] === "\\" ? 2 : 1;
    }

    if (i >= text.length) {
      fail("unterminated string");
    }

    i += 1;

    n.end = i;

    n.value = JSON.parse(text.slice(n.start, n.end));

    return n;
  }

  function container(type: "object" | "array", closeChar: string): Node {
    const n = node(type, i);

    i += 1;

    while (true) {
      skip();

      if (i >= text.length) {
        fail(`unterminated ${type}`);
      }

      if (text[i] === closeChar) {
        n.close = i;

        i += 1;

        n.end = i;

        return n;
      }

      if (type === "object") {
        const key = string();

        skip();

        if (text[i] !== ":") {
          fail("expected :");
        }

        i += 1;

        n.members.push({ key: key.value, start: key.start, value: value() });
      } else {
        n.elements.push(value());
      }

      n.trailingComma = false;

      skip();

      if (text[i] === ",") {
        n.trailingComma = true;

        i += 1;
      } else if (text[i] !== closeChar) {
        fail(`expected , or ${closeChar}`);
      }
    }
  }

  function value(): Node {
    skip();

    const c = text[i];

    if (c === "{") {
      return container("object", "}");
    }

    if (c === "[") {
      return container("array", "]");
    }

    if (c === '"') {
      return string();
    }

    const n = node("other", i);

    while (i < text.length && !/[\s,\]}/]/.test(text[i])) {
      i += 1;
    }

    if (i === n.start) {
      fail("unexpected character");
    }

    n.end = i;

    n.value = text.slice(n.start, n.end);

    return n;
  }

  const root = value();

  skip();

  if (i < text.length) {
    fail("unexpected content after the root value");
  }

  return root;
}

function isPrimitive(x: unknown): boolean {
  return x === null || typeof x === "string" || typeof x === "number" || typeof x === "boolean";
}

function isPlainObject(x: unknown): x is Record<string, unknown> {
  return typeof x === "object" && x !== null && !Array.isArray(x);
}

/**
 * JSON.stringify(x, null, 2) with one difference: arrays of primitives stay in one line.
 *   { "a": ["x", "y"] }  instead of 4 lines for the array
 */
function render(x: unknown, indent = ""): string {
  if (Array.isArray(x)) {
    if (x.every(isPrimitive)) {
      return `[${x.map((e) => JSON.stringify(e)).join(", ")}]`;
    }

    return `[\n${x.map((e) => `${indent}  ${render(e, indent + "  ")}`).join(",\n")}\n${indent}]`;
  }

  if (isPlainObject(x)) {
    const keys = Object.keys(x);

    if (keys.length === 0) {
      return "{}";
    }

    return `{\n${keys
      .map((k) => `${indent}  ${JSON.stringify(k)}: ${render(x[k], indent + "  ")}`)
      .join(",\n")}\n${indent}}`;
  }

  return JSON.stringify(x);
}

/**
 * Registers edits which add items at the end of the object / array.
 * Item is ready piece of json ('"key": true' or '"value"'), can be multiline (indented here).
 *
 * Closing bracket alone in its line (normal formatted file):
 *   comma is added just after the last element (so comment at the end of that line stays after the comma)
 *   and items go to new lines before the line of the closing bracket, indented like the last element.
 * Otherwise (inline: [120] or {}): items are added in the same line.
 */
function insertInto(text: string, container: Node, items: string[], edits: Edit[], eol: string) {
  const starts =
    container.type === "object" ? container.members.map((m) => m.start) : container.elements.map((e) => e.start);

  const ends =
    container.type === "object" ? container.members.map((m) => m.value.end) : container.elements.map((e) => e.end);

  const lastStart = starts[starts.length - 1];

  const lastEnd = ends[ends.length - 1];

  const hasLast = ends.length > 0;

  const closeLineStart = text.lastIndexOf("\n", container.close - 1) + 1;

  const closeIndent = text.slice(closeLineStart, container.close);

  if (closeLineStart > container.start && closeIndent.trim() === "") {
    let indent = closeIndent + "  ";

    if (hasLast) {
      const lead = text.slice(text.lastIndexOf("\n", lastStart - 1) + 1, lastStart);

      if (lead.trim() === "") {
        indent = lead;
      }

      if (!container.trailingComma) {
        edits.push({ pos: lastEnd, text: "," });
      }
    }

    const lines = items.map((item) =>
      item
        .split("\n")
        .map((line) => indent + line)
        .join(eol)
    );

    edits.push({ pos: closeLineStart, text: lines.join("," + eol) + eol });
  } else if (hasLast && !container.trailingComma) {
    edits.push({ pos: lastEnd, text: ", " + items.join(", ") });
  } else {
    edits.push({ pos: container.close, text: items.join(", ") });
  }
}

// throws when the list of rules is not what the top comment describes
function validate(rules: unknown): asserts rules is Rule[] {
  if (!Array.isArray(rules)) {
    throw new Error("rules: expected json array");
  }

  rules.forEach((rule, index) => {
    const where = `rules[${index}]`;

    if (!isPlainObject(rule)) {
      throw new Error(`${where}: expected object`);
    }

    if (!Array.isArray(rule.path) || !rule.path.every((k) => typeof k === "string")) {
      throw new Error(`${where}: "path" has to be array of strings ([] = root)`);
    }

    const isKey = "key" in rule;

    const isElement = "element" in rule;

    if (isKey === isElement) {
      throw new Error(`${where}: exactly one of "key" or "element" is required`);
    }

    if (isKey && (typeof rule.key !== "string" || !("value" in rule))) {
      throw new Error(`${where}: "key" has to be string and "value" is required`);
    }

    if (isElement && !isPrimitive(rule.element)) {
      throw new Error(`${where}: "element" has to be string, number, boolean or null`);
    }

    if ("aliases" in rule && !Array.isArray(rule.aliases)) {
      throw new Error(`${where}: "aliases" has to be array`);
    }

    if ("create" in rule && (!isElement || !Array.isArray(rule.create))) {
      throw new Error(`${where}: "create" has to be array and works only with "element"`);
    }
  });
}

/**
 * Finds what is missing in the text and returns the text with it added.
 *   added    - human readable list of what was added (empty = nothing to do)
 *   warnings - found but not as expected, left alone (not blocking)
 *   errors   - can't be added (unexpected type on the way), left alone
 */
function patch(text: string, rules: Rule[]) {
  const added: string[] = [];
  const warnings: string[] = [];
  const errors: string[] = [];

  const root = parse(text);

  const eol = text.includes("\r\n") ? "\r\n" : "\n";

  const pending = new Map<Node, Pending>();

  function pendingFor(node: Node): Pending {
    let p = pending.get(node);

    if (p === undefined) {
      p = { keys: new Map(), elements: [] };

      pending.set(node, p);
    }

    return p;
  }

  for (const rule of rules) {
    const isElement = "element" in rule;

    const same = isElement ? [rule.element, ...(rule.aliases ?? [])] : [rule.key, ...(rule.aliases ?? [])];

    const shown = rule.path.length > 0 ? rule.path.join(" > ") : "(root)";

    const what = isElement
      ? JSON.stringify(rule.element)
      : `${JSON.stringify(rule.key)}: ${JSON.stringify(rule.value)}`;

    const expected = isElement ? "array" : "object";

    // "js" = part of the structure which doesn't exist in the file yet (plain js value, rendered at the end)
    let js: unknown;

    let node = root;

    let failed = false;

    for (const [index, key] of rule.path.entries()) {
      const isLast = index === rule.path.length - 1;

      const empty = () => (isLast && isElement ? [] : {});

      if (js !== undefined) {
        if (!isPlainObject(js)) {
          failed = true;

          break;
        }

        if (js[key] === undefined) {
          js[key] = empty();
        }

        js = js[key];
      } else if (node.type === "object") {
        const member = node.members.find((m) => m.key === key);

        if (member === undefined) {
          const keys = pendingFor(node).keys;

          if (!keys.has(key)) {
            keys.set(key, empty());
          }

          js = keys.get(key);
        } else {
          node = member.value;
        }
      } else {
        failed = true;

        break;
      }
    }

    if (failed) {
      errors.push(`${shown}: something on that path is not an object - left as it is, not added: ${what}`);
    } else if (js !== undefined) {
      // target doesn't exist in the file yet
      if (isElement && Array.isArray(js)) {
        const created = js.length === 0 && rule.create !== undefined;

        if (created) {
          // "created" already proves rule.create is defined - typescript doesn't narrow through the variable
          js.push(...(rule.create ?? []));
        }

        if (!js.some((e) => same.includes(e))) {
          js.push(rule.element);
        }

        added.push(`${shown} -> ${created ? render(js) : what}`);
      } else if (!isElement && isPlainObject(js)) {
        if (!same.some((k) => (k as string) in (js as object))) {
          js[rule.key as string] = rule.value;
        }

        added.push(`${shown} -> ${what}`);
      } else {
        errors.push(`${shown}: other rule creates it as different type than ${expected} - not added: ${what}`);
      }
    } else if (node.type !== expected) {
      errors.push(`${shown} exists but it is not ${expected} - left as it is, not added: ${what}`);
    } else if (isElement) {
      // string node keeps decoded value, other nodes raw text (true, 5, null)
      const found = node.elements.some((e) =>
        same.some((s) => (e.type === "string" ? e.value === s : e.type === "other" && e.value === JSON.stringify(s)))
      );

      const p = pendingFor(node);

      if (!found && !p.elements.some((e) => same.includes(e))) {
        p.elements.push(rule.element);

        added.push(`${shown} -> ${what}`);
      }
    } else {
      const found = node.members.find((m) => same.includes(m.key));

      const p = pendingFor(node);

      if (found === undefined) {
        if (!same.some((k) => p.keys.has(k as string))) {
          p.keys.set(rule.key as string, rule.value);

          added.push(`${shown} -> ${what}`);
        }
      } else if (isPrimitive(rule.value) && (found.value.type === "other" || found.value.type === "string")) {
        // string node keeps decoded value, other nodes raw text (true, 5, null)
        const current = found.value.type === "string" ? JSON.stringify(found.value.value) : found.value.value;

        if (current !== JSON.stringify(rule.value)) {
          warnings.push(
            `${shown} -> ${JSON.stringify(found.key)} is ${current}, not ${JSON.stringify(rule.value)} - left as it is`
          );
        }
      }
    }
  }

  const edits: Edit[] = [];

  for (const [node, p] of pending) {
    const items =
      node.type === "object"
        ? [...p.keys].map(([k, v]) => `${JSON.stringify(k)}: ${render(v)}`)
        : p.elements.map((e) => render(e));

    if (items.length > 0) {
      insertInto(text, node, items, edits, eol);
    }
  }

  // from the end of the text, so positions of not yet applied edits stay valid
  edits.sort((a, b) => b.pos - a.pos);

  let result = text;

  for (const edit of edits) {
    result = result.slice(0, edit.pos) + edit.text + result.slice(edit.pos);
  }

  return { result, added, warnings, errors };
}

const [mode, file, rulesFile] = process.argv.slice(2);

try {
  if ((mode !== "check" && mode !== "write") || !file || !rulesFile) {
    throw new Error(
      `usage: node jsonInPlace.ts check|write path/to/file.json path/to/rules.json|- , given mode=>${mode}< file=>${file}< rules=>${rulesFile}<`
    );
  }

  let rules: unknown;

  try {
    rules = JSON.parse(fs.readFileSync(rulesFile === "-" ? 0 : rulesFile, "utf8"));
  } catch (e) {
    throw new Error(`rules=>${rulesFile}<: ${(e as Error).message}`);
  }

  validate(rules);

  const text = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";

  const isFresh = text.trim() === "";

  // fresh file: empty root in two lines, so what is added is formatted like normal multiline json
  const base = isFresh
    ? rules.length > 0 && rules[0].path.length === 0 && "element" in rules[0]
      ? "[\n]\n"
      : "{\n}\n"
    : text;

  const { result, added, warnings, errors } = patch(base, rules);

  for (const warning of warnings) {
    console.log(`warning: ${warning}`);
  }

  for (const error of errors) {
    console.log(`error: ${error}`);
  }

  if (added.length > 0) {
    console.log(isFresh ? `to create: ${file}` : `to add to: ${file}`);

    for (const line of added) {
      console.log(`  ${line}`);
    }

    if (mode === "write") {
      // safety net: what we are going to write has to parse and has to have nothing more to add
      const again = patch(result, rules);

      if (again.added.length > 0) {
        throw new Error(
          `internal error: result is not correct, nothing written, still missing: ${again.added.join(" | ")}`
        );
      }

      fs.mkdirSync(path.dirname(file), { recursive: true });

      fs.writeFileSync(file, result);

      console.log(`saved: ${file}`);
    }
  }

  if (errors.length > 0) {
    process.exit(1);
  }

  if (mode === "check" && added.length > 0) {
    process.exit(10);
  }
} catch (e) {
  console.log(`jsonInPlace.ts error: ${file}: ${(e as Error).message}`);

  process.exit(1);
}
