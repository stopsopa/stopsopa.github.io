/**
 * Shared engine of two interactive pickers with fuzzy search:
 *   bash/file/fuzzy.ts          - single choice (radio buttons)
 *   bash/file/fuzzyMultiple.ts  - multiple choice (checkboxes)
 *
 * Not meant to be called directly - see top comments of these two files for the usage (also their --help).
 * Both are siblings of bash/prompt/radio.sh and bash/prompt/checkbox.sh: the same arguments (--list, --preselected),
 * the same format of the list, look, keys and exit codes. The only thing added here is the search.
 *
 * Designed for native type stripping of node.js (no flags needed): NODE_OPTIONS= node bash/file/fuzzy.ts ...
 *
 * What is here:
 *   parseList()  - list of options from text (value[delimiter]comment per line)
 *   search()     - filtering + ranking + positions of found characters (pure function, no terminal involved)
 *   cli()        - whole program: arguments, help, detecting if there is somebody to ask, the picker itself
 *
 * Ranking of search() - query is split by spaces to tokens, every token has to be found in value or in comment.
 * Rows are sorted by (first rule which differs decides):
 *   1. exact before fuzzy: rows where every token was found as it is (substring) are above rows
 *      where some token was found only as scattered characters in order (subsequence, e.g. "rdo" in "radio")
 *   2. where it was found: in value AND in comment > only in value > only in comment
 *   3. number of occurrences: more is higher, occurrence in value counts as 3 occurrences in comment
 *   4. value starting with the first token is higher
 *   5. fuzzy only: characters found closer to each other are higher
 *   6. original order of the list
 */

import fs from "node:fs";
import tty from "node:tty";
import { fileURLToPath } from "node:url";

export interface Option {
  // position on the original list
  index: number;
  value: string;
  comment: string;
  lowerValue: string;
  lowerComment: string;
}

export interface Hit {
  option: Option;
  // positions of found characters - to highlight them
  valueIdx: Set<number>;
  commentIdx: Set<number>;
  // fields below are only for sorting, see "Ranking" in the top comment
  exact: boolean;
  tier: number;
  occurrences: number;
  prefix: number;
  span: number;
}

export interface Config {
  // path of the entry script relative to the project root - used in error messages
  name: string;
  // import.meta.url of the entry script - its top comment is the help page
  url: string;
  // false: radio buttons, enter returns current row. true: checkboxes, enter returns all checked
  multiple: boolean;
}

// piece of the comment in one line on the screen, start = position in the comment (needed for highlighting)
interface Piece {
  text: string;
  start: number;
}

const BOLD = "\x1b[1m";
// switches off only bold, leaves reverse colors on
const BOLD_OFF = "\x1b[22m";
const REVERSE = "\x1b[7m";
const REVERSE_OFF = "\x1b[27m";
const GRAY = "\x1b[38;5;244m";
const RESET = "\x1b[0m";

const EMPTY: Set<number> = new Set();

/**
 * Number of columns the text takes on the screen (escape sequences removed).
 */
function visibleLength(text: string): number {
  return text.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "").length;
}

/**
 * Parses list of options, the same rules as in bash/prompt/radio.sh:
 *   - one option per line, blank lines are ignored
 *   - before first delimiter: value (as is, not trimmed), after: comment
 *   - line without delimiter (or delimiter = ""): whole line is the value
 *   - duplicated values and empty list are errors
 */
