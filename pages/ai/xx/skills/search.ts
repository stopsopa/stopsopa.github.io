/**
 * Interactive "search as you type" over installed skills. Helper of search.sh (lives next to it),
 * not meant to be called directly - search.sh provides the lists of skills.
 *
 * Input (env vars, paths of SKILL.md files, one per line, prepared by search.sh):
 *   SKILLS_LOCAL  - skills of the current directory (output of find-skill-md.sh: ./path/to/SKILL.md)
 *   SKILLS_GLOBAL - skills of dirs registered in pages/ai/config.yaml (absolute paths)
 * Arguments: initial phrase (all arguments joined with space).
 *
 * Steps:
 *   1. combine both lists into one
 *   2. read name + description of each skill from frontmatter of its SKILL.md
 *      (no name in frontmatter -> name of the directory of SKILL.md)
 *      deduplicated by name across both scopes: global wins over local, then first path wins
 *      (the same skill is often symlinked in many dirs, or its source lives in the project,
 *      for global the order of dirs in config.yaml decides)
 *   3. interactive list (drawn on stderr, so stdout stays clean for the result):
 *        typing     - filter, case insensitive fuzzy search, matching letters in REVERSE
 *        up / down  - move selection
 *        Enter      - print path of selected SKILL.md to stdout and exit
 *                     (name, description and empty line above + below the path go to stderr)
 *        Ctrl+U     - clear phrase
 *        Esc/Ctrl+C - exit
 *      descriptions are wrapped (on spaces) to the width of the terminal, redrawn on terminal resize
 *      when stdin or stderr is not a terminal: no UI, print paths of all found SKILL.md (sorted) to stdout
 *
 * Phrase: words separated by space, every word has to be found (in name or in description).
 *
 * Sorting:
 *   1. found in name AND in description goes first
 *   2. then by number of occurrences (name + description)
 *   3. then by name
 *
 * Paths: global as ~/..., local relative to the current directory.
 *
 * Usage:
 *   SKILLS_LOCAL="./a/SKILL.md" SKILLS_GLOBAL="$HOME/.agents/skills/b/SKILL.md" node search.ts
 *   SKILLS_LOCAL="..." SKILLS_GLOBAL="..." node search.ts vanilla tabs
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const GRAY = "\x1b[38;5;244m",
  // names of skills on the list
  MAGENTA = "\x1b[35m",
  BOLD = "\x1b[1m",
  REVERSE = "\x1b[7m",
  REVERSE_OFF = "\x1b[27m",
  RESET = "\x1b[0m";

// width of the columns before name / description: marker "> " + "global "
const INDENT = 9;

// fuzzy match is accepted only when its letters fit in window of (length of the word * MAX_SPREAD) characters
// without that limit short phrase would match nearly every long description
const MAX_SPREAD = 3;

type Skill = {
  scope: "local" | "global";
  name: string;
  description: string;
  // path to SKILL.md ready to print: ~/... or relative to cwd
  file: string;
};

type Found = {
  skill: Skill;
  namePos: Set<number>;
  descPos: Set<number>;
  both: boolean;
  count: number;
};

const cwd = process.cwd();
const home = os.homedir();

// env var with one path per line -> list of paths, empty lines dropped
function parseList(list: string | undefined): string[] {
  return (list || "").split(/\r?\n/).filter(Boolean);
}

/**
 * Extract value of the field (e.g. "name", "description") from yaml frontmatter of SKILL.md.
 * Handles single line, quoted and multiline (">", "|" or just indented continuation) values.
 */
