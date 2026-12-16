#
# Switch: which personal gitignore this repository uses (core.excludesFile), global or .git/.gitignore_local.
# Both are fine, so it is a switch with a report and not a check, with one exception: file __linked/do_local_gitignore
# in the root of the repository says that this repository needs the local one.
#
#   CHECK: always CORRECT and says what is used now.
#          ERROR only when __linked/do_local_gitignore exists and local is not used (or its file is missing)
#   FIX:   switches to the other one, picking it again switches back:
#            local  - creates .git/.gitignore_local when missing (copy of the global gitignore, because git reads only
#                     one of them), appends missing lines of add_gitignore.txt, sets core.excludesFile in .git/config
#            global - removes core.excludesFile from .git/config, .git/.gitignore_local stays on the disk
#
# - exception from the contract: picked when CORRECT it does change something, that is its purpose
# - __linked/do_local_gitignore exists and local is used: not switched to global, the file has to be removed first
# - other file set in .git/config ("custom"): picking switches to local and prints the command restoring the old value
# - the same switch with a menu: pages/ai/xx/git/gitignore_source.sh (ai git -- 'gitignore source'). It is not called
#   from here because it runs status.sh at the end. Keep the way of switching the same in both
#
# Called by ../status.sh, contract of scripts: ../DESING_STATUS.md
#   cd /any/git/repository
#   /bin/bash /path/to/add_gitignore.sh --label   # prints "ERROR ..." or "CORRECT ...", changes nothing
#   /bin/bash /path/to/add_gitignore.sh           # SWITCHES on every call. Exit code 0 = done, 1 = error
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

SUBJECT="git personal gitignore"

MARKER="__linked/do_local_gitignore"

