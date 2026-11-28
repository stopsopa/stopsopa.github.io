#
# Interactive "who and when changed this file / these lines".
# Read only - changes nothing in the repository, so there is no confirmation page.
#
# Steps:
#   1. file (argument or asked, tab completion works), optional range of lines (arguments or asked)
#   2. list of commits which touched the file / the lines (hash, date, author, subject),
#      up/down arrows + enter shows the diff of the picked commit (limited to the file / the lines) in pager
#   3. after closing the pager (q) the list is back, q in the list quits
#
# Under the hood:
#   whole file -> git log --follow -- <file>           (follows renames)
#   lines      -> git log -L <first>,<last>:<file>     (follows the lines through history)
#
# Usage (run from inside of the git repository, file path relative to current directory):
#
#   /bin/bash pages/ai/xx/git/who.sh                      # asks for file and lines
#   /bin/bash pages/ai/xx/git/who.sh js/doace.js          # asks for lines (empty = whole file)
#   /bin/bash pages/ai/xx/git/who.sh js/doace.js 10       # only line 10
#   /bin/bash pages/ai/xx/git/who.sh js/doace.js 10 25    # lines 10-25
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

source "${_DIR}/lib.sh"

require_repo

# ---- step 1: file and lines

FILE="${1}"
FIRST="${2}"
LAST="${3}"

if [[ -z "${FILE}" ]]; then
  read -e -r -p "File: " FILE
fi

if [[ ! -f "${FILE}" ]]; then
  fail "file doesn't exist FILE=>${FILE}<"
fi

if [[ -z "${FIRST}" ]]; then
  read -r -p "First line (empty = whole file): " FIRST
  if [[ -n "${FIRST}" ]]; then
    read -r -p "Last line (empty = only line ${FIRST}): " LAST
  fi
fi

if [[ -n "${FIRST}" && -z "${LAST}" ]]; then
  LAST="${FIRST}"
fi

if [[ -n "${FIRST}" ]]; then
  if [[ ! "${FIRST}" =~ ^[0-9]+$ || ! "${LAST}" =~ ^[0-9]+$ ]]; then
    fail "lines have to be numbers FIRST=>${FIRST}< LAST=>${LAST}<"
  fi
  LOG_ARGS=(-L "${FIRST},${LAST}:${FILE}")
  TITLE="Commits which touched lines ${FIRST}-${LAST} of ${FILE}"
else
  LOG_ARGS=(--follow -- "${FILE}")
  TITLE="Commits which touched ${FILE}"
fi

# ---- step 2: list of commits

COMMIT_FORMAT='%h %ad %an | %s'

load_commits --date=short --no-patch "${LOG_ARGS[@]}"

if [[ "${#COMMIT_HASHES[@]}" == "0" ]]; then
  fail "no commits found for FILE=>${FILE}< (not tracked by git?)"
fi

# ---- step 3: show picked commit, back to the list (q in the list exits the script)

POSITION="0"
while true; do
  pick "${TITLE} - enter shows the diff" "${POSITION}"
  POSITION="${PICKED}"
  git log -1 -p "${COMMIT_HASHES[${PICKED}]}" "${LOG_ARGS[@]}"
done
