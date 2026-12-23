#
# Interactive front of commits_manager.sh (the file next to this one): the whole api of that script as menus,
# for a human who doesn't remember its commands and arguments.
# Created because commits_manager.sh is designed for scripts, hooks and AI agents (message on stdin, numbers of
# positions as arguments), which is not handy to type by hand. Its "view" / "tui" screens print how to call this script.
#
# Nothing is reimplemented here and the file of the queue (.git/__commits/<branch>) is never touched directly:
# every action is a call of commits_manager.sh, also reading the list of messages ("count" + "compose <number>").
# Menus are made with bash/prompt/radio.sh.
#
# Runs in a loop:
#   1. header: the file of the queue commands work on (.git/__commits/<branch>) and number of its messages,
#      then menu of commands, each with a short description (the last used one is preselected)
#   2. arguments of the picked command, only when it needs them:
#        add / push  - type the message (many lines, ctrl+d in an empty line ends it, ctrl+c cancels),
#                      then optional paths for --if-changed
#        drop        - pick one message from the list: number + subject
#        compose     - pick messages one by one (the order of picking = the order in the built message), then "done"
#        branch      - pick the queue for --branch, used by all next commands: list of git branches (each marked: has
#                      a file in .git/__commits or not, number of messages, checked out), files of .git/__commits
#                      without a branch, and "[other]" to type a name which is not on the list
#   3. the command is executed, its output and exit code are printed
#   4. back to 1.
# Leaves on: "exit" in the menu, esc in the menu of commands, ctrl+c.
# esc in a menu of arguments only cancels that command and goes back to the menu of commands.
#
# - needs a terminal (exit code 1 without it): it is only for humans, scripts call commits_manager.sh directly
# - "view" and "tui" of commits_manager.sh are full screen and interactive themselves, they are just started from here.
#   "view" is the one to look at messages, "tui" removes what was picked in it (the message it built is printed here)
# - works on the repository of current directory, the same as commits_manager.sh
#
# Usage:
#   cd /any/git/repository
#
#   /bin/bash /path/to/commits_manager_interactive.sh
#       # menus for the queue of the branch which is checked out
#
#   /bin/bash /path/to/commits_manager_interactive.sh --branch feat/x
#       # the same for .git/__commits/feat/x
#
#   /bin/bash /path/to/commits_manager_interactive.sh --help
#       # prints this comment
#
# Exit code:
#   0 - left with "exit" or esc
#   1 - error: no terminal, missing scripts, --branch without a name, commits_manager.sh can't read the queue
#       (not a git repository, detached HEAD)
#

_SHELL="$(ps -p $$ -o comm=)"; # bash || sh || zsh
_SHELL="$(basename ${_SHELL//-/})"
case ${_SHELL} in
  zsh)
    _DIR="$( cd "$( dirname "${(%):-%x}" )" && pwd -P )"
    _0="$( basename "${(%):-%N}" )"
    ;;
  sh)
    # be carefull this will not work when sourcing this file in sh shell
    # will though work when called /bin/sh my_script.sh from any shell
    _DIR="$( cd "$( dirname "${0}" )" && pwd -P )"
    _0="$( basename "${0}" )"
    ;;
  *)
    _DIR="$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd -P )"
    _0="$( basename "${BASH_SOURCE[0]}" )"
    ;;
esac

_ROOT="$(cd "${_DIR}/../../../../../.." && pwd)"

GRAY=$'\033[38;5;244m'
RED=$'\033[31m'
GREEN=$'\033[32m'
BOLD=$'\033[1m'
RESET=$'\033[0m'

CM="${_DIR}/commits_manager.sh"
RADIO="${_ROOT}/bash/prompt/radio.sh"

if [[ "${1}" = "--help" || "${1}" = "-h" ]]; then

  while IFS= read -r LINE; do

    if [[ "${LINE}" != "#"* ]]; then

      break
    fi

    LINE="${LINE#\#}"

    echo "${LINE# }"
  done < "${_DIR}/${_0}"

  exit 0
fi

if [[ ! -f "${CM}" ]]; then

  echo "${0} error: file CM=>${CM}< doesn't exist" >&2

  exit 1
fi

if [[ ! -f "${RADIO}" ]]; then

  echo "${0} error: file RADIO=>${RADIO}< doesn't exist" >&2

  exit 1
