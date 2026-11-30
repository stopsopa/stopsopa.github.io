
#
# Interactive selection of INDIVIDUAL commits of the current branch (repository in $(pwd)) with checkboxes.
# Helper for other scripts of this directory - it only selects, it changes nothing.
# For selecting a range of commits (two ends) see select_commits_from_list.sh.
#
# Steps:
#   1. numbered list of commits of the current branch (newest first) is shown (lib/list_ui.sh):
#      up/down, page up/down, home/end, space to check / uncheck, a to check / uncheck all,
#      enter to confirm, esc to abort. Nothing wraps.
#   2. full hashes of checked commits are printed to stdout, one per line,
#      in the order of the list (newest first)
#
# The whole interface goes to /dev/tty and stderr, stdout carries only the result, so:
#
#   PICKED=()
#   while IFS= read -r LINE; do
#     if [[ -n "${LINE}" ]]; then
#       PICKED+=("${LINE}")
#     fi
#   done <<< "$(/bin/bash "${_DIR}/lib/select_commits_checkboxes.sh")"
#
#   # list is limited to 500 newest commits by default, first argument changes it
#   /bin/bash "${_DIR}/lib/select_commits_checkboxes.sh" 5000
#
# Exit codes:
#   0 - at least one hash printed
#   1 - aborted (esc, ctrl+c), nothing checked or error (not a git repository, no commits)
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

UI_MODE="multi"
UI_CURSOR="0"
UI_ANCHOR=""
UI_TITLE="Check commits (space), then confirm (enter)"

if ! list_ui; then
  fail "nothing selected"
fi

FOUND="0"
for I in "${!LIST_HASHES[@]}"; do
  if [[ "${UI_CHECKED[${I}]}" == "1" ]]; then
    FOUND="1"
    echo "${LIST_HASHES[${I}]}"
    echo "checked: ${UI_LABELS[${I}]}" >&2
  fi
done

if [[ "${FOUND}" == "0" ]]; then
  fail "nothing checked"
fi