export function parseList(text: string, delimiter: string, th: (msg: string) => Error): Option[] {
  const options: Option[] = [];
  const seen = new Set<string>();
  const duplicates = new Set<string>();

  for (const line of text.split("\n")) {
    if (line.trim().length === 0) {
      continue;
    }

    const at = delimiter.length > 0 ? line.indexOf(delimiter) : -1;
    const value = at === -1 ? line : line.slice(0, at);
    const comment = at === -1 ? "" : line.slice(at + delimiter.length);

    if (seen.has(value)) {
      duplicates.add(value);
    }
    seen.add(value);

    options.push({
      index: options.length,
      value,
      comment,
      lowerValue: value.toLowerCase(),
      lowerComment: comment.toLowerCase(),
    });
  }

  if (options.length === 0) {
    throw th(`no options provided with --list, expected at least one line in format 'value${delimiter}comment'`);
  }

  if (duplicates.size > 0) {
    const list = [...duplicates].map((value) => `  >${value}<`).join("\n");

    throw th(`duplicated values (part before first delimiter >${delimiter}<) found in the list:\n${list}`);
  }

  return options;
}

/**
 * Start positions of all (not overlapping) occurrences of needle in hay.
 */
function findAll(hay: string, needle: string): number[] {
  const found: number[] = [];
  let at = hay.indexOf(needle);

  while (at !== -1) {
    found.push(at);
    at = hay.indexOf(needle, at + needle.length);
  }

  return found;
}

/**
 * Positions of characters of needle found in hay in the same order (with gaps), null when not all were found.
 */
function findScattered(hay: string, needle: string): number[] | null {
  const found: number[] = [];
  let n = 0;

  for (let i = 0; i < hay.length && n < needle.length; i++) {
    if (hay[i] === needle[n]) {
      found.push(i);
      n += 1;
    }
  }

  return n === needle.length ? found : null;
}

/**
 * Matches one option against tokens of the query, null when some token was not found at all.
 */
function matchOption(option: Option, tokens: string[]): Hit | null {
  const valueIdx = new Set<number>();
  const commentIdx = new Set<number>();
  let exact = true;
  let occurrences = 0;
  let span = 0;

  for (const token of tokens) {
    const inValue = findAll(option.lowerValue, token);
    const inComment = findAll(option.lowerComment, token);

    if (inValue.length > 0 || inComment.length > 0) {
      for (const at of inValue) {
        for (let i = 0; i < token.length; i++) {
          valueIdx.add(at + i);
        }
      }
      for (const at of inComment) {
        for (let i = 0; i < token.length; i++) {
          commentIdx.add(at + i);
        }
      }
      // occurrence in value is worth more than in comment
      occurrences += inValue.length * 3 + inComment.length;
      continue;
    }

    // not found as it is: try scattered characters, value first
    const scatteredValue = findScattered(option.lowerValue, token);
    const scattered = scatteredValue || findScattered(option.lowerComment, token);

    if (scattered === null) {
      return null;
    }

    for (const at of scattered) {
      (scatteredValue ? valueIdx : commentIdx).add(at);
    }

    exact = false;
    span += scattered[scattered.length - 1] - scattered[0];
  }

  let tier = 1;
  if (valueIdx.size > 0 && commentIdx.size > 0) {
    tier = 3;
  } else if (valueIdx.size > 0) {
    tier = 2;
  }

  return {
    option,
    valueIdx,
    commentIdx,
    exact,
    tier,
    occurrences,
    prefix: option.lowerValue.startsWith(tokens[0]) ? 1 : 0,
    span,
  };
}

/**
 * Filters and sorts options for given query (rules are in the top comment of this file).
 * Empty query: all options in original order.
 */
export function search(options: Option[], query: string): Hit[] {
  const tokens = query
    .toLowerCase()
    .split(/\s+/)
    .filter((token) => token.length > 0);

  if (tokens.length === 0) {
    return options.map((option) => ({
      option,
      valueIdx: EMPTY,
      commentIdx: EMPTY,
      exact: true,
      tier: 0,
      occurrences: 0,
      prefix: 0,
      span: 0,
    }));
  }

  const hits: Hit[] = [];

  for (const option of options) {
    const hit = matchOption(option, tokens);

    if (hit !== null) {
      hits.push(hit);
    }
  }

  hits.sort((a, b) => {
    if (a.exact !== b.exact) {
      return a.exact ? -1 : 1;
    }

    return (
      b.tier - a.tier ||
      b.occurrences - a.occurrences ||
      b.prefix - a.prefix ||
      a.span - b.span ||
      a.option.index - b.option.index
    );
  });

  return hits;
}