fi

if [[ ! -t 0 || ! -t 1 ]]; then

  echo "${0} error: needs a terminal on stdin and stdout, in scripts call ${CM} directly" >&2

  exit 1
fi

# arguments passed to every call of commits_manager.sh: empty or (--branch <name>)
BRANCH_ARGS=()

if [[ "${1}" = "--branch" ]]; then

  if [[ -z "${2}" ]]; then

    echo "${0} error: --branch needs a name" >&2

    exit 1
  fi

  BRANCH_ARGS=(--branch "${2}")
fi

function cm {

  /bin/bash "${CM}" "${BRANCH_ARGS[@]}" "${@}"
}

# $1 - exit code of the command which just finished
function report {

  local COLOR="${GREEN}"

  if [[ "${1}" != "0" ]]; then

    COLOR="${RED}"
  fi

  echo "${GRAY}exit code: ${COLOR}${1}${RESET}"
}

# options for radio.sh, one per message of the queue: "<number>:<subject>   +<lines of the body> lines"
LIST=()

# fills LIST. Returns 1 (after saying it) when there is nothing to pick from
function load_list {

  local COUNT
  local INDEX
  local MESSAGE
  local SUBJECT
  local EXTRA
  local LINE

  LIST=()

  COUNT="$(cm count)"

  if [[ ! "${COUNT}" =~ ^[0-9]+$ || "${COUNT}" = "0" ]]; then

    echo "${GRAY}queue is empty, nothing to pick from${RESET}"

    return 1
  fi

  for ((INDEX = 1; INDEX <= COUNT; INDEX++)); do

    # one message composed alone is printed as it is
    MESSAGE="$(cm compose "${INDEX}" 2> /dev/null)"

    SUBJECT="${MESSAGE%%$'\n'*}"

    EXTRA="-1"

    while IFS= read -r LINE; do

      if [[ -n "${LINE}" ]]; then

        EXTRA="$((EXTRA + 1))"
      fi
    done <<< "${MESSAGE}"

    LINE="${INDEX}:${SUBJECT}"

    if [[ "${EXTRA}" -gt 0 ]]; then

      LINE+="   +${EXTRA} lines"
    fi

    LIST+=("${LINE}")
  done
}

MESSAGE=""

# $1 - name of the command. Typed message to MESSAGE, returns 1 when cancelled or empty
function read_message {

  local CODE

  cat <<EEE
${GRAY}
type the message for "${1}" (first line = subject of the commit, empty line, then the body)
ctrl+d in an empty line - done, ctrl+c - cancel
${RESET}
EEE

  # ctrl+c kills only "cat", not this script
  trap ':' INT

  MESSAGE="$(cat)"

  CODE="${?}"

  trap - INT

  if [[ "${CODE}" != "0" || -z "${MESSAGE//[[:space:]]/}" ]]; then

    echo ""
    echo "${GRAY}cancelled: no message${RESET}"

    return 1
  fi
}

# $1 - add | push
function run_add_push {

  local LINE
  local PATHS=()
  local EXTRA=()

  if ! read_message "${1}"; then

    return
  fi

  echo ""
  echo "${GRAY}--if-changed: paths separated with spaces, the message is added only when git sees changes in them${RESET}"

  read -r -e -p "paths (enter = add always): " LINE

  read -r -a PATHS <<< "${LINE}"

  if [[ "${#PATHS[@]}" -gt 0 ]]; then

    EXTRA=(--if-changed "${PATHS[@]}")
  fi

  echo ""

  printf '%s\n' "${MESSAGE}" | cm "${1}" "${EXTRA[@]}"

  report "${?}"
}

function run_drop {

  local NUMBER

  if ! load_list; then

    return
  fi

  echo "${GRAY}drop: pick the message to remove (esc cancels)${RESET}"

  if ! NUMBER="$(/bin/bash "${RADIO}" --list <(printf '%s\n' "${LIST[@]}"))"; then

    echo "${GRAY}cancelled${RESET}"

    return
  fi

  cm drop "${NUMBER}"

  report "${?}"
}

