#
# Interactive manager of skills: where each skill should be present - globally, locally, both or nowhere.
# Designed to be executed from any directory - "local" means current working directory.
# The same skills as in the report (skills.sh), but as a list with two checkboxes per skill.
#
# Registered in pages/ai/xx/skills/xx.ts as command "manage" (menu behind alias "ai" -> skills).
#
# Steps:
#   1. skills are collected the same way as in skills.sh:
#        global: ~/.agents/skills/<name>/SKILL.md
#        local:  .agents/skills/<name>/SKILL.md or .claude/skills/<name>/SKILL.md in cwd
#   2. interactive list, one row per skill, columns:
#        [x] global | [x] local | name | path to global SKILL.md (with ~) | path to local SKILL.md (relative)
#      Rows of skills ticked in both places (duplicated) are red.
#      Keys: up / down / left / right move between checkboxes, space toggles, home / end first / last row,
#            enter confirms, esc aborts (with not empty filter: first esc clears the filter)
#      Filter: just type - list is narrowed to skills with name matching typed phrase
#              (case insensitive fuzzy search: letters in the same order, not necessarily next to each other,
#              e.g. "pvtip" finds "popover-vanilla-tooltip"), matching letters are in REVERSE, backspace removes
#              last letter. Ticks of rows hidden by the filter are kept - enter applies changes of all rows.
#      Modes: tab cycles through: regular (all skills) -> only ticked global -> only ticked local ->
#             only ticked in both places -> regular ... Current mode is shown as two checkboxes in the row
#             under the header of the table (regular: none ticked). Works together with the filter.
#             The list is recalculated on change of mode / filter only, so a row unticked in given mode
#             stays visible (can be ticked back) until then.
#   3. plan: list of commands needed to get from the current state to the ticked state, question: continue?
#   4. commands are executed (operations from pages/ai/xx/skills/skills/CRUD.md):
#        unticked, was present -> NODE_OPTIONS= npx -y skills remove <name> -y [-g]
#        ticked, was missing   -> NODE_OPTIONS= npx -y skills add <directory of the other copy> -y [-g]
#                                 (a skill can be installed only from its other copy, so ticking is possible
#                                 for a skill which exists in the other place)
#      Installing is done before removing, so "move" works: tick the other place and untick the current one.
#      When installing of a skill fails its removing is skipped (not to lose the only copy).
#   5. every failed command is printed with its output, at the end general status:
#      green with 🎉 when everything worked, red when anything failed
#
# Usage:
#   cd /any/project/directory
#   /bin/bash /path/to/pages/ai/xx/skills/manage.sh
#
#   ai skills manage
#
# Exit code:
#   0 - all commands worked, or nothing to change, or stopped by the user
#   1 - error (no node, no terminal) or at least one command failed
#
# Requires: node, npx
#
export NODE_OPTIONS=

GRAY="$(printf '\033[38;5;244m')"
RED="$(printf '\033[31m')"
GREEN="$(printf '\033[32m')"
YELLOW="$(printf '\033[33m')"
BOLD="$(printf '\033[1m')"
RESET="$(printf '\033[0m')"

_PWD="$(pwd)"

_SHELL="$(ps -p $$ -o comm=)"; # bash || sh || zsh
_SHELL="$(basename ${_SHELL//-/})"
case ${_SHELL} in
  zsh)
    _DIR="$( cd "$( dirname "${(%):-%x}" )" && pwd -P )"
    ;;
  sh)
    _DIR="$( cd "$( dirname "${0}" )" && pwd -P )"
    ;;
  *)
    _DIR="$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd -P )"
    ;;
esac

# commit note, see pages/ai/PROMPT.md "Commit notes". Optional: never changes the result of this script
COMMITS_MANAGER="${_DIR}/../status/scripts/git_auto_commit/commits_manager.sh"

# version of https://github.com/vercel-labs/skills used for all operations
SKILLS_PACKAGE="skills"

# prints general failure in red and stops the script
function fail {
  cat <<EEE
${RED}${BOLD}
❌ ${0} error: ${1} (called in _PWD=>${_PWD}<)
${RESET}
EEE
  exit 1
}