/**
 * Splits comment to lines not longer than width. Breaks on whitespaces (sequence of whitespaces is rendered
 * as one space), word longer than the line is cut. Always at least one (maybe empty) line.
 */
function wrap(comment: string, width: number): Piece[][] {
  const lines: Piece[][] = [];
  let current: Piece[] = [];
  let length = 0;

  for (const match of comment.matchAll(/\S+/g)) {
    let word = match[0];
    let start = match.index;

    while (word.length > width) {
      if (current.length > 0) {
        lines.push(current);
        current = [];
        length = 0;
      }
      lines.push([{ text: word.slice(0, width), start }]);
      word = word.slice(width);
      start += width;
    }

    if (word.length === 0) {
      continue;
    }

    if (current.length === 0) {
      current = [{ text: word, start }];
      length = word.length;
    } else if (length + 1 + word.length <= width) {
      current.push({ text: word, start });
      length += 1 + word.length;
    } else {
      lines.push(current);
      current = [{ text: word, start }];
      length = word.length;
    }
  }

  if (current.length > 0 || lines.length === 0) {
    lines.push(current);
  }

  return lines;
}

/**
 * Wraps characters of text which positions (start + i) are in the set with on / off escape sequences.
 */
function highlight(text: string, start: number, set: Set<number>, on: string, off: string): string {
  if (set.size === 0) {
    return text;
  }

  let out = "";
  let isOn = false;

  for (let i = 0; i < text.length; i++) {
    const found = set.has(start + i);

    if (found !== isOn) {
      out += found ? on : off;
      isOn = found;
    }
    out += text[i];
  }

  return isOn ? out + off : out;
}

/**
 * Help page = top comment of the entry script.
 */
