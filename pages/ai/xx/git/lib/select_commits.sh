
#
# Selection of commits of the current branch (repository in $(pwd)) in every available way - one question
# "which commits?" for scripts of this directory working on a set of commits (e.g. gpgsign_commits.sh).
# It only selects, it changes nothing.
#
# Ways of selecting:
#   two hashes as arguments (any order) -> range, no question asked
#   otherwise menu:
#     [h] paste two hashes (any order, both included)
#     [l] select both ends of the range from the list of commits (select_commits_from_list.sh)
#     [c] check individual commits on the list of commits (select_commits_checkboxes.sh)
#     [a] all commits of the branch
#     [q] quit
#
# Result on stdout (the whole interface goes to stderr and /dev/tty):
#   first line:  mode - "all", "range" or "picked"
#   next lines:  all:    nothing
#                range:  <older full hash>, then <newer full hash> (validated: older is an ancestor of newer,
#                        newer is in the history of HEAD)
#                picked: full hashes of checked commits, one per line, newest first
#
# Questions are read from stdin - the caller has to make sure stdin is the terminal (exec </dev/tty).
#
# Usage:
#
#   SELECTION="$(/bin/bash "${_DIR}/lib/select_commits.sh" "${HASHES[@]}")"
#   CODE="${?}"
#   if [[ "${CODE}" == "2" ]]; then
#     echo "stopped, nothing changed"
#     exit 0
#   fi
#   if [[ "${CODE}" != "0" ]]; then
#     exit 1
#   fi
#   MODE=""
#   SELECTED=()
#   while IFS= read -r LINE; do
#     if [[ -z "${MODE}" ]]; then
#       MODE="${LINE}"
#     elif [[ -n "${LINE}" ]]; then
#       SELECTED+=("${LINE}")
#     fi
#   done <<< "${SELECTION}"
#
# Exit codes:
#   0 - selection printed
#   1 - error (message on stderr)
#   2 - user quit / aborted a list / checked nothing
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

RED=$'\033[31m'
BOLD=$'\033[1m'
RESET=$'\033[0m'

# prints error in the standard format (to stderr - stdout is reserved for the result) and stops the script
function fail {
  echo "${0} error: ${1} (called in _PWD=>${_PWD}<)" >&2
  exit 1
}

# asks for a hash until user provides existing commit, prints full hash to stdout
function ask_hash {
  local INPUT=""
  local FULL=""
  while true; do
    read -r -p "${1}" INPUT
    INPUT="${INPUT//[[:space:]]/}"
    if [[ -n "${INPUT}" ]]; then
      FULL="$(git rev-parse --verify --quiet "${INPUT}^{commit}")"
      if [[ -n "${FULL}" ]]; then
        echo "${FULL}"
        return 0
      fi
    fi
    echo "${RED}>${INPUT}< is not a commit, try again${RESET}" >&2
  done
}

if [[ "${#}" != "0" && "${#}" != "2" ]]; then
  fail "expected 0 or 2 commit hashes, given >${#}<"
fi

if ! git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  fail "not inside git repository"
fi

HEAD_HASH="$(git rev-parse --verify --quiet "HEAD^{commit}")"
if [[ -z "${HEAD_HASH}" ]]; then
  fail "repository has no commits yet"
fi

BRANCH="$(git symbolic-ref --quiet --short HEAD)"

HASH_A=""
HASH_B=""
MODE="range"
if [[ "${#}" == "2" ]]; then
  HASH_A="$(git rev-parse --verify --quiet "${1}^{commit}")"
  HASH_B="$(git rev-parse --verify --quiet "${2}^{commit}")"
  if [[ -z "${HASH_A}" || -z "${HASH_B}" ]]; then
    fail "argument is not a commit, first >${1}< second >${2}<"
  fi
else
  cat >&2 <<EEE

${BOLD}Which commits?${RESET}

  [h] paste two hashes (any order, both included)
  [l] select both ends of the range from the list of commits
  [c] check individual commits on the list of commits
  [a] all commits of branch >${BRANCH}<
  [q] quit

EEE
  while true; do
    read -r -p "[h/l/c/a/q]: " ANSWER
    case "${ANSWER}" in
      h|H)
        HASH_A="$(ask_hash "Paste first hash: ")"
        HASH_B="$(ask_hash "Paste second hash: ")"
        break
        ;;
      l|L)
        SELECTED="$(/bin/bash "${_DIR}/select_commits_from_list.sh")"
        if [[ -z "${SELECTED}" ]]; then
          exit 2
        fi
        read -r HASH_A HASH_B <<< "${SELECTED}"
        break
        ;;
      c|C)
        SELECTED="$(/bin/bash "${_DIR}/select_commits_checkboxes.sh")"
        if [[ -z "${SELECTED}" ]]; then
          exit 2
        fi
        cat <<EEE
picked
${SELECTED}
EEE
        exit 0
        ;;
      a|A)
        echo "all"
        exit 0
        ;;
      q|Q)
        exit 2
        ;;
      *)
        echo "unknown answer >${ANSWER}<" >&2
        ;;
    esac
  done
fi

# figure out which is which: older one is an ancestor of the newer one
if git merge-base --is-ancestor "${HASH_A}" "${HASH_B}"; then
  OLDER="${HASH_A}"
  NEWER="${HASH_B}"
elif git merge-base --is-ancestor "${HASH_B}" "${HASH_A}"; then
  OLDER="${HASH_B}"
  NEWER="${HASH_A}"
else
  fail "commits are not on the same line of history >${HASH_A}< >${HASH_B}<"
fi

if ! git merge-base --is-ancestor "${NEWER}" "${HEAD_HASH}"; then
  fail "commit >${NEWER}< is not in the history of current branch >${BRANCH}<"
fi

cat <<EEE
${MODE}
${OLDER}
${NEWER}
EEE