if ! command -v node >/dev/null 2>&1; then
  fail "node is not installed"
fi

if ! command -v npx >/dev/null 2>&1; then
  fail "npx is not installed"
fi

if ! (: </dev/tty) 2>/dev/null; then
  fail "no terminal available - this script is interactive"
fi

TMP_DIR="$(mktemp -d)"
if [[ ! -d "${TMP_DIR}" ]]; then
  fail "can't create temporary directory"
fi
trap 'rm -rf "${TMP_DIR}"' EXIT

# ---- step 1, 2: interactive list

# The list is drawn on /dev/tty and keys are read from /dev/tty (stdin of node is taken by the script itself).
# Result goes to stdout (here: to the file) - one operation per line, fields separated with TAB:
#   add<TAB>global|local<TAB>name<TAB>directory to install from
#   remove<TAB>global|local<TAB>name
# Operations "add" are always before "remove".
# Exit code: 0 confirmed (file might be empty - nothing changed), 2 aborted, 1 error
node - > "${TMP_DIR}/plan" <<'EEE'
const fs = require("fs");
const path = require("path");
const os = require("os");
const tty = require("tty");

const home = os.homedir();

const globalDir = path.join(home, ".agents", "skills");

// local skills might live in both directories, the first one where given skill is found wins
const localDirs = [".agents/skills", ".claude/skills"];

/**
 * Returns names of directories with SKILL.md inside given directory.
 * Missing directory just gives empty list.
 */
function listSkills(dir) {
  if (fs.existsSync(dir)) {
    return fs.readdirSync(dir).filter((name) => fs.existsSync(path.join(dir, name, "SKILL.md")));
  }

  return [];
}

const map = {};

function row(name) {
  if (!map[name]) {
    // wasGlobal / wasLocal: state on disk, global / local: state of checkboxes
    map[name] = { name, wasGlobal: false, wasLocal: false, global: false, local: false, globalPath: "", localPath: "", localDir: "" };
  }

  return map[name];
}

for (const name of listSkills(globalDir)) {
  const r = row(name);

  r.wasGlobal = r.global = true;

  r.globalPath = `~/.agents/skills/${name}/SKILL.md`;
}

for (const dir of localDirs) {
  for (const name of listSkills(path.resolve(dir))) {
    const r = row(name);

    if (!r.wasLocal) {
      r.wasLocal = r.local = true;

      r.localPath = `${dir}/${name}/SKILL.md`;

      r.localDir = `./${dir}/${name}`;
    }
  }
}

const rows = Object.keys(map)
  .sort()
  .map((name) => map[name]);

if (rows.length === 0) {
  process.stderr.write("no skills found (global: ~/.agents/skills, local: .agents/skills, .claude/skills)\n");
  process.exit(1);
}

const RESET = "\x1b[0m";
const RED = "\x1b[31m";
const YELLOW = "\x1b[33m";
const GRAY = "\x1b[38;5;244m";
const BOLD = "\x1b[1m";
const REVERSE = "\x1b[7m";
const RESET_REVERSE = "\x1b[27m";

const nameWidth = Math.max(4, ...rows.map((r) => r.name.length));
const globalWidth = Math.max(15, ...rows.map((r) => r.globalPath.length));
const localWidth = Math.max(14, ...rows.map((r) => r.localPath.length));

const ttyInFd = fs.openSync("/dev/tty", "r");
const ttyOutFd = fs.openSync("/dev/tty", "w");
const ttyIn = new tty.ReadStream(ttyInFd);
const ttyOut = new tty.WriteStream(ttyOutFd);

// phrase typed by the user, list is narrowed to rows with name matching it
let filter = "";
// rows passing the filter and the mode, currentRow is an index in this list
let visible = rows;

/**
 * Modes of the list, tab switches to the next one (after the last back to the first).
 * global / local: state of checkboxes in the row under the header of the table,
 * test: which rows are shown in given mode
 */
const modes = [
  { label: "all skills", global: false, local: false, test: () => true },
  { label: "only ticked global", global: true, local: false, test: (r) => r.global },
  { label: "only ticked local", global: false, local: true, test: (r) => r.local },
  { label: "only ticked in both places", global: true, local: true, test: (r) => r.global && r.local },
];

