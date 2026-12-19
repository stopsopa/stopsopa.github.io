#
# Updates installed skills: local (of current working directory), global or both.
# Designed to be executed from any directory - "local" means current working directory.
#
# Registered in pages/ai/xx/skills/xx.ts as command "update" (menu behind alias "ai" -> skills).
#
# Steps:
#   1. which skills - argument or asked interactively:
#        [l] local    NODE_OPTIONS= npx -y skills update -p -y
#        [g] global   NODE_OPTIONS= npx -y skills update -p -y -g
#        [b] both     local first, then global
#   2. commands are executed, output of each is shown as it comes
#   3. general status: green with 🎉 when everything worked, red when anything failed
#      (failed command is printed)
#
# Usage:
#   cd /any/project/directory
#
#   # asked interactively
#   /bin/bash /path/to/pages/ai/xx/skills/update.sh
#   ai skills update
#
#   # no question
#   ai skills update local
#   ai skills update global
#   ai skills update both
#
# Exit code:
#   0 - all commands worked, or stopped by the user
#   1 - error (wrong argument, no npx, no terminal for the question) or at least one command failed
#
# Requires: npx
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

if ! command -v npx >/dev/null 2>&1; then
  fail "npx is not installed"
fi

if [[ "${#}" -gt 1 ]]; then
  fail "expected at most one argument (local, global or both), given >${#}<"
fi

# ---- step 1: which skills

SCOPE="${1}"

if [[ -z "${SCOPE}" ]]; then
  if [[ ! -t 0 ]]; then
    if ! (: </dev/tty) 2>/dev/null; then
      fail "no terminal available for the question - provide argument: local, global or both"
    fi
    exec </dev/tty
  fi

  cat <<EEE

${BOLD}Which skills to update?${RESET}

  [l] local  ${GRAY}(skills of ${_PWD})${RESET}
  [g] global ${GRAY}(~/.agents/skills)${RESET}
  [b] both
  [q] quit

EEE
  while [[ -z "${SCOPE}" ]]; do
    read -r -p "[l/g/b/q]: " ANSWER
    case "${ANSWER}" in
      l|L) SCOPE="local" ;;
      g|G) SCOPE="global" ;;
      b|B) SCOPE="both" ;;
      q|Q)
        echo "stopped, nothing changed"
        exit 0
        ;;
      *) echo "unknown answer >${ANSWER}<" ;;
    esac
  done
fi

if [[ "${SCOPE}" != "local" && "${SCOPE}" != "global" && "${SCOPE}" != "both" ]]; then
  fail "unknown argument >${SCOPE}<, allowed: local, global, both"
fi

# ---- step 2: execution

DONE="0"
FAILED="0"

# Runs "update" for one scope, first argument: local or global. Output of the command goes straight to the terminal.
function update {
  local ARGS=(update -p -y)
  if [[ "${1}" == "global" ]]; then
    ARGS+=(-g)
  fi
  local TEXT="NODE_OPTIONS= npx -y ${SKILLS_PACKAGE} ${ARGS[*]}"

  cat <<EEE

${BOLD}${1}:${RESET} ${YELLOW}${TEXT}${RESET}

EEE

  if npx -y "${SKILLS_PACKAGE}" "${ARGS[@]}"; then
    DONE="$((DONE + 1))"
  else
    FAILED="$((FAILED + 1))"
    cat <<EEE

${RED}FAILED:${RESET} ${TEXT}
EEE
  fi
}

if [[ "${SCOPE}" == "local" || "${SCOPE}" == "both" ]]; then
  update local
fi

if [[ "${SCOPE}" == "global" || "${SCOPE}" == "both" ]]; then
  update global
fi

# also when something failed: part of skills might be updated
if [[ "${SCOPE}" != "global" ]]; then
  echo "chore(skills): update local skills" | /bin/bash "${COMMITS_MANAGER}" add --if-changed .agents .claude/skills skills-lock.json || true
fi

# ---- step 3: general status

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
🎉 all good - skills updated (${SCOPE})
${RESET}
EEE