function help(config: Config): string {
  const source = fs.readFileSync(fileURLToPath(config.url), "utf8");
  const match = source.match(/^\/\*\*\n([\s\S]*?)\n \*\//);

  if (match === null) {
    return "";
  }

  return (
    match[1]
      .split("\n")
      .map((line) => line.replace(/^ \* ?/, ""))
      .join("\n") + "\n"
  );
}

/**
 * The interactive part. Resolves when the user is done:
 *   values - what should be printed to stdout
 *   null   - cancelled, code is the exit code
 */
function picker(
  config: Config,
  options: Option[],
  checked: Set<number>,
  startIndex: number
): Promise<{ values: string[] | null; code: number }> {
  return new Promise((resolve) => {
    const ttyInFd = fs.openSync("/dev/tty", "r");
    const ttyOutFd = fs.openSync("/dev/tty", "w");
    const ttyIn = new tty.ReadStream(ttyInFd);
    const ttyOut = new tty.WriteStream(ttyOutFd);

    // width of the radio button / checkbox on the left
    const boxWidth = config.multiple ? 5 : 3;
    // width of column with values: the longest value + 4 spaces
    // (reduce, not Math.max(...array): spread of very long list would exceed limit of arguments)
    const valueWidth = options.reduce((max, option) => Math.max(max, option.value.length), 0) + 4;
    // rows taken besides the list:
    // search + line above + line under + (stats) + controls (1 or 2 lines) + line where the cursor rests
    const reservedRows = config.multiple ? 7 : 5;

    let query = "";
    let filtered: Hit[] = search(options, query);
    // index in filtered of the row under the cursor
    let current = startIndex;
    // index of the first visible line of the list (scroll position), one row might take few lines (wrapped comment)
    let top = 0;
    // height of the list in the last render - size of the page for PageUp / PageDown
    let pageSize = 1;
    let renderedLineCount = 0;
    // width on the screen of each line of the last render, see handler of SIGWINCH
    let renderedWidths: number[] = [];
    // wrapped comments by index of the option, valid for textWidth below
    let wrapCache: Piece[][][] = [];
    let textWidth = 0;

    /**
     * Current size of the terminal.
     * Asked each time: ttyOut.rows / ttyOut.columns are not refreshed on resize
     * for streams created by hand (node does that only for process.stdout / process.stderr).
     */
    function terminalSize(): { rows: number; columns: number } {
      try {
        const [columns, rows] = ttyOut.getWindowSize();

        return { rows: rows || 24, columns: columns || 80 };
      } catch {
        return { rows: ttyOut.rows || 24, columns: ttyOut.columns || 80 };
      }
    }

    function wrapped(option: Option): Piece[][] {
      if (!wrapCache[option.index]) {
        wrapCache[option.index] = wrap(option.comment, textWidth);
      }

      return wrapCache[option.index];
    }

    /**
     * One line of the list: lineNo = which line of the (wrapped) row.
     * Found characters are shown in reverse colors. Current row is whole in reverse colors,
     * so there found characters are switched back to normal ones - this way they stand out in both cases.
     */
    function rowLine(hit: Hit, lineNo: number, isCurrent: boolean): string {
      const on = isCurrent ? REVERSE_OFF : REVERSE;
      const off = isCurrent ? REVERSE : REVERSE_OFF;
      const { option } = hit;

      let text = "";
      let length = 0;

      for (const piece of wrapped(option)[lineNo]) {
        if (length > 0) {
          text += " ";
          length += 1;
        }
        text += highlight(piece.text, piece.start, hit.commentIdx, on, off);
        length += piece.text.length;
      }

      // padded to the same width, to have even bar of reverse colors in the current row
      text += " ".repeat(textWidth - length + 1);

      let left = " ".repeat(boxWidth + valueWidth);

      // radio button / checkbox and value only in the first line of the row
      if (lineNo === 0) {
        let box = " ○ ";

        // [ ] / [x] on purpose, not unicode squares - filled / empty square swap their look in reverse colors
        // the same ○ for every row of radio on purpose - reverse colors of current row make it look filled
        if (config.multiple) {
          box = checked.has(option.index) ? " [x] " : " [ ] ";
        }

        left =
          box +
          BOLD +
          highlight(option.value, 0, hit.valueIdx, on, off) +
          BOLD_OFF +
          " ".repeat(valueWidth - option.value.length);
      }

      return isCurrent ? `${REVERSE}${left}${text}${RESET}` : `${left}${text}`;
    }

    /**
     * Renders: search line, line above (empty or "↑ more"), visible part of the list,
     * line under (empty or "↓ more"), stats (multiple only), controls.
     */
    function render(): void {
      const { rows, columns } = terminalSize();
      // terminal - box - values - space at the end - 1 spare column
      const width = Math.max(10, columns - boxWidth - valueWidth - 2);

      if (width !== textWidth) {
        textWidth = width;
        wrapCache = [];
      }

      current = Math.max(0, Math.min(current, filtered.length - 1));

      // first line of every row of the list and which row given line belongs to
      const starts: number[] = [];
      const lineRow: number[] = [];

      for (let row = 0; row < filtered.length; row++) {
        starts.push(lineRow.length);

        for (let i = wrapped(filtered[row].option).length; i > 0; i--) {
          lineRow.push(row);
        }
      }

      const total = lineRow.length;
      const height = Math.min(total, Math.max(1, rows - reservedRows));

      pageSize = Math.max(1, height);

      // scroll to keep current row visible (its first line wins when the row is higher than the list)
      if (filtered.length > 0) {
        const last = starts[current] + wrapped(filtered[current].option).length - 1;

        if (last >= top + height) {
          top = last - height + 1;
        }
        if (starts[current] < top) {
          top = starts[current];
        }
      }
      top = Math.max(0, Math.min(top, total - height));

      const lines: string[] = [];

      lines.push(
        ` search: ${query}${REVERSE} ${REVERSE_OFF}${GRAY}   (${filtered.length}/${options.length})${RESET}`
      );
      lines.push(top > 0 ? `${GRAY}${" ".repeat(boxWidth)}↑ more${RESET}` : "");

      for (let line = top; line < top + height; line++) {
        const row = lineRow[line];

        lines.push(rowLine(filtered[row], line - starts[row], row === current));
      }

      if (filtered.length === 0) {
        lines.push(`${GRAY}${" ".repeat(boxWidth)}(no matches)${RESET}`);
      }

      lines.push(top + height < total ? `${GRAY}${" ".repeat(boxWidth)}↓ more${RESET}` : "");

      // stats and controls - always visible, no matter how the list is scrolled
      if (config.multiple) {
        lines.push(` selected: ${BOLD}${checked.size}${RESET} of ${options.length}`);
        lines.push(`${GRAY} ↑/↓ move   ←/→ first/last   type to search   tab toggle${RESET}`);
        lines.push(`${GRAY} ctrl+t toggle all   ctrl+r reset   enter confirm   esc exit${RESET}`);
      } else {
        lines.push(`${GRAY} ↑/↓ move   ←/→ first/last   type to search   enter select   esc exit${RESET}`);
      }

      // disable autowrap and hide cursor, go back to the first line of previous render, clear to the end of screen
      let buf = "\x1b[?7l\x1b[?25l";

      if (renderedLineCount > 0) {
        buf += `\r\x1b[${renderedLineCount}A`;
      }

      buf += `\r\x1b[J${lines.join("\r\n")}\r\n`;

      renderedLineCount = lines.length;
      // autowrap is off: longer lines are cut by the terminal at its width
      renderedWidths = lines.map((line) => Math.min(visibleLength(line), columns));
      ttyOut.write(buf);
    }

    /**
     * Wipes the picker from the screen, brings the terminal back to normal state and resolves.
     */
    function finish(values: string[] | null, code: number): void {
      let buf = "";

      if (renderedLineCount > 0) {
        buf += `\r\x1b[${renderedLineCount}A\r\x1b[J`;
      }
      // restore autowrap and cursor
      buf += "\x1b[?7h\x1b[?25h";
      ttyOut.write(buf);

      try {
        ttyIn.setRawMode(false);
        ttyIn.pause();
        fs.closeSync(ttyInFd);
        fs.closeSync(ttyOutFd);
      } catch {
        // Ignore cleanup close errors
      }

      resolve({ values, code });
    }

    /**
     * Query changed: filter again, cursor goes to the best match.
     */
    function setQuery(next: string): void {
      query = next;
      filtered = search(options, query);
      current = 0;
      top = 0;
      render();
    }

    // no wrapping around: moving beyond first / last row stops there
    function move(to: number): void {
      current = Math.max(0, Math.min(to, filtered.length - 1));
      render();
    }

    /**
     * Terminal resized: wipe what was drawn and draw again for the new size.
     * After making the terminal narrower it rewraps lines already on the screen, so the picker
     * takes more rows than renderedLineCount - number of rows is calculated again from widths of the lines.
     * Never more than height of the screen: the rest is in the scrollback, out of reach.
     */
    process.on("SIGWINCH", () => {
      const { rows, columns } = terminalSize();

      if (renderedLineCount > 0) {
        let up = 0;

        for (const width of renderedWidths) {
          up += Math.max(1, Math.ceil(width / columns));
        }

        up = Math.min(up, rows - 1);

        // \x1b[J - erase from the cursor to the end of the screen
        ttyOut.write(up > 0 ? `\r\x1b[${up}A\x1b[J` : `\r\x1b[J`);

        renderedLineCount = 0;
      }

      render();
    });

    process.on("SIGINT", () => finish(null, 130));
    process.on("SIGTERM", () => finish(null, 130));

    ttyIn.setRawMode(true);
    ttyIn.resume();
    ttyIn.setEncoding("utf8");

    render();

    ttyIn.on("data", (chunk: string) => {
      // Ctrl+C
      if (chunk === "\u0003") {
        finish(null, 130);
        return;
      }

      // Esc (also Ctrl+D): cancel
      if (chunk === "\u001b" || chunk === "\u0004") {
        finish(null, 1);
        return;
      }

      // Enter
      if (chunk === "\r" || chunk === "\n") {
        if (config.multiple) {
          // all checked (no matter what is filtered now), in the order of the list
          finish(
            options.filter((option) => checked.has(option.index)).map((option) => option.value),
            0
          );
        } else if (filtered.length > 0) {
          finish([filtered[current].option.value], 0);
        }
        // single choice and nothing matches the search: nothing to return, stay
        return;
      }

      // Tab: check / uncheck current row and move down
      if (chunk === "\t") {
        if (config.multiple && filtered.length > 0) {
          const { index } = filtered[current].option;

          if (checked.has(index)) {
            checked.delete(index);
          } else {
            checked.add(index);
          }
          move(current + 1);
        }
        return;
      }

      // Ctrl+T: toggle all - rows matching the search only (all rows when the search is empty)
      if (chunk === "\u0014") {
        if (config.multiple) {
          for (const { option } of filtered) {
            if (checked.has(option.index)) {
              checked.delete(option.index);
            } else {
              checked.add(option.index);
            }
          }
          render();
        }
        return;
      }

      // Ctrl+R: reset - uncheck everything, also rows hidden by the search
      if (chunk === "\u0012") {
        if (config.multiple) {
          checked.clear();
          render();
        }
        return;
      }

      // Backspace
      if (chunk === "\x7f" || chunk === "\x08") {
        if (query.length > 0) {
          setQuery(query.slice(0, -1));
        }
        return;
      }

      // Ctrl+U: clear the search
      if (chunk === "\u0015") {
        setQuery("");
        return;
      }

      // Ctrl+W: delete last word of the search
      if (chunk === "\u0017") {
        setQuery(query.replace(/\S+\s*$/, ""));
        return;
      }

      // Up Arrow or Ctrl+P
      if (chunk === "\u001b[A" || chunk === "\u001bOA" || chunk === "\u0010") {
        move(current - 1);
        return;
      }

      // Down Arrow or Ctrl+N
      if (chunk === "\u001b[B" || chunk === "\u001bOB" || chunk === "\u000e") {
        move(current + 1);
        return;
      }

      // first row: Left Arrow (mac keyboards have no home / end keys), Home, Up Arrow with modifier (option, shift)
      if (
        chunk === "\u001b[D" ||
        chunk === "\u001bOD" ||
        chunk === "\u001b[H" ||
        chunk === "\u001bOH" ||
        chunk === "\u001b[1~" ||
        chunk === "\u001b[7~" ||
        /^\u001b\[1;[0-9]A$/.test(chunk)
      ) {
        move(0);
        return;
      }

      // last row: Right Arrow, End, Down Arrow with modifier (option, shift)
      if (
        chunk === "\u001b[C" ||
        chunk === "\u001bOC" ||
        chunk === "\u001b[F" ||
        chunk === "\u001bOF" ||
        chunk === "\u001b[4~" ||
        chunk === "\u001b[8~" ||
        /^\u001b\[1;[0-9]B$/.test(chunk)
      ) {
        move(filtered.length - 1);
        return;
      }

      // Page Up
      if (chunk === "\u001b[5~") {
        move(current - pageSize);
        return;
      }

      // Page Down
      if (chunk === "\u001b[6~") {
        move(current + pageSize);
        return;
      }

      // Ignore unrecognized escape sequences
      if (chunk.startsWith("\u001b")) {
        return;
      }

      // Printable characters (also pasted text): add to the search
      if (/^[^\x00-\x1f\x7f]+$/.test(chunk)) {
        setQuery(query + chunk);
      }
    });
  });
}

/**
 * Whole program: arguments, help page, list, preselected, picker (or default when there is nobody to ask), output.
 * Never returns - ends with process.exit().
 */
export async function cli(config: Config): Promise<void> {
  const th = (msg: string) => new Error(`${config.name} error: ${msg}`);

  try {
    const args = process.argv.slice(2);
    let listFile = "";
    let preselectedFile = "";

    for (let i = 0; i < args.length; i++) {
      const arg = args[i];

      if (arg === "--help" || arg === "-h") {
        process.stdout.write(help(config));
        process.exit(1);
      } else if (arg === "--list" || arg === "--preselected") {
        const file = args[i + 1];

        if (!file) {
          throw th(`${arg} requires a file, usually: ${arg} <(printf 'a\\nb\\n')`);
        }
        if (arg === "--list") {
          listFile = file;
        } else {
          preselectedFile = file;
        }
        i += 1;
      } else {
        throw th(`unknown argument >${arg}<, see --help`);
      }
    }

    // The list is not read from stdin on purpose - stdin is reserved for detecting if there is somebody to ask
    if (listFile === "") {
      process.stderr.write(help(config));
      throw th(
        `no list of options, --list is required (list piped through stdin is not supported), usually: --list <(printf 'a: one\\nb: two\\n'), see help above`
      );
    }

    const read = (arg: string, file: string): string => {
      try {
        return fs.readFileSync(file, "utf8");
      } catch {
        throw th(`file given with ${arg} doesn't exist or is not readable, file=>${file}<`);
      }
    };

    // colon only when PROMPT_DELIMITER is not defined at all, PROMPT_DELIMITER="" switches splitting off
    const delimiter = process.env.PROMPT_DELIMITER ?? ":";
    const options = parseList(read("--list", listFile), delimiter, th);

    // --preselected: lines of the file are values, every one has to be on the list
    const checked = new Set<number>();
    let startIndex = 0;

    if (preselectedFile !== "") {
      const text = read("--preselected", preselectedFile);
      // empty file = no lines (nothing preselected), not one empty line
      let lines = text === "" ? [] : text.split("\n");

      // new line at the end of the file doesn't start another (empty) line
      if (lines.length > 1 && lines[lines.length - 1] === "") {
        lines.pop();
      }
      // single choice: only the first line counts (empty file = empty value, the same as in radio.sh)
      if (!config.multiple) {
        lines = [lines[0] ?? ""];
      }

      const byValue = new Map(options.map((option) => [option.value, option.index]));
      const missing = lines.filter((line) => !byValue.has(line));

      if (missing.length > 0) {
        const list = missing.map((line) => `  >${line}<`).join("\n");

        throw th(`values given with --preselected which are not on the list of options:\n${list}`);
      }

      for (const line of lines) {
        checked.add(byValue.get(line) as number);
      }
      if (!config.multiple) {
        startIndex = byValue.get(lines[0]) as number;
      }
    }

    // Is there a human to ask? stdin has to be a terminal, and /dev/tty available (the picker is drawn there)
    let interactive = Boolean(process.stdin.isTTY);

    if (interactive) {
      try {
        fs.closeSync(fs.openSync("/dev/tty", "r+"));
      } catch {
        interactive = false;
      }
    }

    let values: string[] | null;
    let code = 0;

    if (interactive) {
      ({ values, code } = await picker(config, options, checked, startIndex));
    } else if (config.multiple) {
      // nobody to ask: preselected (or nothing)
      values = options.filter((option) => checked.has(option.index)).map((option) => option.value);
    } else {
      // nobody to ask: preselected or the first one
      values = [options[startIndex].value];
    }

    if (values === null) {
      if (code === 1) {
        process.stderr.write(`${config.name} error: cancelled with esc\n`);
      }
      process.exit(code);
    }

    process.stdout.write(values.map((value) => `${value}\n`).join(""), () => {
      process.exit(0);
    });
  } catch (err) {
    process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(1);
  }
}