// index in modes
let mode = 0;

/**
 * Fuzzy match: all letters of the phrase have to be in the text in the same order (case insensitive).
 * Returns positions of matched letters in the text or null when there is no match.
 *   fuzzy("popover-vanilla-tooltip", "pvtip") -> [0, 3, 16, 20, 22]
 *   fuzzy("grug", "x")                         -> null
 *   fuzzy("grug", "")                          -> []
 */
function fuzzy(text, phrase) {
  const t = text.toLowerCase();
  const positions = [];
  let from = 0;

  for (const letter of phrase.toLowerCase()) {
    const found = t.indexOf(letter, from);

    if (found === -1) {
      return null;
    }

    positions.push(found);

    from = found + 1;
  }

  return positions;
}

/**
 * Recalculates list of visible rows after change of the filter or the mode, cursor goes to the first row.
 */
function applyFilter() {
  visible = rows.filter((r) => modes[mode].test(r) && fuzzy(r.name, filter) !== null);

  currentRow = 0;

  scrollOffset = 0;
}

/**
 * Name padded to nameWidth with letters matching the filter in REVERSE.
 */
function highlightName(name) {
  const positions = fuzzy(name, filter) || [];

  let text = "";

  for (let i = 0; i < name.length; i++) {
    text += positions.includes(i) ? `${REVERSE}${name[i]}${RESET_REVERSE}` : name[i];
  }

  return text + " ".repeat(nameWidth - name.length);
}

// position of the cursor: row and column (0 - global checkbox, 1 - local checkbox)
let currentRow = 0;
let currentCol = 0;
let scrollOffset = 0;
let renderedLineCount = 0;
// width on the screen of each line of the last render, see handler of SIGWINCH
let renderedWidths = [];

// rows taken besides the list: title + keys + filter + header of the table + mode + status + line where the cursor rests
const RESERVED_ROWS = 7;

/**
 * Current size of the terminal.
 * Asked each time: ttyOut.rows / ttyOut.columns are not refreshed on resize
 * for streams created by hand (node does that only for process.stdout / process.stderr).
 */
function terminalSize() {
  try {
    const [columns, rows] = ttyOut.getWindowSize();

    return { rows: rows || 24, columns: columns || 80 };
  } catch {
    return { rows: ttyOut.rows || 24, columns: ttyOut.columns || 80 };
  }
}

/**
 * Number of columns the text takes on the screen (escape sequences removed).
 */
function visibleLength(text) {
  return text.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "").length;
}

/**
 * Text describing what will happen with the skill of given row, empty when nothing changes.
 */
function changes(r) {
  const list = [];

  if (r.global && !r.wasGlobal) list.push("+global");
  if (!r.global && r.wasGlobal) list.push("-global");
  if (r.local && !r.wasLocal) list.push("+local");
  if (!r.local && r.wasLocal) list.push("-local");

  return list.join(" ");
}

function checkbox(checked, active) {
  const text = checked ? "[x]" : "[ ]";

  return active ? `${REVERSE}${text}${RESET_REVERSE}` : text;
}

/**
 * Draws the list on /dev/tty. Long rows are cut by the terminal (autowrap is switched off).
 */