function run_compose {

  local PICKED=()
  local OPTIONS
  local OPTION
  local NUMBER
  local IS_PICKED
  local CHOICE

  if ! load_list; then

    return
  fi

  while true; do

    OPTIONS=()

    if [[ "${#PICKED[@]}" -gt 0 ]]; then

      OPTIONS+=("done:build the message from: ${PICKED[*]}")
    fi

    for OPTION in "${LIST[@]}"; do

      IS_PICKED="0"

      for NUMBER in "${PICKED[@]}"; do

        if [[ "${OPTION%%:*}" = "${NUMBER}" ]]; then

          IS_PICKED="1"
        fi
      done

      if [[ "${IS_PICKED}" = "0" ]]; then

        OPTIONS+=("${OPTION}")
      fi
    done

    # everything is picked: only "done" is left
    if [[ "${#OPTIONS[@]}" = "1" && "${#PICKED[@]}" -gt 0 ]]; then

      break
    fi

    echo "${GRAY}compose: pick message number $((${#PICKED[@]} + 1)), the order of picking is the order in the commit (esc cancels)${RESET}"

    if ! CHOICE="$(/bin/bash "${RADIO}" --list <(printf '%s\n' "${OPTIONS[@]}"))"; then

      echo "${GRAY}cancelled${RESET}"

      return
    fi

    if [[ "${CHOICE}" = "done" ]]; then

      break
    fi

    PICKED+=("${CHOICE}")
  done

  echo "${GRAY}compose ${PICKED[*]}:${RESET}"
  echo ""

  cm compose "${PICKED[@]}"

  report "${?}"
}

function run_tui {

  local BUILT
  local CODE

  # the screen is drawn on /dev/tty, stdout is only the built message
  BUILT="$(cm tui)"

  CODE="${?}"

  if [[ "${CODE}" = "0" ]]; then

    cat <<EEE
${GRAY}message built by tui (picked messages are removed from the queue):${RESET}

${BUILT}

EEE
  fi

  report "${CODE}"
}

# name of the queue commands work on: given with --branch, or the branch which is checked out
TARGET=""

function load_target {

  TARGET="${BRANCH_ARGS[1]}"

  if [[ -z "${TARGET}" ]]; then

    TARGET="$(git branch --show-current 2> /dev/null)"
  fi
}

# value of the option "type the name": "[" is not allowed in a name of a git branch, so it can't collide with one
OTHER="[other]"

# menu of: branches of the repository + files of .git/__commits which have no branch + "type the name"
function run_branch {

  local NAME
  local NAMES=()
  local OPTIONS=()
  local CHECKED_OUT
  local LINE
  local KNOWN
  local FOUND
  local COMMENT
  local COUNT
  local BEFORE=("${BRANCH_ARGS[@]}")

  CHECKED_OUT="$(git branch --show-current 2> /dev/null)"

  while IFS= read -r LINE; do

    # "(HEAD detached at ...)" is not a branch
    if [[ -n "${LINE}" && "${LINE}" != "("* ]]; then

      NAMES+=("${LINE}")
    fi
  done <<< "$(git branch --format='%(refname:short)' 2> /dev/null)"

  # queues without a git branch (branch deleted, or a name given by hand), temporary files of commits_manager.sh skipped
  if [[ -d "${QUEUE_DIR}" ]]; then

    while IFS= read -r LINE; do

      LINE="${LINE#"${QUEUE_DIR}/"}"

      if [[ -z "${LINE}" ]]; then

        continue
      fi

      FOUND="0"

      for KNOWN in "${NAMES[@]}"; do

        if [[ "${KNOWN}" = "${LINE}" ]]; then

          FOUND="1"
        fi
      done

      if [[ "${FOUND}" = "0" ]]; then

        NAMES+=("${LINE}")
      fi
    done <<< "$(find "${QUEUE_DIR}" -type f ! -name '*.lock' ! -name '*.tmp.*' 2> /dev/null | sort)"
  fi

  for NAME in "${NAMES[@]}"; do

    COMMENT="no file"

    if [[ -f "${QUEUE_DIR}/${NAME}" ]]; then

      COUNT="$(/bin/bash "${CM}" --branch "${NAME}" count 2> /dev/null)"

      COMMENT="file exists, messages: ${COUNT}"
    fi

    if [[ "${NAME}" = "${CHECKED_OUT}" ]]; then

      COMMENT+="   (checked out)"
    fi

    if ! git show-ref --verify --quiet "refs/heads/${NAME}"; then

      COMMENT+="   (no git branch of that name)"
    fi

    OPTIONS+=("${NAME}:${COMMENT}")
  done

  OPTIONS+=("${OTHER}:type a name which is not on the list")

  echo "${GRAY}branch: pick the queue (${QUEUE_DIR}/<name>) for all next commands (esc cancels)${RESET}"

  # the current one is preselected when it is on the list (a typed name without a file is not)
  KNOWN="${OTHER}"

  for NAME in "${NAMES[@]}"; do

    if [[ "${NAME}" = "${TARGET}" ]]; then

      KNOWN="${TARGET}"
    fi
  done

  if ! NAME="$(/bin/bash "${RADIO}" --list <(printf '%s\n' "${OPTIONS[@]}") --preselected <(printf '%s' "${KNOWN}"))"; then

    echo "${GRAY}cancelled${RESET}"

    return
  fi

  if [[ "${NAME}" = "${OTHER}" ]]; then

    read -r -e -p "name of the queue: " NAME

    if [[ -z "${NAME}" ]]; then

      echo "${GRAY}cancelled: no name${RESET}"

      return
    fi
  fi

  # the checked out one without --branch: this way it follows "git checkout" done in the meantime
  if [[ "${NAME}" = "${CHECKED_OUT}" ]]; then

    BRANCH_ARGS=()
  else

    BRANCH_ARGS=(--branch "${NAME}")
  fi

  if ! cm count > /dev/null; then

    BRANCH_ARGS=("${BEFORE[@]}")

    echo "${GRAY}not changed${RESET}"
  fi
}

