#
# AI agents read their instructions from AGENTS.md (most of them) or CLAUDE.md (claude code) in the root of
# the project. Without any of them the agent works with no project rules at all.
# The files are composed in AgentsMD Studio (library of snippets, pages/ai/xx/agents_md/CONTEXT.md), so the fix
# is to open this project there: "agentsmd" called without arguments in the directory of the project.
#
#   CHECK: file AGENTS.md or CLAUDE.md exists in current directory (one of them is enough)
#   FIX:   1. one question (bash/prompt/radio.sh): no (default, also esc and without terminal) / yes
#          2. yes: ~/.config/agentsmd-studio/agentsmd (no arguments) - opens the project of current directory
#             in AgentsMD Studio
#
# - this script creates no file itself: the file is generated from AgentsMD Studio, so the label stays ERROR
#   until it is saved from there
# - only current directory is checked, not subdirectories
# - symlink counts when it points to an existing file
# - agentsmd is called by its absolute path, not through PATH: ${HOME}/.config/agentsmd-studio/agentsmd
#   It takes no arguments ("agentsmd new_project" is gone, see: agentsmd --help)
# Requires: AgentsMD Studio installed in ~/.config/agentsmd-studio
#
# Called by ../status.sh, contract of scripts: ../DESING_STATUS.md
#   cd /any/project (its root)
#   /bin/bash /path/to/agents_md.sh --label   # prints "ERROR ..." or "CORRECT ...", changes nothing
#   /bin/bash /path/to/agents_md.sh           # fix, safe to repeat. Exit code 0 = done or skipped, 1 = error
#

GRAY=$'\033[38;5;244m'
RED=$'\033[31m'
GREEN=$'\033[32m'
RESET=$'\033[0m'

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

_PWD="$(pwd)"

# needed only to reach the menu: bash/prompt/radio.sh
_ROOT="$(cd "${_DIR}/../../../../.." && pwd)"

RADIO="${_ROOT}/bash/prompt/radio.sh"

SUBJECT="AGENTS.md / CLAUDE.md"

# absolute path on purpose: independent from PATH of the shell which called status.sh
AGENTSMD="${HOME}/.config/agentsmd-studio/agentsmd"

FILES=("AGENTS.md" "CLAUDE.md")

# sets REASON, returns 0 = as expected, 1 = fix is needed
function check {

  local NAME
  local FOUND=""

  for NAME in "${FILES[@]}"; do

    if [[ -f "${_PWD}/${NAME}" ]]; then

      FOUND="${FOUND}${FOUND:+, }${NAME}"
    fi
  done

  if [[ -n "${FOUND}" ]]; then

    REASON="found ${FOUND}"

    return 0
  fi

  REASON="none of them here, pick to run: agentsmd (asks first)"

  return 1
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

    if check; then

      echo "${GREEN}${SUBJECT}: nothing to do, ${REASON}${RESET}"

      pause

      exit 0
    fi

    if [[ ! -f "${AGENTSMD}" ]]; then

      fail "AgentsMD Studio is not installed, file not found AGENTSMD=>${AGENTSMD}<"
    fi

    cat <<EEE
${GRAY}
no AGENTS.md and no CLAUDE.md in ${_PWD}

AI agents have no project instructions here. Suggested:

  ${AGENTSMD}

opens the project of this directory in AgentsMD Studio, the file is composed and saved from there
${RESET}
run it? (esc = no)

EEE

    # "no" is first = default, also without terminal. Not zero exit code = esc
    if ! ANSWER="$(/bin/bash "${RADIO}" --list <(printf '%s\n' "no: nothing will be executed" "yes: run ${AGENTSMD}"))"; then

      ANSWER="no"
    fi

    if [[ "${ANSWER}" != "yes" ]]; then

      echo "${SUBJECT}: skipped, nothing was executed"

      pause

      exit 0
    fi

    echo "${GRAY}${AGENTSMD}${RESET}"

    "${AGENTSMD}" || fail "agentsmd failed, AGENTSMD=>${AGENTSMD}< pwd=>${_PWD}<"

    check

    cat <<EEE
${GRAY}
current state: ${REASON}
${RESET}
EEE

    pause
    ;;
  *)

    echo "${RED}${0} error: unknown argument \${1}=>${1}<, expected --label or nothing${RESET}" >&2

    exit 1
    ;;
esac