function render() {
  const { rows: terminalHeight, columns: terminalWidth } = terminalSize();
  // whole list has to fit on the screen, otherwise moving cursor up to redraw can't reach its first line
  const maxVisible = Math.max(1, Math.min(visible.length, terminalHeight - RESERVED_ROWS));

  if (currentRow < scrollOffset) {
    scrollOffset = currentRow;
  } else if (currentRow >= scrollOffset + maxVisible) {
    scrollOffset = currentRow - maxVisible + 1;
  }

  // terminal got bigger: don't leave empty space under the last row when there are rows above to show
  scrollOffset = Math.max(0, Math.min(scrollOffset, visible.length - maxVisible));

  const lines = [];

  lines.push(`${BOLD}Skills - tick where each skill should be present${RESET} ${GRAY}(local: ${process.cwd()})${RESET}`);

  lines.push(
    `${GRAY}type: filter | tab: mode | arrows: move | space: toggle | home/end | enter: apply | esc: clear filter / abort | ${RESET}${RED}red: present in both places${RESET}`
  );

  lines.push(`${BOLD}filter:${RESET} ${filter}${REVERSE} ${RESET_REVERSE}`);

  lines.push(`${BOLD}  glo loc  ${"name".padEnd(nameWidth)}  ${"global SKILL.md".padEnd(globalWidth)}  ${"local SKILL.md".padEnd(localWidth)}  change${RESET}`);

  // state of the mode: checkboxes in the same columns as checkboxes of skills
  lines.push(
    `${YELLOW}  ${checkbox(modes[mode].global, false)} ${checkbox(modes[mode].local, false)}  mode (tab): ${modes[mode].label}${RESET}`
  );

  if (visible.length === 0) {
    lines.push(`${GRAY}  no skill matches the filter / mode${RESET}`);
  }

  for (let i = scrollOffset; i < Math.min(visible.length, scrollOffset + maxVisible); i++) {
    const r = visible[i];
    const active = i === currentRow;
    const color = r.global && r.local ? RED : "";

    lines.push(
      `${color}${active ? ">" : " "} ${checkbox(r.global, active && currentCol === 0)} ${checkbox(r.local, active && currentCol === 1)}  ` +
        `${highlightName(r.name)}  ${r.globalPath.padEnd(globalWidth)}  ${r.localPath.padEnd(localWidth)}  ${RESET}${YELLOW}${changes(r)}${RESET}`
    );
  }

  const changed = rows.filter((r) => changes(r) !== "").length;

  lines.push(
    `${GRAY}(${visible.length === 0 ? 0 : currentRow + 1}/${visible.length}) shown: ${visible.length} of ${rows.length}, skills to change: ${changed}${RESET}`
  );

  let buf = "\x1b[?7l\x1b[?25l"; // autowrap off, cursor hidden

  if (renderedLineCount > 0) {
    buf += `\r\x1b[${renderedLineCount}A`;
  }

  for (const line of lines) {
    buf += `\r\x1b[2K${line}\r\n`;
  }

  // fewer lines than before (terminal got smaller): remove what is left below
  buf += "\x1b[J";

  renderedLineCount = lines.length;

  // autowrap is off: longer lines are cut by the terminal at its width
  renderedWidths = lines.map((line) => Math.min(visibleLength(line), terminalWidth));

  ttyOut.write(buf);
}

/**
 * Terminal resized: wipe what was drawn and draw again for the new size.
 * After making the terminal narrower it rewraps lines already on the screen, so the list
 * takes more rows than renderedLineCount - number of rows is calculated again from widths of the lines.
 * Never more than height of the screen: the rest is in the scrollback, out of reach.
 */
process.on("SIGWINCH", () => {
  const { rows: terminalHeight, columns } = terminalSize();

  if (renderedLineCount > 0) {
    let up = 0;

    for (const width of renderedWidths) {
      up += Math.max(1, Math.ceil(width / columns));
    }

    up = Math.min(up, terminalHeight - 1);

    // \x1b[J - erase from the cursor to the end of the screen
    ttyOut.write(up > 0 ? `\r\x1b[${up}A\x1b[J` : `\r\x1b[J`);

    renderedLineCount = 0;
  }

  render();
});

/**
 * Removes the list from the screen, restores the terminal and ends the process.
 * output: text for stdout (operations), exitCode: 0 confirmed, 2 aborted
 */
function cleanupAndExit(output, exitCode) {
  let buf = "";

  if (renderedLineCount > 0) {
    buf += `\r\x1b[${renderedLineCount}A\r\x1b[J`;
  }

  buf += "\x1b[?7h\x1b[?25h"; // autowrap and cursor back

  ttyOut.write(buf);

  try {
    ttyIn.setRawMode(false);
    ttyIn.pause();
    fs.closeSync(ttyInFd);
    fs.closeSync(ttyOutFd);
  } catch {
    // ignore errors of closing
  }

  process.stdout.write(output, () => {
    process.exit(exitCode);
  });
}

/**
 * Operations needed to get from the state on disk to the state of checkboxes.
 * All "add" first, then all "remove" - so moving a skill never removes the only copy before it is installed.
 */