MENU="$(cat <<EEE
view:full screen list of messages, read only, to look at and to copy (esc leaves)
add:add lines to the tail message (the one being built), queue empty = first message
push:put a new message at the end = a separate future commit
pull:print the head message and remove it
peek:print the head message and leave it
count:print the number of messages
drop:pick a message and remove it without a commit (it is printed)
compose:pick messages in any order and print one commit message built from them, queue not changed
tui:full screen manager: pick messages -> one commit message, picked are removed. Also deletes messages
branch:work on the queue of other branch (--branch <name>)
exit:leave (also esc)
EEE
)"

LAST="view"

# directory of the files of queues, only to show the path and to mark which branches have a file (never written here).
# --git-common-dir: in a linked worktree the files are in .git of the main one, the same as in commits_manager.sh
if ! QUEUE_DIR="$(git rev-parse --git-common-dir 2> /dev/null)"; then

  echo "${0} error: current directory is not in a git repository, PWD=>${PWD}<" >&2

  exit 1
fi

QUEUE_DIR="${QUEUE_DIR}/__commits"

while true; do

  if ! COUNT="$(cm count)"; then

    echo "${0} error: ${CM} count failed, BRANCH_ARGS=>${BRANCH_ARGS[*]}<" >&2

    exit 1
  fi

  load_target

  NOTE="checked out branch"

  if [[ "${#BRANCH_ARGS[@]}" -gt 0 ]]; then

    NOTE="--branch ${TARGET}"
  fi

  if [[ ! -f "${QUEUE_DIR}/${TARGET}" ]]; then

    NOTE+=", no file yet"
  fi

  echo ""
  echo "${BOLD}commits_manager.sh${RESET}   queue: ${BOLD}${QUEUE_DIR}/${TARGET}${RESET}${GRAY}   (${NOTE})   messages: ${COUNT}${RESET}"

  if ! COMMAND="$(/bin/bash "${RADIO}" --list <(printf '%s\n' "${MENU}") --preselected <(printf '%s' "${LAST}"))"; then

    exit 0
  fi

  LAST="${COMMAND}"

  echo "${GRAY}> ${COMMAND}${RESET}"

  case "${COMMAND}" in
    add | push)
      run_add_push "${COMMAND}"
      ;;
    pull | peek | count | view)
      cm "${COMMAND}"

      report "${?}"
      ;;
    drop)
      run_drop
      ;;
    compose)
      run_compose
      ;;
    tui)
      run_tui
      ;;
    branch)
      run_branch
      ;;
    *)
      exit 0
      ;;
  esac
done