# sets REASON and:
#   CURRENT     - global, local, missing (local is set but the file doesn't exist), custom
#   CONFIGURED  - value from .git/config
#   LOCAL_FILE, GLOBAL_FILE
#   REQUIRED    - not empty when MARKER exists
# returns 0 = as expected, 1 = fix is needed, 2 = can't be checked
function check {

  local TOPLEVEL

  TOPLEVEL="$(git rev-parse --show-toplevel 2> /dev/null)"

  # git resolves relative core.excludesFile from the top level directory
  if [[ -z "${TOPLEVEL}" ]] || ! cd "${TOPLEVEL}"; then

    REASON="not a git repository"

    return 2
  fi

  if [[ -d ".git" ]]; then

    # relative on purpose: survives moving the repository and "xx --lock" expects exactly this value
    LOCAL_FILE=".git/.gitignore_local"
  else

    # linked worktree or submodule: .git is a file there, so only absolute path works
    LOCAL_FILE="$(cd "$(git rev-parse --git-common-dir)" && pwd -P)/.gitignore_local"
  fi

  # used when the repository has no own setting: global config, system config, default of git
  GLOBAL_FILE="$(git config --global --includes --type=path --get core.excludesFile 2> /dev/null)"

  if [[ -z "${GLOBAL_FILE}" ]]; then

    GLOBAL_FILE="$(git config --system --includes --type=path --get core.excludesFile 2> /dev/null)"
  fi

  if [[ -z "${GLOBAL_FILE}" ]]; then

    GLOBAL_FILE="${XDG_CONFIG_HOME:-${HOME}/.config}/git/ignore"
  fi

  CONFIGURED="$(git config --local --type=path --get core.excludesFile 2> /dev/null)"

  if [[ -z "${CONFIGURED}" ]]; then

    CURRENT="global"
    REASON="global is used (${GLOBAL_FILE/#${HOME}/~})"
  elif [[ "${CONFIGURED}" != "${LOCAL_FILE}" && "${CONFIGURED}" != "${TOPLEVEL}/${LOCAL_FILE}" ]]; then

    CURRENT="custom"
    REASON="custom is used (${CONFIGURED/#${HOME}/~})"
  elif [[ -f "${LOCAL_FILE}" ]]; then

    CURRENT="local"
    REASON="local is used (.git/.gitignore_local)"
  else

    CURRENT="missing"
    REASON="local is set but .git/.gitignore_local doesn't exist"
  fi

  REQUIRED=""

  if [[ -e "${MARKER}" ]]; then

    REQUIRED="1"
  fi

  if [[ "${CURRENT}" = "local" ]]; then

    if [[ -n "${REQUIRED}" ]]; then

      REASON="${REASON}, required by ${MARKER}"
    else

      REASON="${REASON}, pick to switch to global"
    fi

    return 0
  fi

  if [[ -n "${REQUIRED}" ]]; then

    REASON="${REASON} but ${MARKER} requires local, pick to switch to local"

    return 1
  fi

  if [[ "${CURRENT}" = "missing" ]]; then

    REASON="${REASON}, pick to create it"
  else

    REASON="${REASON}, pick to switch to local"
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

# appends lines of add_gitignore.txt which are not in LOCAL_FILE (exact match), nothing is removed or reordered
function add_lines {

  local LINE

  if [[ ! -f "${SOURCE}" ]]; then

    return 0
  fi

  # last line of existing file might have no new line at the end: our lines can't be glued to it
  if [[ -s "${LOCAL_FILE}" && -n "$(tail -c 1 "${LOCAL_FILE}")" ]]; then

    echo "" >> "${LOCAL_FILE}" || fail "can't write LOCAL_FILE=>${LOCAL_FILE}<"
  fi

  # second condition: last line of the list might have no new line at the end
  while IFS= read -r LINE || [[ -n "${LINE}" ]]; do

    if [[ -n "${LINE}" ]] && ! grep -qxF -- "${LINE}" "${LOCAL_FILE}"; then

      echo "${LINE}" >> "${LOCAL_FILE}" || fail "can't write LOCAL_FILE=>${LOCAL_FILE}<"

      echo "${GRAY}line added to ${LOCAL_FILE}: ${LINE}${RESET}"
    fi
  done < "${SOURCE}"
}

function switch_to_local {

  if [[ -f "${LOCAL_FILE}" ]]; then

    echo "${GRAY}reusing existing ${LOCAL_FILE}${RESET}"
  elif [[ -f "${GLOBAL_FILE}" ]]; then

    cp "${GLOBAL_FILE}" "${LOCAL_FILE}" || fail "can't copy GLOBAL_FILE=>${GLOBAL_FILE}< to LOCAL_FILE=>${LOCAL_FILE}<"

    echo "${GRAY}created ${LOCAL_FILE} as a copy of ${GLOBAL_FILE}${RESET}"
  else

    touch "${LOCAL_FILE}" || fail "can't create LOCAL_FILE=>${LOCAL_FILE}<"

    echo "${GRAY}created empty ${LOCAL_FILE}${RESET}"
  fi

  add_lines

  if [[ "${CURRENT}" = "custom" ]]; then

    echo "${YELLOW}to restore the old value: git config --local core.excludesFile \"${CONFIGURED}\"${RESET}"
  fi

  git config --local --replace-all core.excludesFile "${LOCAL_FILE}" || fail "can't set core.excludesFile"
}

function switch_to_global {

  git config --local --unset-all core.excludesFile || fail "can't remove core.excludesFile from .git/config"

  echo "${GRAY}${LOCAL_FILE} stays on the disk, it is reused after switching back${RESET}"

  if [[ -d "__linked" ]] && ! git check-ignore -q "__linked"; then

    echo "${YELLOW}warning: directory __linked is not ignored by git now${RESET}"
  fi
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

    if [[ "${CURRENT}" != "local" ]]; then

      switch_to_local
    elif [[ -n "${REQUIRED}" ]]; then

      echo "${YELLOW}not switched to global: ${MARKER} requires local, remove that file first${RESET}"
    else

      switch_to_global
    fi

    check || fail "${SUBJECT}: ${REASON}"

    echo "${GREEN}${SUBJECT}: ${REASON}${RESET}"

    pause
    ;;
  *)

    echo "${RED}${0} error: unknown argument \${1}=>${1}<, expected --label or nothing${RESET}" >&2

    exit 1
    ;;
esac