function readField(file: string, field: string): string {
  let content = "";

  try {
    content = fs.readFileSync(file, "utf8");
  } catch (e) {
    return "";
  }

  const front = content.match(/^---\r?\n([\s\S]*?)\r?\n---/);

  if (!front) {
    return "";
  }

  const lines = front[1].split(/\r?\n/);

  const index = lines.findIndex((line) => line.startsWith(field + ":"));

  if (index < 0) {
    return "";
  }

  let value = lines[index].slice(field.length + 1).trimStart();

  if (/^[>|][+-]?$/.test(value)) {
    value = "";
  }

  for (let i = index + 1; i < lines.length && /^\s/.test(lines[i]); i += 1) {
    value += " " + lines[i];
  }

  return value
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^(["'])(.*)\1$/, "$2");
}

// skills by name, shared by both scopes - global is loaded first, so it wins over local
const byName = new Map<string, Skill>();

// list of SKILL.md paths -> skills added to byName, names already present are skipped (first wins)
function load(list: string | undefined, scope: Skill["scope"]) {
  for (const row of parseList(list)) {
    const abs = path.resolve(cwd, row);

    const name = readField(abs, "name") || path.basename(path.dirname(abs));

    if (byName.has(name)) {
      continue;
    }

    let file = path.relative(cwd, abs);

    if (scope === "global") {
      file = abs.startsWith(home + "/") ? "~" + abs.slice(home.length) : abs;
    }

    byName.set(name, { scope, name, description: readField(abs, "description"), file });
  }
}

/**
 * All not overlapping fuzzy occurrences of word in text (case insensitive).
 * Fuzzy = letters of the word in the same order, other characters allowed between them (see MAX_SPREAD).
 * Returns list of occurrences, each is list of positions of matched letters in text.
 */
function findAll(text: string, word: string): number[][] {
  const t = text.toLowerCase();
  const q = word.toLowerCase();
  const out: number[][] = [];
  let from = 0;

  while (from < t.length) {
    // forward: find where the first possible occurrence ends
    let ti = from;
    let qi = 0;
    for (; ti < t.length && qi < q.length; ti += 1) {
      if (t[ti] === q[qi]) {
        qi += 1;
      }
    }

    if (qi < q.length) {
      break;
    }

    // backward: from the end pick the closest letters, to get the shortest window
    const end = ti - 1;
    const pos: number[] = [];
    qi = q.length - 1;
    for (let i = end; i >= from && qi >= 0; i -= 1) {
      if (t[i] === q[qi]) {
        pos.unshift(i);
        qi -= 1;
      }
    }

    if (end - pos[0] + 1 > q.length * MAX_SPREAD) {
      from = pos[0] + 1;
    } else {
      out.push(pos);
      from = end + 1;
    }
  }

  return out;
}

// filter + sort, see "Sorting" in the top comment
function search(skills: Skill[], phrase: string): Found[] {
  const words = phrase.split(/\s+/).filter(Boolean);
  const list: Found[] = [];

  for (const skill of skills) {
    const namePos = new Set<number>();
    const descPos = new Set<number>();
    let nameCount = 0;
    let descCount = 0;
    let all = true;

    for (const word of words) {
      const inName = findAll(skill.name, word);
      const inDesc = findAll(skill.description, word);

      if (inName.length + inDesc.length === 0) {
        all = false;
        break;
      }

      nameCount += inName.length;
      descCount += inDesc.length;
      inName.flat().forEach((p) => namePos.add(p));
      inDesc.flat().forEach((p) => descPos.add(p));
    }

    if (all) {
      list.push({ skill, namePos, descPos, both: nameCount > 0 && descCount > 0, count: nameCount + descCount });
    }
  }

  return list.sort(
    (a, b) => Number(b.both) - Number(a.both) || b.count - a.count || a.skill.name.localeCompare(b.skill.name) || 0
  );
}

/**
 * Split text into lines not longer than width, breaking on spaces (word longer than width is cut).
 * Returns ranges [from, to) of the original text, so positions of matched letters stay valid.
 */
function wrap(text: string, width: number): number[][] {
  const out: number[][] = [];
  let from = 0;

  while (text.length - from > width) {
    let to = text.lastIndexOf(" ", from + width);

    if (to <= from) {
      to = from + width;
    }

    out.push([from, to]);

    // space on which the line was broken is not printed
    from = text[to] === " " ? to + 1 : to;
  }

  out.push([from, text.length]);

  return out;
}

// take part [from, to) of the text and wrap matched letters in REVERSE
function highlight(text: string, positions: Set<number>, from: number, to: number): string {
  let out = "";
  let on = false;

  for (let i = from; i < Math.min(text.length, to); i += 1) {
    const match = positions.has(i);

    if (match !== on) {
      out += match ? REVERSE : REVERSE_OFF;
      on = match;
    }

    out += text[i];
  }

  return on ? out + REVERSE_OFF : out;
}

load(process.env.SKILLS_GLOBAL, "global");
load(process.env.SKILLS_LOCAL, "local");

const skills = [...byName.values()];

let phrase = process.argv.slice(2).join(" ");
let found = search(skills, phrase);
let selected = 0;
let offset = 0;

const err = process.stderr;

/**
 * Redraw whole screen:
 *   search: phrase
 *   info line
 *   > global name            <- name line + description wrapped to the width of the terminal
 *            description
 *            description ...
 *   path of selected SKILL.md
 *
 * Called also on terminal resize, so wrapping follows the current width.
 */
function render() {
  const cols = err.columns || 80;
  const rows = err.rows || 24;
  // lines left for the list: 2 lines of header above, empty line + path below
  const budget = Math.max(2, rows - 4);
  // -1: don't touch the last column, some terminals wrap the line then
  const width = Math.max(10, cols - INDENT - 1);

  // one block of lines per skill: name + wrapped description
  const blocks = found.map((row, i) => {
    const scope = row.skill.scope.padEnd(7);
    const name = `${MAGENTA}${highlight(row.skill.name, row.namePos, 0, width)}${RESET}`;

    const block = [`  ${GRAY}${scope}${RESET}${name}`];

    if (i === selected) {
      block[0] = `${BOLD}> ${scope}${name}`;
    }

    wrap(row.skill.description, width).forEach(([from, to]) => {
      block.push(`${" ".repeat(INDENT)}${GRAY}${highlight(row.skill.description, row.descPos, from, to)}${RESET}`);
    });

    return block;
  });

  if (selected < offset) {
    offset = selected;
  }

  // blocks have different heights: scroll down until the whole selected block fits on the screen
  const height = () => blocks.slice(offset, selected + 1).reduce((sum, block) => sum + block.length, 0);

  while (offset < selected && height() > budget) {
    offset += 1;
  }

  const lines = [
    `search: ${phrase}`,
    `${GRAY}${found.length}/${skills.length}   up/down: move   Enter: print path   Esc: exit${RESET}`,
    // last visible block might be cut by the bottom of the screen
    ...blocks.slice(offset).flat().slice(0, budget),
  ];

  if (found[selected]) {
    lines.push("", found[selected].skill.file.slice(0, cols));
  }

  // clear, draw, put the cursor back at the end of the phrase
  err.write(`\x1b[H\x1b[J${lines.join("\r\n")}\x1b[1;${9 + phrase.length}H`);
}

function close() {
  process.stdin.setRawMode(false);
  process.stdin.pause();
  // leave alternate screen
  err.write("\x1b[?1049l");
}

function update(newPhrase: string) {
  phrase = newPhrase;
  found = search(skills, phrase);
  selected = 0;
  offset = 0;
}

function onKey(key: string) {
  if (key === "\x1b[A") {
    selected = Math.max(0, selected - 1);
  } else if (key === "\x1b[B") {
    selected = Math.max(0, Math.min(found.length - 1, selected + 1));
  } else if (key === "\x03" || key === "\x1b") {
    close();
    process.exit(0);
  } else if (key === "\r" || key === "\n") {
    close();
    if (found[selected]) {
      const { name, description, file } = found[selected].skill;

      // name, description and empty lines go to stderr: stdout stays clean (only the path) for $(...)
      err.write(`${BOLD}${name}${RESET}\n${GRAY}${description}${RESET}\n\n`);
      process.stdout.write(file + "\n");
      err.write("\n");
    }
    process.exit(0);
  } else if (key === "\x7f" || key === "\b") {
    update(phrase.slice(0, -1));
  } else if (key === "\x15") {
    update("");
  } else if (!key.startsWith("\x1b")) {
    // printable characters (also pasted text), control characters are dropped
    update(phrase + key.replace(/[\x00-\x1f]/g, ""));
  }

  render();
}

if (process.stdin.isTTY && err.isTTY) {
  // alternate screen - terminal content from before is restored on exit
  err.write("\x1b[?1049h");
  process.stdin.setRawMode(true);
  process.stdin.setEncoding("utf8");
  process.stdin.resume();
  process.stdin.on("data", onKey);
  err.on("resize", render);
  render();
} else {
  // not interactive (pipes, AI agents): just the sorted list of paths
  found.forEach((row) => process.stdout.write(row.skill.file + "\n"));
}