function operations() {
  const add = [];
  const remove = [];

  for (const r of rows) {
    if (r.global && !r.wasGlobal) add.push(["add", "global", r.name, r.localDir].join("\t"));
    if (r.local && !r.wasLocal) add.push(["add", "local", r.name, path.join(globalDir, r.name)].join("\t"));
    if (!r.global && r.wasGlobal) remove.push(["remove", "global", r.name].join("\t"));
    if (!r.local && r.wasLocal) remove.push(["remove", "local", r.name].join("\t"));
  }

  const all = [...add, ...remove];

  return all.length > 0 ? all.join("\n") + "\n" : "";
}

process.on("SIGINT", () => cleanupAndExit("", 2));
process.on("SIGTERM", () => cleanupAndExit("", 2));

ttyIn.setRawMode(true);
ttyIn.resume();
ttyIn.setEncoding("utf8");

render();

ttyIn.on("data", (chunk) => {
  // Esc with not empty filter: only clear the filter
  if (chunk === "\u001b" && filter !== "") {
    filter = "";
    applyFilter();
    render();
    return;
  }

  // Ctrl+C, Ctrl+D, Esc: abort (letters like q are not shortcuts, they go to the filter)
  if (chunk === "\u0003" || chunk === "\u0004" || chunk === "\u001b") {
    cleanupAndExit("", 2);
    return;
  }

  // Tab: next mode, after the last one back to the first
  if (chunk === "\t") {
    mode = (mode + 1) % modes.length;
    applyFilter();
    render();
    return;
  }

  // Backspace: remove last letter of the filter
  if (chunk === "\u007f" || chunk === "\b") {
    filter = filter.slice(0, -1);
    applyFilter();
    render();
    return;
  }

  // Printable characters except space (also pasted text): extend the filter
  if (/^[\x21-\x7e]+$/.test(chunk)) {
    filter += chunk;
    applyFilter();
    render();
    return;
  }

  // Enter: confirm
  if (chunk === "\r" || chunk === "\n") {
    cleanupAndExit(operations(), 0);
    return;
  }

  // Space: toggle the checkbox under the cursor.
  // A skill can be installed only from its other copy, so ticking is possible
  // only when the skill exists on disk in the other place.
  if (chunk === " " && visible.length > 0) {
    const r = visible[currentRow];

    if (currentCol === 0) {
      if (r.global || r.wasGlobal || r.wasLocal) r.global = !r.global;
    } else {
      if (r.local || r.wasLocal || r.wasGlobal) r.local = !r.local;
    }
  }

  // index of the last visible row (0 when the filter hides everything)
  const last = Math.max(0, visible.length - 1);

  // Up / Down (no wrapping around)
  if (chunk === "\u001b[A" || chunk === "\u001bOA") currentRow = Math.max(0, currentRow - 1);
  if (chunk === "\u001b[B" || chunk === "\u001bOB") currentRow = Math.min(last, currentRow + 1);

  // Left / Right: between two columns of checkboxes
  if (chunk === "\u001b[D" || chunk === "\u001bOD") currentCol = 0;
  if (chunk === "\u001b[C" || chunk === "\u001bOC") currentCol = 1;

  // Home / End
  if (chunk === "\u001b[H" || chunk === "\u001bOH" || chunk === "\u001b[1~" || chunk === "\u001b[7~") currentRow = 0;
  if (chunk === "\u001b[F" || chunk === "\u001bOF" || chunk === "\u001b[4~" || chunk === "\u001b[8~") currentRow = last;

  // Page Up / Page Down
  if (chunk === "\u001b[5~") currentRow = Math.max(0, currentRow - 10);
  if (chunk === "\u001b[6~") currentRow = Math.min(last, currentRow + 10);

  render();
});
EEE

CODE="${?}"

if [[ "${CODE}" == "2" ]]; then
  echo "stopped, nothing changed"
  exit 0
fi

if [[ "${CODE}" != "0" ]]; then
  fail "interactive list failed"
fi

if [[ ! -s "${TMP_DIR}/plan" ]]; then
  echo "nothing changed - state of skills is the same as ticked"
  exit 0
fi

# ---- step 3: plan + confirmation

