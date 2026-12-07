
# Makes sure every skill installed globally in ~/.claude/skills has its entry in "skillOverrides" of ~/.claude/settings.json:
#
#   "skillOverrides": {
#     "ace-editor-web-component": "name-only",
#     "alert-webcomponent": "name-only",
#     ...
#   },
#
# Steps:
#   1. list skills: every directory ~/.claude/skills/<name> with SKILL.md inside (symlinks followed)
#      (the same list as pages/ai/xx/skills/list_claude_installed_skills.md)
#   2. for every skill: key "<name>" already in "skillOverrides" -> skip (value never changed),
#      otherwise add it with value "name-only"
#   3. every added / skipped key is printed to stdout (all skips first, then all additions),
#   4. keys of "skillOverrides" sorted alphabetically (all keys, also ones added by hand)
#      file is written only when something was added or order of keys changed
#
# ~/.claude/settings.json missing -> created as {} first. "skillOverrides" missing -> created.
# Safe to run many times (idempotent). Doesn't depend on current directory.
#
# Usage:
#   /bin/bash pages/ai/xx/skills/tweak_claude_settings.sh
#   ai skills -- "tweak ~/.claude/settings.json"
#
# Exit codes:
#   0 - ok (also when nothing had to be added)
#   1 - error (no node, no ~/.claude/skills, settings.json is not valid json)

set -e

GRAY=$'\033[38;5;244m'
GREEN=$'\033[32m'
RESET=$'\033[0m'

SKILLS_DIR="${HOME}/.claude/skills"
SETTINGS="${HOME}/.claude/settings.json"

if ! command -v node >/dev/null 2>&1; then
  echo "${0} error: node not found in PATH"
  exit 1
fi

if [[ ! -d "${SKILLS_DIR}" ]]; then
  echo "${0} error: directory SKILLS_DIR=>${SKILLS_DIR}< doesn't exist"
  exit 1
fi

if [[ ! -f "${SETTINGS}" ]]; then
  echo '{}' > "${SETTINGS}"
  echo "${GREEN}created${RESET} SETTINGS=>${SETTINGS}<"
fi

# 1. list of installed skills, one name per line
SKILLS="$(find -L "${SKILLS_DIR}" -mindepth 2 -maxdepth 2 -type f -name "SKILL.md" -exec dirname {} \; | xargs -n 1 basename | sort)"

if [[ -z "${SKILLS}" ]]; then
  echo "${GRAY}no skills found in SKILLS_DIR=>${SKILLS_DIR}<, nothing to do${RESET}"
  exit 0
fi

# 2. + 3. add missing keys, print what happened, write file only when changed
SKILLS="${SKILLS}" SETTINGS="${SETTINGS}" GRAY="${GRAY}" GREEN="${GREEN}" RESET="${RESET}" NODE_OPTIONS= node - <<'EEE'
const fs = require("fs");

const { SKILLS, SETTINGS, GRAY, GREEN, RESET } = process.env;

let data;
try {
  data = JSON.parse(fs.readFileSync(SETTINGS, "utf8"));
} catch (e) {
  console.log(`tweak_claude_settings.sh error: can't parse SETTINGS=>${SETTINGS}<: ${e.message}`);
  process.exit(1);
}

if (data.skillOverrides === undefined) {
  data.skillOverrides = {};
  console.log(`${GREEN}created${RESET} "skillOverrides"`);
}

const names = SKILLS.split("\n").filter(Boolean);

let added = 0;
let skipped = 0;

// first pass: only report keys which already exist (all skips together on top)
for (const key of names) {
  if (key in data.skillOverrides) {
    skipped += 1;
    console.log(`${GRAY}skip  "${key}": ${JSON.stringify(data.skillOverrides[key])}${RESET}`);
  }
}

// second pass: add missing keys (all additions together below skips)
for (const key of names) {
  if (!(key in data.skillOverrides)) {
    added += 1;
    data.skillOverrides[key] = "name-only";
    console.log(`${GREEN}added "${key}": "name-only"${RESET}`);
  }
}

// sort keys of "skillOverrides" alphabetically (all of them, also the ones not managed by this script)
const before = JSON.stringify(Object.keys(data.skillOverrides));
data.skillOverrides = Object.fromEntries(
  Object.entries(data.skillOverrides).sort(([a], [b]) => a.localeCompare(b)),
);
const sorted = before !== JSON.stringify(Object.keys(data.skillOverrides));

if (sorted) {
  console.log(`${GREEN}sorted${RESET} keys of "skillOverrides" alphabetically`);
}

if (added > 0 || sorted) {
  fs.writeFileSync(SETTINGS, JSON.stringify(data, null, 2) + "\n");
  console.log(`\n${GREEN}${SETTINGS} updated${RESET}: added ${added}, skipped ${skipped}, sorted ${sorted}`);
} else {
  console.log(`\n${GRAY}${SETTINGS} not changed${RESET}: added 0, skipped ${skipped}, already sorted`);
}
EEE
