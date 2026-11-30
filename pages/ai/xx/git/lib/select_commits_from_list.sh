
#
# Interactive selection of a range of commits of the current branch (repository in $(pwd)).
# Helper for other scripts of this directory - it only selects, it changes nothing.
#
# Steps:
#   1. list of commits of the current branch (newest first) is shown in the fuzzy finder (bash/file/fuzzy.ts):
#      type to filter, up/down to move, enter to pick, esc to abort
#   2. pick first end of the range, then the second end (any order, the same commit twice = one commit)
#   3. script figures out which one is older and prints both full hashes in one line to stdout:
#        <older_hash> <newer_hash>
#
# The whole interface goes to /dev/tty and stderr, stdout carries only the result, so:
#
#   RANGE="$(/bin/bash "${_DIR}/lib/select_commits_from_list.sh")"
#   if [[ -z "${RANGE}" ]]; then
#     echo "nothing selected"
#     exit 1
#   fi
#   read -r OLDER NEWER <<< "${RANGE}"
#
#   # list is limited to 500 newest commits by default, first argument changes it
#   RANGE="$(/bin/bash "${_DIR}/lib/select_commits_from_list.sh" 5000)"
#
# Exit codes:
#   0 - range printed
#   1 - aborted (esc, ctrl+c) or error (not a git repository, no commits, no node, commits not on one line of history)
#

_SHELL="$(ps -p $$ -o comm=)"; # bash || sh || zsh
_SHELL="$(basename ${_SHELL//-/})"
case ${_SHELL} in
  zsh)
    _DIR="$( cd "$( dirname "${(%):-%x}" )" && pwd -P )"
    _0="$( basename "${(%):-%N}" )"
    _SCRIPT="${(%):-%N}"
    _BINARY="/bin/zsh"
    ;;
  sh)
    # be carefull this will not work when sourcing this file in sh shell
    # will though work when called /bin/sh my_script.sh from any shell
    _DIR="$( cd "$( dirname "${0}" )" && pwd -P )"
    _0="$( basename "${0}" )"
    _SCRIPT="${0}"
    _BINARY="/bin/sh"
    ;;
  *)
    _DIR="$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd -P )"
    _0="$( basename "${BASH_SOURCE[0]}" )"
    _SCRIPT="${BASH_SOURCE[0]}"
    _BINARY="/bin/bash"
    ;;
esac
_PWD="$(pwd)"

# root of the repository this script lives in - only to reach the fuzzy finder
_ROOT="$(cd "${_DIR}/../../../../.." && pwd)"
FUZZY="${_ROOT}/bash/file/fuzzy.ts"

BOLD=$'\033[1m'
RESET=$'\033[0m'

# prints error in the standard format (to stderr - stdout is reserved for the result) and stops the script
function fail {
  echo "${0} error: ${1} (called in _PWD=>${_PWD}<)" >&2
  exit 1
}

LIMIT="${1:-500}"

if [[ ! "${LIMIT}" =~ ^[0-9]+$ ]]; then
  fail "first argument (limit of listed commits) is not a number >${LIMIT}<"
fi

if ! git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  fail "not inside git repository"
fi

if [[ ! -f "${FUZZY}" ]]; then
  fail "fuzzy finder not found >${FUZZY}<"
fi

if ! command -v node >/dev/null 2>&1; then
  fail "node is required to run >${FUZZY}<"
fi

LIST="$(git log --format='%h %ad %s' --date=short -n "${LIMIT}" HEAD 2>/dev/null)"

if [[ -z "${LIST}" ]]; then
  fail "no commits on the current branch"
fi

# shows the list in the fuzzy finder with title given in first argument, prints full hash of the picked commit
function pick {
  local LINE=""
  echo "${BOLD}${1}${RESET} (type to filter, up/down, enter to pick, esc to abort)" >&2
  LINE="$(printf '%s\n' "${LIST}" | NODE_OPTIONS= node "${FUZZY}")"
  if [[ -z "${LINE}" ]]; then
    return 1
  fi
  echo "  ${LINE}" >&2
  git rev-parse --verify --quiet "${LINE%% *}^{commit}"
}

HASH_A="$(pick "Pick first end of the range")"
if [[ -z "${HASH_A}" ]]; then
  fail "nothing selected"
fi

HASH_B="$(pick "Pick second end of the range")"
if [[ -z "${HASH_B}" ]]; then
  fail "nothing selected"
fi

# figure out which is which: older one is an ancestor of the newer one
if git merge-base --is-ancestor "${HASH_A}" "${HASH_B}"; then
  echo "${HASH_A} ${HASH_B}"
elif git merge-base --is-ancestor "${HASH_B}" "${HASH_A}"; then
  echo "${HASH_B} ${HASH_A}"
else
  fail "commits are not on the same line of history >${HASH_A}< >${HASH_B}<"
fi
