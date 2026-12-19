#!/bin/bash
#
# Removes from the current project every skill that is also installed globally,
# then prints the commands needed to reinstall all global skills.
#
# Skills living in ./skills of the current project are never touched: that directory holds sources
# of skills developed in the project, "skills ls" just happens to list them as local ones.
#
# Registered in pages/ai/xx/skills/xx.ts as command "auto_reconcile" (menu behind alias "ai" -> skills).
#
# Usage:
#   /bin/bash reconcile_skill.sh
#   /bin/bash reconcile_skill.sh --dry-run
#   ai skills auto_reconcile
#   ai skills auto_reconcile --dry-run
#   curl -fsSL https://stopsopa.github.io/pages/ai/xx/skills/reconcile_skill.sh | bash
#   curl -fsSL https://stopsopa.github.io/pages/ai/xx/skills/reconcile_skill.sh | bash -s -- --dry-run
#
# Agents used in the printed "skills add" commands can be overridden:
#   SKILLS_AGENTS="claude-code cursor" /bin/bash reconcile_skill.sh
#
# NOTE: every npx call has stdin redirected from /dev/null and node receives its
# data through env vars - that way nothing can swallow the script itself when
# it is piped into bash.

set -e
set -o pipefail

export NODE_OPTIONS=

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

# commit note, see pages/ai/PROMPT.md "Commit notes". Optional: never changes the result of this script.
# Not available when the script is piped into bash (curl ... | bash)
COMMITS_MANAGER="${_DIR}/../status/scripts/git_auto_commit/commits_manager.sh"

DRY_RUN="0"
if [ "${1}" = "--dry-run" ]; then
  DRY_RUN="1"
fi

SKILLS_AGENTS="${SKILLS_AGENTS:-claude-code universal}"

for BIN in node npx; do
  if ! command -v "${BIN}" >/dev/null 2>&1; then
    echo "${0} error: ${BIN} is not installed" >&2
    exit 1
  fi
done

LOCAL_JSON="$(npx --yes skills ls --json </dev/null)"
GLOBAL_JSON="$(npx --yes skills ls -g --json </dev/null)"

# directory ./skills of the project holds SOURCES of skills (not installed ones) - never touched, see below
SKILLS_SOURCES_PREFIX="$(pwd)/skills/"

export LOCAL_JSON GLOBAL_JSON SKILLS_AGENTS SKILLS_SOURCES_PREFIX

# names of skills installed locally which also exist globally, one per line
TO_REMOVE="$(
  cat <<'EEE' | node
const parse = (name) => {
  try {
    const list = JSON.parse(process.env[name]);
    if (!Array.isArray(list)) {
      throw new Error("not an array");
    }
    return list;
  } catch (e) {
    console.error(`reconcile_skill.sh error: can't parse ${name}: ${e.message}`);
    process.exit(1);
  }
};
const globalNames = new Set(parse("GLOBAL_JSON").map((s) => s.name));
/**
 * "skills ls" lists also skills found in ./skills of the project - those are sources of skills
 * developed in this repository, not installed ones, so they are skipped (never removed).
 * The same as:
 *   npx skills ls --json | jq --arg pwd "$PWD" '[.[] | select(.path | startswith($pwd + "/skills/") | not)]'
 */
const duplicated = parse("LOCAL_JSON")
  .filter((s) => !String(s.path || "").startsWith(process.env.SKILLS_SOURCES_PREFIX))
  .map((s) => s.name)
  .filter((name) => globalNames.has(name));
if (duplicated.length > 0) {
  console.log(duplicated.join("\n"));
}
EEE
)"

echo ""
if [ -z "${TO_REMOVE}" ]; then
  echo "Nothing to remove: no local skill is installed globally"
else
  echo "Local skills which are also installed globally:"
  while IFS= read -r SKILL; do
    if [ "${DRY_RUN}" = "1" ]; then
      echo "    [dry-run] npx skills remove ${SKILL} -y"
    else
      echo "    npx skills remove ${SKILL} -y"
      npx --yes skills remove "${SKILL}" -y </dev/null
    fi
  done <<<"${TO_REMOVE}"

  if [[ "${DRY_RUN}" = "0" && -f "${COMMITS_MANAGER}" ]]; then
    echo "chore(skills): remove local skills which are installed globally" | /bin/bash "${COMMITS_MANAGER}" add --if-changed .agents .claude/skills skills-lock.json || true
  fi
fi

echo ""
echo "Globally installed skills:"
echo ""

cat <<'EEE' | node
const fs = require("fs");
const os = require("os");
const path = require("path");

// "skills ls --json" doesn't expose where a skill came from, the global lock file does
const lockFile = process.env.XDG_STATE_HOME
  ? path.join(process.env.XDG_STATE_HOME, "skills", ".skill-lock.json")
  : path.join(os.homedir(), ".agents", ".skill-lock.json");

let lock = {};
try {
  lock = JSON.parse(fs.readFileSync(lockFile, "utf8")).skills || {};
} catch (e) {
  console.error(`reconcile_skill.sh warning: can't read ${lockFile}: ${e.message}`);
}

const agents = process.env.SKILLS_AGENTS;
const names = JSON.parse(process.env.GLOBAL_JSON)
  .map((s) => s.name)
  .sort();

// widths of the longest source and name, to align arguments of printed commands vertically
const known = names.filter((name) => lock[name] && lock[name].source);
const sourceWidth = Math.max(0, ...known.map((name) => lock[name].source.length));
const nameWidth = Math.max(0, ...known.map((name) => name.length));

console.log("    npm install -g skills");
for (const name of names) {
  const source = lock[name] && lock[name].source;
  if (source) {
    console.log(
      `    npx skills add ${source.padEnd(sourceWidth)} --skill ${name.padEnd(nameWidth)} -g -a ${agents} -y`,
    );
  } else {
    console.log(`    # ${name} - unknown source (not found in ${lockFile})`);
  }
}
if (names.length === 0) {
  console.log("    # no skills installed globally");
}

console.log(`

  NODE_OPTIONS= npx -y skills update -p -y -g

  cd ~/Workspace/SPECIAL_storage/SPECIAL_storage
  gits diff

  https://stopsopa.github.io/pages/ai/index.html#skills
`)
EEE

echo ""