# prints the command (one per line of the plan) in the form ready to copy and paste
#   arguments: operation, scope, name, [directory to install from]
function command_text {
  local GLOBAL=""
  if [[ "${2}" == "global" ]]; then
    GLOBAL=" -g"
  fi
  if [[ "${1}" == "add" ]]; then
    echo "NODE_OPTIONS= npx -y ${SKILLS_PACKAGE} add $(printf '%q' "${4}") -y${GLOBAL}"
  else
    echo "NODE_OPTIONS= npx -y ${SKILLS_PACKAGE} remove $(printf '%q' "${3}") -y${GLOBAL}"
  fi
}

cat <<EEE

${BOLD}Commands to execute${RESET} ${GRAY}(in directory ${_PWD})${RESET}

EEE

while IFS=$'\t' read -r OPERATION SCOPE NAME SOURCE; do
  if [[ -n "${OPERATION}" ]]; then
    COLOR="${GREEN}"
    if [[ "${OPERATION}" == "remove" ]]; then
      COLOR="${RED}"
    fi
    echo "  ${COLOR}$(command_text "${OPERATION}" "${SCOPE}" "${NAME}" "${SOURCE}")${RESET}"
  fi
done < "${TMP_DIR}/plan"

echo ""

read -r -p "Continue? [y/N]: " ANSWER < /dev/tty

if [[ "${ANSWER}" != "y" && "${ANSWER}" != "Y" ]]; then
  echo "stopped, nothing changed"
  exit 0
fi

# ---- step 4: execution

echo ""

DONE="0"
FAILED="0"
# names of skills which failed to install, surrounded with new lines - their "remove" is skipped
FAILED_ADD=$'\n'
CHANGED_LOCAL="0"

while IFS=$'\t' read -r OPERATION SCOPE NAME SOURCE; do
  if [[ -z "${OPERATION}" ]]; then
    continue
  fi

  TEXT="$(command_text "${OPERATION}" "${SCOPE}" "${NAME}" "${SOURCE}")"

  if [[ "${OPERATION}" == "remove" && "${FAILED_ADD}" == *$'\n'"${NAME}"$'\n'* ]]; then
    FAILED="$((FAILED + 1))"
    cat <<EEE
${RED}skipped (installing of this skill failed, removing could lose the only copy):

  ${TEXT}
${RESET}
EEE
    continue
  fi

  ARGS=("${OPERATION}")
  if [[ "${OPERATION}" == "add" ]]; then
    ARGS+=("${SOURCE}")
  else
    ARGS+=("${NAME}")
  fi
  ARGS+=(-y)
  if [[ "${SCOPE}" == "global" ]]; then
    ARGS+=(-g)
  fi

  # stdin from /dev/null: the loop reads the plan from stdin, the command must not eat it
  OUTPUT="$(npx -y "${SKILLS_PACKAGE}" "${ARGS[@]}" 2>&1 </dev/null)"

  if [[ "${?}" == "0" ]]; then
    DONE="$((DONE + 1))"
    echo "${GREEN}ok:${RESET}     ${TEXT}"
    if [[ "${SCOPE}" == "local" ]]; then
      CHANGED_LOCAL="1"
    fi
  else
    FAILED="$((FAILED + 1))"
    if [[ "${OPERATION}" == "add" ]]; then
      FAILED_ADD="${FAILED_ADD}${NAME}"$'\n'
    fi
    cat <<EEE
${RED}FAILED:${RESET} ${TEXT}

${OUTPUT}

EEE
  fi
done < "${TMP_DIR}/plan"

if [[ "${CHANGED_LOCAL}" == "1" ]]; then
  echo "chore(skills): change set of local skills" | /bin/bash "${COMMITS_MANAGER}" add --if-changed .agents .claude/skills skills-lock.json || true
fi

# ---- step 5: general status

if [[ "${FAILED}" != "0" ]]; then
  cat <<EEE
${RED}${BOLD}
❌ failed commands: >${FAILED}<, successful: >${DONE}< - see above
${RESET}
EEE
  exit 1
fi

cat <<EEE
${GREEN}${BOLD}
🎉 all good - >${DONE}< commands executed
${RESET}
EEE
