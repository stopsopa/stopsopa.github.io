#
# Switch: which personal gitignore this repository uses (core.excludesFile), global or .git/.gitignore_local.
# Both are fine, so it is a switch with a report and not a check, with one exception: section of ai.md in the root of
# the repository, written by the switch, says that this repository needs the local one:
#
#   # gitignore_source.sh
#
#   local
#
#   CHECK: always CORRECT and says what is used now.
#          ERROR only when "local" is in that section and local is not used (or its file is missing)
#   FIX:   menu of pages/ai/xx/git/gitignore_source.sh (the same as: ai git -- 'gitignore source'), switching is done there.
#          Then, when local is used, missing lines of add_gitignore.txt are appended to .git/.gitignore_local
#
# - exceptions from the contract: picked when CORRECT it opens the menu too, and it asks, that is its purpose
# - --no-status: gitignore_source.sh runs status.sh at the end, here we are called by it already
# - without a terminal the menu takes the preselected option: the current one, or local when ai.md says so
#
# Called by ../status.sh, contract of scripts: ../DESING_STATUS.md
#   cd /any/git/repository
#   /bin/bash /path/to/add_gitignore.sh --label   # prints "ERROR ..." or "CORRECT ...", changes nothing
#   /bin/bash /path/to/add_gitignore.sh           # menu. Exit code 0 = done, 1 = error or still not as expected
#

GRAY=$'\033[38;5;244m'
RED=$'\033[31m'
GREEN=$'\033[32m'
YELLOW=$'\033[33m'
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

SOURCE="${_DIR}/add_gitignore.txt"

SWITCH="${_DIR}/../../git/gitignore_source.sh"

SUBJECT="git personal gitignore"

# sets REASON, CURRENT (global, local, keep = other file) and FILE, returns 0 = as expected, 1 = fix is needed,
# 2 = can't be checked
function check {

  local STATE
  local DECLARED

  if ! STATE="$(/bin/bash "${SWITCH}" --state 2> /dev/null)"; then

    REASON="not a git repository"

    return 2
  fi

  # not "read" with IFS=tab: it joins tabs, so empty DECLARED would be lost
  CURRENT="${STATE%%$'\t'*}"
  FILE="${STATE##*$'\t'}"
  DECLARED="${STATE#*$'\t'}"
  DECLARED="${DECLARED%%$'\t'*}"

  REASON="${CURRENT/keep/custom} is used (${FILE/#${HOME}/~})"

  if [[ "${CURRENT}" = "local" ]]; then

    REASON="local is used (.git/.gitignore_local)"

    if [[ ! -f "${FILE}" ]]; then

      REASON="local is set but .git/.gitignore_local doesn't exist"
    fi
  fi

  if [[ "${DECLARED}" = "local" ]] && [[ "${CURRENT}" != "local" || ! -f "${FILE}" ]]; then

    REASON="ai.md says local but ${REASON}, pick to switch"

    return 1
  fi

  REASON="${REASON}, pick to switch"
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

# appends lines of add_gitignore.txt which are not in FILE (exact match), nothing is removed or reordered
function add_lines {

  local LINE

  if [[ ! -f "${SOURCE}" ]]; then

    return 0
  fi

  # last line of existing file might have no new line at the end: our lines can't be glued to it
  if [[ -s "${FILE}" && -n "$(tail -c 1 "${FILE}")" ]]; then

    echo "" >> "${FILE}" || fail "can't write FILE=>${FILE}<"
  fi

  # second condition: last line of the list might have no new line at the end
  while IFS= read -r LINE || [[ -n "${LINE}" ]]; do

    if [[ -n "${LINE}" ]] && ! grep -qxF -- "${LINE}" "${FILE}"; then

      echo "${LINE}" >> "${FILE}" || fail "can't write FILE=>${FILE}<"

      echo "${GRAY}line added to ${FILE}: ${LINE}${RESET}"
    fi
  done < "${SOURCE}"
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

    if [[ "${CODE}" = "2" ]]; then

      fail "${SUBJECT}: ${REASON}, pwd=>$(pwd)<"
    fi

    # also after esc in the menu: it exits with 1, the reason is already printed
    if ! /bin/bash "${SWITCH}" --select --no-status; then

      pause

      exit 1
    fi

    check
    CODE="${?}"

    if [[ "${CURRENT}" = "local" ]]; then

      add_lines
    elif [[ -d "$(git rev-parse --show-toplevel)/__linked" ]] && ! git check-ignore -q "$(git rev-parse --show-toplevel)/__linked"; then

      echo "${YELLOW}warning: directory __linked is not ignored by git now${RESET}"
    fi

    if [[ "${CODE}" != "0" ]]; then

      fail "${SUBJECT}: ${REASON}"
    fi

    echo "${GREEN}${SUBJECT}: ${REASON}${RESET}"

    pause
    ;;
  *)

    echo "${RED}${0} error: unknown argument \${1}=>${1}<, expected --label or nothing${RESET}" >&2

    exit 1
    ;;
esac
