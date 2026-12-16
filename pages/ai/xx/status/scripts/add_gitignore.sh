#
# Makes sure that .git/.gitignore_local of the repository in the current directory has all lines listed in
# add_gitignore.txt (next to this script). Created to have the same private ignore rules in every repository
# which uses own gitignore instead of the global one (pages/ai/xx/git/gitignore_source.sh, "ai git -- 'gitignore source'").
#
# - add_gitignore.txt: one rule per line, lines are compared and added exactly as they are (also comments),
#   empty lines are skipped. Empty file = nothing is required
# - missing lines are appended at the end, nothing is ever removed or reordered
# - .git/.gitignore_local is NOT created here: gitignore_source.sh creates it as a copy of the global gitignore
#   and reuses existing one as is, so a file with only our lines would lose all the global rules
#
# Executed by pages/ai/xx/status/status.sh (contract is described in ../DESING_STATUS.md).
#
# Usage:
#   cd /any/git/repository
#   /bin/bash /path/to/add_gitignore.sh --label   # one line: "ERROR ..." (even one line is missing) or "CORRECT ..."
#   /bin/bash /path/to/add_gitignore.sh           # adds missing lines (safe to repeat), prints what was added,
#                                                 # waits for a key (only in terminal). Exit 0: done, exit 1: error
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

SUBJECT=".git/.gitignore_local"

# sets REASON, TARGET and MISSING (lines to add), returns 0 = as expected, 1 = fix is needed, 2 = can't be checked
function check {

  local LINE
  local ALL="0"
  local COUNT="0"

  MISSING=""

  if [[ ! -f "${SOURCE}" ]]; then

    REASON="there is no list of lines, SOURCE=>${SOURCE}<"

    return 2
  fi

  # common dir: in linked worktree it is .git of the main one, the same file is used by gitignore_source.sh
  if ! TARGET="$(git rev-parse --git-common-dir 2> /dev/null)"; then

    REASON="not a git repository"

    return 2
  fi

  TARGET="${TARGET}/.gitignore_local"

  if [[ ! -f "${TARGET}" ]]; then

    REASON="doesn't exist, create it first: ai git -- 'gitignore source'"

    return 2
  fi

  # second condition: last line of the file might have no new line at the end
  while IFS= read -r LINE || [[ -n "${LINE}" ]]; do

    if [[ -z "${LINE}" ]]; then

      continue
    fi

    ALL="$((ALL + 1))"

    if ! grep -qxF -- "${LINE}" "${TARGET}"; then

      COUNT="$((COUNT + 1))"

      MISSING="${MISSING}${LINE}"$'\n'
    fi

  done < "${SOURCE}"

  if [[ "${COUNT}" != "0" ]]; then

    REASON="${COUNT} of ${ALL} lines missing, pick to add"

    return 1
  fi

  REASON="all lines present (${ALL})"

  if [[ "${ALL}" = "0" ]]; then

    REASON="nothing required, add_gitignore.txt is empty"
  fi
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

    if [[ "${CODE}" = "2" ]]; then

      fail "${SUBJECT}: ${REASON}, pwd=>$(pwd)<"
    fi

    if [[ "${CODE}" = "1" ]]; then

      ADD="${MISSING}"

      # last line of existing file might have no new line at the end: our lines can't be glued to it
      if [[ -s "${TARGET}" && -n "$(tail -c 1 "${TARGET}")" ]]; then

        ADD=$'\n'"${ADD}"
      fi

      printf '%s' "${ADD}" >> "${TARGET}" || fail "can't write TARGET=>${TARGET}<"

      cat <<EEE
${GREEN}${SUBJECT}: added${RESET}

${MISSING}
EEE
    else

      echo "${GREEN}${SUBJECT}: nothing to do, ${REASON}${RESET}"
    fi

    cat <<EEE
${GRAY}
list of lines: ${SOURCE}
checked file:  ${TARGET}
${RESET}
EEE

    if [[ "$(git config --type=path --get core.excludesFile)" != *"/.gitignore_local" ]]; then

      echo "${YELLOW}warning: this repository doesn't use that file now, switch it on: ai git -- 'gitignore source'${RESET}"
    fi

    pause
    ;;
  *)

    echo "${RED}${0} error: unknown argument \${1}=>${1}<, expected --label or nothing${RESET}" >&2

    exit 1
    ;;
esac
