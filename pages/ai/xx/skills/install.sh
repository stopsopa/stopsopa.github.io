#
# Installs all skills listed in skills-lock.json of current working directory - exactly the versions
# recorded there (like "npm ci" for skills). For a fresh clone of a project which has skills-lock.json committed.
# Designed to be executed from any directory - works on current working directory.
#
# Registered in pages/ai/xx/skills/xx.ts as command "install" (menu behind alias "ai" -> skills).
#
# Steps:
#   1. check that ./skills-lock.json exists (when not: error, nothing is executed)
#   2. NODE_OPTIONS= npx -y skills experimental_install --frozen-lockfile
#      output of the command is shown as it comes
#   3. general status: green with 🎉 when it worked, red when it failed (failed command is printed)
#
# Usage:
#   cd /any/project/directory
#   /bin/bash /path/to/pages/ai/xx/skills/install.sh
#
#   ai skills install
#
# Exit code:
#   0 - skills installed
#   1 - error (no npx, no skills-lock.json) or the command failed
#
# Requires: npx
#
export NODE_OPTIONS=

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

LOCK_FILE="${_PWD}/skills-lock.json"

# prints general failure in red and stops the script
function fail {
  cat <<EEE
${RED}${BOLD}
❌ ${0} error: ${1} (called in _PWD=>${_PWD}<)
${RESET}
EEE
  exit 1
}

if ! command -v npx >/dev/null 2>&1; then
  fail "npx is not installed"
fi

# ---- step 1: lock file

if [[ ! -f "${LOCK_FILE}" ]]; then
  fail "file >${LOCK_FILE}< doesn't exist - nothing to install from"
fi

# ---- step 2: execution

TEXT="NODE_OPTIONS= npx -y ${SKILLS_PACKAGE} experimental_install --frozen-lockfile"

cat <<EEE

${BOLD}Installing skills from${RESET} ${LOCK_FILE}

  ${YELLOW}${TEXT}${RESET}

EEE

# ---- step 3: general status

if ! npx -y "${SKILLS_PACKAGE}" experimental_install --frozen-lockfile; then
  cat <<EEE
${RED}${BOLD}
❌ FAILED: ${TEXT}
${RESET}
EEE
  exit 1
fi

echo "chore(skills): install skills from skills-lock.json" | /bin/bash "${COMMITS_MANAGER}" add --if-changed .agents .claude/skills skills-lock.json || true

cat <<EEE
${GREEN}${BOLD}
🎉 all good - skills from skills-lock.json installed
${RESET}
EEE
