#
# Only names of global skills are loaded to the context of Claude Code, not whole descriptions.
#
#   CHECK: every skill from ~/.claude/skills is "name-only" in "skillOverrides" of ~/.claude/settings.json
#   FIX:   sets missing and different ones (also "off") to "name-only", prints old values, sorts the keys
#
# Entries of skills which are not in ~/.claude/skills (e.g. from plugins) are neither checked nor changed.
# Requires: node
#
# Called by ../status.sh, contract of scripts: ../DESING_STATUS.md
#   cd /any/directory (the check is global)
#   /bin/bash /path/to/claude_skills_name_only.sh --label   # prints "ERROR ..." or "CORRECT ...", changes nothing
#   /bin/bash /path/to/claude_skills_name_only.sh           # fix, safe to repeat. Exit code 0 = done, 1 = error
#

RED=$'\033[31m'
GREEN=$'\033[32m'
RESET=$'\033[0m'

SUBJECT="claude skills name-only"

SKILLS_DIR="${HOME}/.claude/skills"

SETTINGS="${HOME}/.claude/settings.json"

# Compares SKILLS (one name per line) with settings.json.
#   settings check   # prints the reason for the label, exit code: 0 = as expected, 1 = fix is needed, 2 = can't be checked
#   settings fix     # writes the file, prints changes, exit code: 0 = done, other = failed
function settings {

  # NODE_OPTIONS: vscode terminal injects debugger bootloader through it - not wanted here
  MODE="${1}" SKILLS="${SKILLS}" SETTINGS="${SETTINGS}" NODE_OPTIONS="" node - <<'EEE'
const fs = require("fs");

const { MODE, SKILLS, SETTINGS } = process.env;

const isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);

let data = {};

if (fs.existsSync(SETTINGS)) {
  try {
    data = JSON.parse(fs.readFileSync(SETTINGS, "utf8"));
  } catch (e) {
    console.log("~/.claude/settings.json is not valid json, correct it manually");
    process.exit(2);
  }
}

if (!isObject(data) || (data.skillOverrides !== undefined && !isObject(data.skillOverrides))) {
  console.log(`~/.claude/settings.json or its "skillOverrides" is not an object, correct it manually`);
  process.exit(2);
}

const overrides = data.skillOverrides || {};

const names = SKILLS.split("\n").filter(Boolean);

const wrong = names.filter((name) => overrides[name] !== "name-only");

if (MODE === "check") {
  if (wrong.length) {
    console.log(`${wrong.length} of ${names.length} skills are not name-only, pick to set them`);
    process.exit(1);
  }

  console.log(`all skills are set (${names.length})`);
  process.exit(0);
}

for (const name of wrong) {
  const before = name in overrides ? JSON.stringify(overrides[name]) : "missing";
  console.log(`"${name}": ${before} -> "name-only"`);
  overrides[name] = "name-only";
}

data.skillOverrides = Object.fromEntries(Object.entries(overrides).sort(([a], [b]) => a.localeCompare(b)));

fs.writeFileSync(SETTINGS, JSON.stringify(data, null, 2) + "\n");
EEE
}

# sets REASON and SKILLS, returns 0 = as expected, 1 = fix is needed, 2 = can't be checked
function check {

  if ! command -v node > /dev/null 2>&1; then

    REASON="node is not installed"

    return 2
  fi

  SKILLS=""

  if [[ -d "${SKILLS_DIR}" ]]; then

    SKILLS="$(find -L "${SKILLS_DIR}" -mindepth 2 -maxdepth 2 -type f -name 'SKILL.md' | sed -e 's#/SKILL\.md$##' -e 's#^.*/##' | sort)"
  fi

  if [[ -z "${SKILLS}" ]]; then

    REASON="no skills in ~/.claude/skills"

    return 0
  fi

  # exit code of the function is the exit code of this assignment
  REASON="$(settings check)"
}

# the menu of status.sh covers the output, so it has to wait until the output is read
function pause {

  if [[ -t 0 ]]; then

    printf '\n%s' "${GREEN}Press any key to continue...${RESET}"

    IFS= read -r -s -n 1

    echo ""
  fi
}

function fail {

  echo "${RED}${0} error: ${1}${RESET}" >&2

  pause

  exit 1
}

case "${1}" in
  --label)

    if check; then

      echo "CORRECT ${SUBJECT}: ${REASON}"
    else

      echo "ERROR   ${SUBJECT}: ${REASON}"
    fi
    ;;
  "")

    check
    CODE="${?}"

    if [[ "${CODE}" = "0" ]]; then

      echo "${GREEN}${SUBJECT}: nothing to do, ${REASON}${RESET}"
    elif [[ "${CODE}" = "1" ]]; then

      settings fix || fail "can't update SETTINGS=>${SETTINGS}<"

      cat <<EEE

${GREEN}${SUBJECT}: ${SETTINGS} updated${RESET}
EEE
    else

      fail "${REASON}, SETTINGS=>${SETTINGS}<"
    fi

    pause
    ;;
  *)

    echo "${RED}${0} error: unknown argument \${1}=>${1}<, expected --label or nothing${RESET}" >&2

    exit 1
    ;;
esac
