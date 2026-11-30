
#
# Interactive selection of a RANGE of commits of the current branch (repository in $(pwd)).
# Helper for other scripts of this directory - it only selects, it changes nothing.
# For selecting individual commits (checkboxes) see select_commits_checkboxes.sh.
#
# Steps:
#   1. numbered list of commits of the current branch (newest first) is shown (lib/list_ui.sh):
#      up/down, page up/down, home/end, enter to pick, esc to abort. Nothing wraps.
#   2. pick first end of the range, then the second end (any order, the same commit twice = one commit).
#      While picking the second end all commits of the range are marked with *.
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
#   1 - aborted (esc, ctrl+c) or error (not a git repository, no commits, commits not on one line of history)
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

# function list_ui (_DIR is used only to reach that helper)
source "${_DIR}/list_ui.sh"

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

# commits of the current branch, newest first: full hash for the result, the rest is the row of the list
LIST_HASHES=()
UI_LABELS=()
while IFS= read -r LINE; do
  if [[ -n "${LINE}" ]]; then
    LIST_HASHES+=("${LINE%% *}")
    UI_LABELS+=("${LINE#* }")
  fi
done <<< "$(git log --format='%H %h %ad %s' --date=short -n "${LIMIT}" HEAD 2>/dev/null)"

if [[ "${#LIST_HASHES[@]}" == "0" ]]; then
  fail "no commits on the current branch"
fi

UI_MODE="single"
UI_CURSOR="0"

UI_TITLE="Pick FIRST end of the range"
UI_ANCHOR=""
if ! list_ui; then
  fail "nothing selected"
fi
INDEX_A="${UI_CURSOR}"
echo "first:  ${UI_LABELS[${INDEX_A}]}" >&2

# second end: starts on the first one, rows between both ends are marked
UI_TITLE="Pick SECOND end of the range (* = commits of the range)"
UI_ANCHOR="${INDEX_A}"
if ! list_ui; then
  fail "nothing selected"
fi
INDEX_B="${UI_CURSOR}"
echo "second: ${UI_LABELS[${INDEX_B}]}" >&2

HASH_A="${LIST_HASHES[${INDEX_A}]}"
HASH_B="${LIST_HASHES[${INDEX_B}]}"

# figure out which is which: older one is an ancestor of the newer one
if git merge-base --is-ancestor "${HASH_A}" "${HASH_B}"; then
  echo "${HASH_A} ${HASH_B}"
elif git merge-base --is-ancestor "${HASH_B}" "${HASH_A}"; then
  echo "${HASH_B} ${HASH_A}"
else
  fail "commits are not on the same line of history >${HASH_A}< >${HASH_B}<"
fi
