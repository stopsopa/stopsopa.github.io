#
# FIFO queue of commit messages of the current branch, stored in .git/__commits/<branch>
#
# The only way to touch that file: scripts, hooks, add_q.sh and AI agents go through this script, nobody writes
# the file by hand. Created to let work on a few commits go on while messages of the earlier ones wait for their turn.
# Whole flow: ADD_Q.md
#
# Format of the file: messages one after another, separated by a line "-- >8 --" (written like that, read more
# loosely: "-" one or more, spaces or tabs one or more, ">8", spaces or tabs one or more, "-" one or more).
# The first message is the next commit (head), the last one is still being built (tail).
# The file exists only as long as there is at least one message: pulling the last one deletes it.
#
#   feat: add popover
#
#   - fix color of tooltip
#   -- >8 --
#   fix: wrong path in installer
#
# Option, always before the command:
#   --branch <name>   work on .git/__commits/<name>, not on the file of the branch which is checked out
#                     (also the way to point it to any other file in .git/__commits)
#
# Commands (message always on stdin):
#   add   [--if-changed <path>...]  adds lines to the tail message (the one being built), skipping what is there already.
#                                   Queue empty = it becomes the first message. This is what scripts report with
#   push  [--if-changed <path>...]  puts the message at the end as a new one = a separate future commit. Exact copy of
#                                   a message from the queue is not added again
#   pull                            prints the head message to stdout and removes it. Exit code 1 when the queue is empty
#   peek                            prints the head message to stdout and leaves it. Exit code 1 when the queue is empty.
#                                   For prepare-commit-msg: message is pulled (by post-commit) only when the commit happened
#   count                           prints the number of messages
#   view                            the screen of tui without its keys: the list of messages and the prompt for
#                                   an AI agent (also with one message), only to look at and to copy. esc (or
#                                   ctrl+c) leaves, up / down scroll a long list. Always exit code 2, nothing on stdout.
#                                   add_q.sh opens it for cmd+s when nothing is staged
#   drop <number>                   removes the message at that position of the file (from 1, 1 = head) without
#                                   a commit, and prints it to stdout (so it is not lost without a trace).
#                                   For a message which is not needed anymore: a duplicate, or its changes are
#                                   committed already / gitignored. Created for AI agents, which can't use "tui"
#   compose <number>...             prints one commit message built from given messages (numbers of their positions in
#                                   the file, from 1), in given order. The file is not changed. The non interactive
#                                   piece of "tui": how the message is built is described below
#   tui                             interactive manager of the file, needs a terminal: pick messages in any order ->
#                                   one commit message on stdout, picked messages are removed from the file.
#                                   Also deletes messages. Design and reasons: COMMITS_MANAGER_TUI.md
#
# Every command except peek, count and compose also says on stderr (pull, drop, tui) or stdout (add, push) how many messages
# remain in the queue after it: "remaining in queue: N".
#
# tui:
#   - with 2+ messages a prompt for an AI agent is printed right under the list (AI_PROMPT): select the list and
#     the prompt in the terminal with one selection, paste to the agent, it commits the messages one by one,
#     each with its changes. Skipped when the terminal is too low to show all messages above it.
#     Together with the prompt a line "/btw" (AI_PREFIX) is printed right above the list, from the first column:
#     the selection starts with it, so the agent takes the pasted text as a side question (slash command /btw)
#   - at the very bottom, when nothing is picked and the terminal is high enough: a ready to copy example how to
#     add messages to the queue with this script (3 x push, with the real path of this script). Printed from the
#     first column: indented lines would break the heredocs after copying. Lowest priority - it never takes
#     room from the list, from the prompt or from the preview
#   - right under the line of keys (tui and view): how to call commits_manager_interactive.sh, the interactive
#     front of this script for humans (menus for all commands). Path relative to current directory when possible,
#     otherwise with "~/" in place of the home directory
#   - the list is drawn on /dev/tty, stdout is only the final message, so it can be captured: MSG="$(... tui)"
#   - keys: up / down - move the cursor, tab / space - pick the row (it gets the next number),
#     enter - build the message from picked rows, remove them from the file, exit 0,
#     del / backspace - remove the message under the cursor from the file immediately (no confirmation),
#     esc - something is picked: clear all numbers, nothing is picked: exit 2. ctrl+c: exit 2
#   - steps: 1. load the file once  2. raw mode of the terminal + alternate screen (restored in a trap)
#     3. loop: draw, read a key  4. del and enter: lock, load the file again, remove messages matched by content
#     (so a message added by an agent in the meantime is not lost), save
#   - keys are read with dd (one byte, as hex through od), not with "read -n1": bash 3.2 of macOS sets own
#     terminal modes for it and has no timeout below 1 s, needed to tell lone esc from arrows (esc [ A)
#
# How compose / tui build the message (one message picked: it is taken as it is, nothing below applies):
#   - number 1: its subject is the subject of the commit, lines of its body are indented by 2 spaces
#   - number 2 and next: an empty line, the subject (whole, with its "type(scope): ") indented by 2 spaces, lines of
#     the body indented by 4 spaces, so every next message is a block nested under the first one:
#
#       perf(x): keep memo
#
#         - line of number 1
#
#         docs(x): document it
#           - line of number 2
#
#   - tools of Conventional Commits read only the first line and footers, indented subjects are plain text for them.
#     That is why "BREAKING CHANGE:" lines are never indented, wherever they are
#   - own indentation of lines is kept (added to), empty lines of bodies are dropped
#
# Steps of add and push:
#   1. read the message from stdin, empty lines at its beginning and end are removed
#   2. only with --if-changed: git doesn't see any change in given paths -> nothing is added, nothing is printed
#   3. load the queue, change it, save it (temporary file + mv, the whole thing under a lock)
#
# - "already there" (add) = the whole message, as complete lines one after another, exact match in the tail message.
#   So "- fix" is added next to "- fix tooltip", and a message with more lines is added when only some of them are there
# - the first line of a message is the subject of the commit, so the first message should be like "feat: add popover".
#   Not validated here
# - when a message has only the subject, an empty line is added after it: git expects it before the body
# - add: a message of one line which looks like a subject ("chore(skills): update") added to a not empty tail becomes
#   a line of the body: "- chore(skills): update", because one commit has one subject. Also in that form it is not added twice.
#   The existing subject is never changed here
# - a message can't contain the separator line
# - works on the repository of current directory, also from its subdirectory. In a linked worktree the file is in .git
#   of the main one, the same as in add_q.sh
#
# Usage:
#   cd /any/git/repository
#
#   echo "feat: add popover" | /bin/bash /path/to/commits_manager.sh add
#       # added to .git/__commits/master, remaining in queue: 1
#
#   echo "- fix color of tooltip" | /bin/bash /path/to/commits_manager.sh add
#       # added to the tail message, remaining in queue: 1
#
#   echo "- fix color of tooltip" | /bin/bash /path/to/commits_manager.sh add
#       # already in .git/__commits/master, remaining in queue: 1
#
#   echo "fix: wrong path in installer" | /bin/bash /path/to/commits_manager.sh push
#       # second message, remaining in queue: 2
#
#   /bin/bash /path/to/commits_manager.sh add <<'EEE'
#   - change one
#   - change two
#   EEE
#       # more lines at once, 'EEE' in quotes: $ and ` in the message are left alone
#
#   echo "chore(skills): update local skills" | /bin/bash /path/to/commits_manager.sh add --if-changed .agents skills-lock.json
#       # for scripts which changed something in the project and don't know if it is worth a commit (pages/ai/PROMPT.md).
#       # Added only when at least one of the paths (relative to current directory or absolute) has not committed changes:
#       # ignored files and commands which changed nothing leave no note. Existing only before and removed now = changed.
#       # Nothing to add, not a git repository, no branch: exit code 0 and no output, such script works anywhere
#
#   /bin/bash /path/to/commits_manager.sh peek      # message of the next commit, queue unchanged
#   /bin/bash /path/to/commits_manager.sh pull      # the same, and it is gone from the queue (stderr: remaining in queue: 1)
#   /bin/bash /path/to/commits_manager.sh count     # 1
#   /bin/bash /path/to/commits_manager.sh --branch feat/x count     # the same for .git/__commits/feat/x
#
#   /bin/bash /path/to/commits_manager.sh drop 1
#       # the head message is gone without a commit, printed to stdout (stderr: remaining in queue: 1)
#
#   /bin/bash /path/to/commits_manager.sh compose 2 1
#       # message number 2 on top, number 1 as an indented block below it. Nothing is removed
#
#   MSG="$(/bin/bash /path/to/commits_manager.sh --branch xxx tui)"; echo "code: ${?}"; echo "${MSG}"
#       # the list of .git/__commits/xxx in the terminal. enter: code 0 + the message, esc: code 2 + nothing
#
# Exit code:
#   0 - done (also: it was there already, or --if-changed found nothing to add). tui: enter with something picked
#   1 - error (stderr): nothing on stdin, not a git repository, no branch (detached HEAD), file can't be written,
#       queue is empty (pull, peek, drop, compose, tui), wrong number (drop, compose), no terminal (tui)
#   2 - only tui: left without picking (esc, ctrl+c, or the last message was deleted), nothing on stdout
#

SEPARATOR="-- >8 --"

# "-" one or more, spaces / tabs one or more, ">8", spaces / tabs one or more, "-" one or more
SEPARATOR_RE=$'^-+[ \t]+>8[ \t]+-+$'

SUBJECT_RE='^[a-z]+(\([^)]*\))?!?: '

# compose / tui with more than one message: indentation of the body of the first message and of subjects of
# next ones, bodies of next ones get it twice
COMPOSE_INDENT="  "

GRAY=$'\033[38;5;244m'
GREEN=$'\033[32m'
BOLD=$'\033[1m'
RESET=$'\033[0m'

# location of this script: printed in the example of tui / view how to add messages (PUSH_HELP)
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

BRANCH_OVERRIDE=""

if [[ "${1}" = "--branch" ]]; then

  if [[ -z "${2}" ]]; then

    echo "${0} error: --branch needs a name" >&2

    exit 1
  fi

  BRANCH_OVERRIDE="${2}"

  shift 2
fi

COMMAND="${1}"

if [[ "${#}" -gt 0 ]]; then

  shift
fi

IF_CHANGED=""

case "${COMMAND}" in
  add | push)

    if [[ "${1}" = "--if-changed" ]]; then

      IF_CHANGED="1"

      shift

      if [[ "${#}" = "0" ]]; then

        echo "${0} error: --if-changed needs at least one path" >&2

        exit 1
      fi
    elif [[ "${#}" != "0" ]]; then

      echo "${0} error: unexpected arguments >${*}<, expected none or --if-changed [paths], message has to be given on stdin" >&2

      exit 1
    fi
    ;;
  pull | peek | count)

    if [[ "${#}" != "0" ]]; then

      echo "${0} error: ${COMMAND} takes no arguments, got >${*}<" >&2

      exit 1
    fi
    ;;
  tui | view)

    if [[ "${#}" != "0" ]]; then

      echo "${0} error: ${COMMAND} takes no arguments, got >${*}<" >&2

      exit 1
    fi
    ;;
  drop)

    if [[ "${#}" != "1" || ! "${1}" =~ ^[1-9][0-9]*$ ]]; then

      echo "${0} error: drop takes one number of a message (from 1), e.g. drop 1, got >${*}<" >&2

      exit 1
    fi
    ;;
  compose)

    if [[ "${#}" = "0" ]]; then

      echo "${0} error: compose needs at least one number of a message, e.g. compose 2 1" >&2

      exit 1
    fi

    for NUMBER in "${@}"; do

      if [[ ! "${NUMBER}" =~ ^[1-9][0-9]*$ ]]; then

        echo "${0} error: compose takes numbers of messages (from 1), got >${NUMBER}<" >&2

        exit 1
      fi
    done
    ;;
  *)

    echo "${0} error: unknown command >${COMMAND}<, expected add, push, pull, peek, count, view, drop, compose or tui" >&2

    exit 1
    ;;
esac

MESSAGE=""

if [[ "${COMMAND}" = "add" || "${COMMAND}" = "push" ]]; then

  # otherwise "sed" would wait for typing
  if [[ -t 0 ]]; then

    echo "${0} error: no message on stdin, usage: echo \"- my change\" | /bin/bash ${0} ${COMMAND}" >&2

    exit 1
  fi

  # $() removes new lines from the end
  MESSAGE="$(sed $'s/\r$//; s/[ \t]*$//')"

  while [[ "${MESSAGE}" = $'\n'* ]]; do

    MESSAGE="${MESSAGE#$'\n'}"
  done

  if [[ -z "${MESSAGE}" ]]; then

    echo "${0} error: message on stdin is empty" >&2

    exit 1
  fi

  while IFS= read -r LINE; do

    if [[ "${LINE}" =~ ${SEPARATOR_RE} ]]; then

      echo "${0} error: message can't contain the separator line >${LINE}<" >&2

      exit 1
    fi
  done <<< "${MESSAGE}"

  if [[ -n "${IF_CHANGED}" ]]; then

    # empty also outside of a repository and for a path outside of it
    if [[ -z "$(git status --porcelain -- "${@}" 2> /dev/null)" || -z "${BRANCH_OVERRIDE}$(git branch --show-current)" ]]; then

      exit 0
    fi
  fi
fi

if ! GIT_COMMON_DIR_PATH="$(git rev-parse --git-common-dir 2> /dev/null)"; then

  echo "${0} error: not a git repository, pwd=>$(pwd)<" >&2

  exit 1
fi

BRANCH="${BRANCH_OVERRIDE}"

if [[ -z "${BRANCH}" ]]; then

  BRANCH="$(git branch --show-current)"
fi

if [[ -z "${BRANCH}" ]]; then

  echo "${0} error: no branch is checked out (detached HEAD), pwd=>$(pwd)<" >&2

  exit 1
fi

FILE="${GIT_COMMON_DIR_PATH}/__commits/${BRANCH}"

QUEUE=()

# messages of the file to QUEUE, without empty ones. Single message without any separator (the old format) works too
function load_queue {

  local LINE
  local CURRENT=""

  QUEUE=()

  if [[ ! -f "${FILE}" ]]; then

    return 0
  fi

  while IFS= read -r LINE || [[ -n "${LINE}" ]]; do

    LINE="${LINE%$'\r'}"

    if [[ "${LINE}" =~ ${SEPARATOR_RE} ]]; then

      push_current "${CURRENT}"

      CURRENT=""
    else

      CURRENT="${CURRENT}${LINE}"$'\n'
    fi
  done < "${FILE}"

  push_current "${CURRENT}"
}

# $1 - text, new lines at both ends are removed, empty one is dropped
function push_current {

  local TEXT="${1}"

  while [[ "${TEXT}" = $'\n'* ]]; do

    TEXT="${TEXT#$'\n'}"
  done

  while [[ "${TEXT}" = *$'\n' ]]; do

    TEXT="${TEXT%$'\n'}"
  done

  if [[ -n "${TEXT}" ]]; then

    QUEUE[${#QUEUE[@]}]="${TEXT}"
  fi
}

# QUEUE to file, empty queue = no file
function save_queue {

  local TEMP="${FILE}.tmp.$$"
  local INDEX

  if [[ "${#QUEUE[@]}" = "0" ]]; then

    rm -f "${FILE}" || return 1

    return 0
  fi

  mkdir -p "$(dirname "${FILE}")" || return 1

  : > "${TEMP}" || return 1

  for ((INDEX = 0; INDEX < ${#QUEUE[@]}; INDEX++)); do

    if [[ "${INDEX}" -gt 0 ]]; then

      printf '%s\n' "${SEPARATOR}" >> "${TEMP}" || return 1
    fi

    printf '%s\n' "${QUEUE[${INDEX}]}" >> "${TEMP}" || return 1
  done

  mv -f "${TEMP}" "${FILE}"
}

LOCK="${FILE}.lock"
LOCKED=""

function lock {

  local TRY

  mkdir -p "$(dirname "${FILE}")" || return 1

  for ((TRY = 0; TRY < 100; TRY++)); do

    if mkdir "${LOCK}" 2> /dev/null; then

      LOCKED="1"

      return 0
    fi

    sleep 0.05
  done

  echo "${0} error: can't get the lock, LOCK=>${LOCK}< (remove it when no other process works on the queue)" >&2

  return 1
}

function unlock {

  if [[ -n "${LOCKED}" ]]; then

    rmdir "${LOCK}" 2> /dev/null

    # tui unlocks more than once: the second call must not remove a lock of another process
    LOCKED=""
  fi

  rm -f "${FILE}.tmp.$$"
}

function fail_write {

  echo "${0} error: can't write FILE=>${FILE}<" >&2

  exit 1
}

# the first line is the one which tells how many are left, so it can't be mistaken for a count before the change
function remaining {

  echo "remaining in queue: ${#QUEUE[@]}"
}

# messages picked for the commit, in the order of picking (compose, tui). Texts, not indexes: the file can change
PICKED=()

COMPOSED=""

# PICKED to COMPOSED, see "How compose / tui build the message" at the top
function compose_picked {

  local INDEX
  local LINE
  local FIRST
  local INDENT

  COMPOSED=""

  if [[ "${#PICKED[@]}" = "1" ]]; then

    COMPOSED="${PICKED[0]}"

    return 0
  fi

  for ((INDEX = 0; INDEX < ${#PICKED[@]}; INDEX++)); do

    FIRST="1"

    while IFS= read -r LINE; do

      if [[ -n "${FIRST}" ]]; then

        FIRST=""

        if [[ "${INDEX}" = "0" ]]; then

          # subject of the commit, an empty line after it
          COMPOSED="${LINE}"$'\n'

          INDENT="${COMPOSE_INDENT}"
        else

          COMPOSED+=$'\n\n'"${COMPOSE_INDENT}${LINE}"

          INDENT="${COMPOSE_INDENT}${COMPOSE_INDENT}"
        fi
      elif [[ "${LINE}" = "BREAKING CHANGE:"* || "${LINE}" = "BREAKING-CHANGE:"* ]]; then

        # footer: found by tools only at the beginning of a line
        COMPOSED+=$'\n'"${LINE}"
      elif [[ -n "${LINE//[[:space:]]/}" ]]; then

        COMPOSED+=$'\n'"${INDENT}${LINE}"
      fi
    done <<< "${PICKED[${INDEX}]}"
  done
}

# $1 - text of a message: its first occurrence is removed from QUEUE
function remove_from_queue {

  local INDEX
  local DONE=""
  local REST=()

  for ((INDEX = 0; INDEX < ${#QUEUE[@]}; INDEX++)); do

    if [[ -z "${DONE}" && "${QUEUE[${INDEX}]}" = "${1}" ]]; then

      DONE="1"
    else

      REST[${#REST[@]}]="${QUEUE[${INDEX}]}"
    fi
  done

  QUEUE=("${REST[@]}")
}

# ---- tui ----

TUI_ON=""
STTY_SAVED=""

# index of the row under the cursor and of the first visible row
CURSOR="0"
TOP="0"

# per message of QUEUE: its first line, and how many not empty lines it has below it
SUBJECTS=()
EXTRAS=()

function tui_index {

  local INDEX
  local LINE
  local FIRST
  local EXTRA

  SUBJECTS=()
  EXTRAS=()

  for ((INDEX = 0; INDEX < ${#QUEUE[@]}; INDEX++)); do

    FIRST="1"
    EXTRA="0"

    while IFS= read -r LINE; do

      if [[ -n "${FIRST}" ]]; then

        FIRST=""

        SUBJECTS[${INDEX}]="${LINE}"
      elif [[ -n "${LINE//[[:space:]]/}" ]]; then

        EXTRA="$((EXTRA + 1))"
      fi
    done <<< "${QUEUE[${INDEX}]}"

    EXTRAS[${INDEX}]="${EXTRA}"
  done
}

# terminal back to what it was, safe to call many times
function tui_restore {

  if [[ -n "${TUI_ON}" ]]; then

    TUI_ON=""

    # cursor visible, leave the alternate screen
    printf '\033[?25h\033[?1049l' >&3

    stty "${STTY_SAVED}" <&3
  fi
}

# $1 - message. The terminal is restored first: an error printed on the alternate screen would disappear with it
function tui_die {

  tui_restore

  echo "${0} error: ${1}" >&2

  exit 1
}

# sets NUMBER: in which order the message of the row ${1} was picked, empty when it was not
function tui_number {

  local INDEX

  NUMBER=""

  for ((INDEX = 0; INDEX < ${#PICKED[@]}; INDEX++)); do

    if [[ "${PICKED[${INDEX}]}" = "${QUEUE[${1}]}" ]]; then

      NUMBER="$((INDEX + 1))"

      return 0
    fi
  done
}

# sets BYTE: one byte from the terminal as two hex digits, empty: nothing came (timeout / terminal is gone)
function tui_byte {

  BYTE="$(dd bs=1 count=1 <&3 2> /dev/null | od -An -tx1)"

  BYTE="${BYTE//[[:space:]]/}"
}

# sets KEY: up, down, pick, enter, del, esc, other, or eof (nothing to read: the terminal is gone)
function tui_key {

  KEY="other"

  tui_byte

  case "${BYTE}" in
    "") KEY="eof" ;;
    09 | 20) KEY="pick" ;;
    0d | 0a) KEY="enter" ;;
    7f | 08) KEY="del" ;;
    1b)

      # lone esc or the beginning of a sequence (arrows: esc [ A)? Bytes of a sequence come at once:
      # read without blocking, give up after 0.1 s
      stty min 0 time 1 <&3

      tui_byte

      case "${BYTE}" in
        "") KEY="esc" ;;
        # esc pressed twice faster than 0.1 s: counted as one
        1b) KEY="esc" ;;
        5b | 4f)

          tui_byte

          case "${BYTE}" in
            41) KEY="up" ;;
            42) KEY="down" ;;
            33) KEY="del" ;;
          esac

          # the rest of the sequence ("~" of del, longer ones of keys not used here)
          if [[ "${BYTE}" != "41" && "${BYTE}" != "42" ]]; then

            while [[ -n "${BYTE}" ]]; do

              tui_byte
            done
          fi
          ;;
      esac

      stty min 1 time 0 <&3
      ;;
  esac
}

# prompt for an AI agent shown under the list (2+ messages): the list and the prompt are selected in the terminal
# with one selection and pasted to the agent, which then commits waiting messages one by one, each with its changes.
# One line, wrapped to the width of the terminal by tui_wrap
# AI_PROMPT='Above are subjects of commit messages waiting in the queue of this git repository, the first one is the head of the queue. Commit the not committed changes one by one, in this order, each message with the changes which belong to it. For every message: 1. print the whole message with: /bin/bash "${REPO_DIR}/pages/ai/xx/status/scripts/git_auto_commit/commits_manager.sh" peek 2. stage only the files (or hunks) which belong to it 3. commit with exactly that message, not changed: save it to a temporary file and run git commit -F with it 4. only after a successful commit remove it from the queue: the same script with "pull" in place of "peek". Rules: here you are allowed to run git commit, never edit files in .git/__commits by hand, do not push. A change which fits no message: leave it not committed and list such changes at the end. A message with no changes left for it: stop and ask me.'
AI_PROMPT='commithelp'

# line printed right above the list, only together with AI_PROMPT. No indentation: a slash command has to be
# the first thing of the pasted text
# AI_PREFIX='/btw'
AI_PREFIX=''

# example shown at the bottom of tui / view: how to add messages to the queue, each push = separate future commit.
# Lines start in the first column on purpose: it is to be selected in the terminal and pasted to a shell,
# and an indented "EEE" doesn't end a heredoc
PUSH_HELP="$(cat <<EOF
CM="${_DIR}/${_0}"
/bin/bash "\${CM}" push <<'EEE'
feat(scope): first message

- change one
- change two
EEE
/bin/bash "\${CM}" push <<'EEE'
fix(scope): second message

- what was fixed
EEE
/bin/bash "\${CM}" push <<'EEE'
docs(scope): third message
EEE
EOF
)"

# line shown right under the line of keys of tui / view: how to call the interactive front of this script
# (commits_manager_interactive.sh: the whole api as menus). Path relative to current directory when the script
# is inside of it (shorter, usual case: called from the root of this project), otherwise starting with "~/"
# when it is in the home directory, otherwise absolute
INTERACTIVE_HELP="${_DIR}/commits_manager_interactive.sh"

_PWD="$(pwd -P)"

if [[ "${INTERACTIVE_HELP}" = "${_PWD}/"* ]]; then

  INTERACTIVE_HELP="${INTERACTIVE_HELP#"${_PWD}/"}"
elif [[ -n "${HOME}" && "${INTERACTIVE_HELP}" = "${HOME}/"* ]]; then

  # "~" is expanded by the shell after pasting, because the path is printed without quotes
  INTERACTIVE_HELP="~/${INTERACTIVE_HELP#"${HOME}/"}"
fi

INTERACTIVE_HELP="/bin/bash ${INTERACTIVE_HELP}"

# number of lines of PUSH_HELP
PUSH_HELP_LINES="0"

while IFS= read -r LINE; do

  PUSH_HELP_LINES="$((PUSH_HELP_LINES + 1))"
done <<< "${PUSH_HELP}"

WRAPPED=()

# $1 - text of one line, $2 - width. Lines of words not longer than the width to WRAPPED
function tui_wrap {

  local WORD
  local CURRENT=""

  WRAPPED=()

  for WORD in ${1}; do

    if [[ -z "${CURRENT}" ]]; then

      CURRENT="${WORD}"
    elif [[ "$((${#CURRENT} + 1 + ${#WORD}))" -le "${2}" ]]; then

      CURRENT+=" ${WORD}"
    else

      WRAPPED[${#WRAPPED[@]}]="${CURRENT}"

      CURRENT="${WORD}"
    fi
  done

  if [[ -n "${CURRENT}" ]]; then

    WRAPPED[${#WRAPPED[@]}]="${CURRENT}"
  fi
}

function tui_draw {

  local SIZE
  local ROWS
  local COLS
  local LIST
  local RESERVED
  local PREVIEW="0"
  local INDEX
  local LINE
  local MARK
  local EXTRA
  local ROOM
  local SHOWN
  local OUT
  local PROMPT="0"
  local USED

  SIZE="$(stty size <&3 2> /dev/null)"

  ROWS="${SIZE% *}"
  COLS="${SIZE#* }"

  if [[ ! "${ROWS}" =~ ^[0-9]+$ || "${ROWS}" -lt 8 ]]; then

    ROWS="24"
  fi

  if [[ ! "${COLS}" =~ ^[0-9]+$ || "${COLS}" -lt 20 ]]; then

    COLS="80"
  fi

  compose_picked

  if [[ -n "${COMPOSED}" ]]; then

    while IFS= read -r LINE; do

      PREVIEW="$((PREVIEW + 1))"
    done <<< "${COMPOSED}"
  fi

  # 7 lines are taken by: header, empty, empty, keys, empty, call of the interactive script, and one spare at the bottom.
  # The preview (+ empty line and its title) gets at most half of the rest, the list what is left
  RESERVED="0"

  if [[ "${PREVIEW}" -gt 0 ]]; then

    RESERVED="$((PREVIEW + 2))"

    if [[ "${RESERVED}" -gt "$(((ROWS - 7) / 2))" ]]; then

      RESERVED="$(((ROWS - 7) / 2))"
    fi
  fi

  # prompt for AI (+ empty line above it + line of AI_PREFIX above the list): only with 2+ messages (view: always) and when all of them still fit above it
  if [[ "${#QUEUE[@]}" -gt 1 || "${COMMAND}" = "view" ]]; then

    set -f

    tui_wrap "${AI_PROMPT}" "$((COLS - 2))"

    set +f

    PROMPT="$((${#WRAPPED[@]} + 2))"

    if [[ "$((ROWS - 7 - RESERVED - PROMPT))" -lt "${#QUEUE[@]}" ]]; then

      PROMPT="0"
    fi
  fi

  LIST="$((ROWS - 7 - RESERVED - PROMPT))"

  if [[ "${LIST}" -gt "${#QUEUE[@]}" ]]; then

    LIST="${#QUEUE[@]}"
  fi

  if [[ "${LIST}" -lt 1 ]]; then

    LIST="1"
  fi

  # the cursor always among visible rows
  if [[ "${CURSOR}" -lt "${TOP}" ]]; then

    TOP="${CURSOR}"
  fi

  if [[ "${CURSOR}" -ge "$((TOP + LIST))" ]]; then

    TOP="$((CURSOR - LIST + 1))"
  fi

  if [[ "${TOP}" -gt "$((${#QUEUE[@]} - LIST))" ]]; then

    TOP="$((${#QUEUE[@]} - LIST))"
  fi

  # cursor to the left top corner, clear the screen
  OUT=$'\033[H\033[2J'

  LINE=" commits of ${FILE}    ${#QUEUE[@]} messages"

  OUT+="${GRAY}${LINE:0:$((COLS - 1))}${RESET}"$'\n\n'

  if [[ "${PROMPT}" -gt 0 ]]; then

    OUT+="${AI_PREFIX}"$'\n'
  fi

  for ((INDEX = TOP; INDEX < TOP + LIST; INDEX++)); do

    tui_number "${INDEX}"

    MARK="  "

    if [[ "${INDEX}" = "${CURSOR}" ]]; then

      MARK=" >"
    fi

    EXTRA=""

    if [[ "${EXTRAS[${INDEX}]}" -gt 0 ]]; then

      EXTRA="   +${EXTRAS[${INDEX}]} lines"
    fi

    # 8 = cursor (2) + space + number (3) + 2 spaces
    ROOM="$((COLS - 1 - 8 - ${#EXTRA}))"

    if [[ "${ROOM}" -lt 5 ]]; then

      ROOM="5"
    fi

    LINE="${SUBJECTS[${INDEX}]:0:${ROOM}}"

    if [[ "${INDEX}" = "${CURSOR}" ]]; then

      LINE="${BOLD}${LINE}${RESET}"
    fi

    OUT+="${MARK} ${GREEN}$(printf '%-3s' "${NUMBER}")${RESET}  ${LINE}${GRAY}${EXTRA}${RESET}"$'\n'
  done

  if [[ "${PROMPT}" -gt 0 ]]; then

    OUT+=$'\n'

    for LINE in "${WRAPPED[@]}"; do

      OUT+=" ${LINE}"$'\n'
    done
  fi

  LINE=" tab / space pick   enter commit with picked   del remove   esc clear / exit"

  if [[ "${COMMAND}" = "view" ]]; then

    LINE=" nothing is staged: only the list, to copy it   esc exit"
  fi

  OUT+=$'\n'"${GRAY}${LINE:0:$((COLS - 1))}${RESET}"$'\n'

  LINE=" ${INTERACTIVE_HELP}"

  OUT+=$'\n'"${GRAY}${LINE:0:$((COLS - 1))}${RESET}"$'\n'

  if [[ "${RESERVED}" -gt 0 ]]; then

    LINE=" message of the commit:"

    OUT+=$'\n'"${GRAY}${LINE:0:$((COLS - 1))}${RESET}"

    SHOWN="0"

    while IFS= read -r LINE; do

      SHOWN="$((SHOWN + 1))"

      # the last line which fits, and there is more: say so
      if [[ "${SHOWN}" = "$((RESERVED - 2))" && "${PREVIEW}" -gt "${SHOWN}" ]]; then

        OUT+=$'\n'"${GRAY}   ... $((PREVIEW - SHOWN + 1)) more lines${RESET}"

        break
      fi

      LINE="   ${LINE}"

      OUT+=$'\n'"${LINE:0:$((COLS - 1))}"
    done <<< "${COMPOSED}"
  fi

  # how to add messages: only when nothing is picked (the preview is not shown) and all of it fits below.
  # 3 more lines: empty, title, empty
  USED="$((7 + PROMPT + LIST))"

  if [[ "${RESERVED}" = "0" && "$((ROWS - USED))" -ge "$((PUSH_HELP_LINES + 3))" ]]; then

    LINE=" how to add messages to this queue, each push = separate future commit (cd to the repository first):"

    OUT+=$'\n'"${GRAY}${LINE:0:$((COLS - 1))}${RESET}"$'\n'

    while IFS= read -r LINE; do

      OUT+=$'\n'"${LINE}"
    done <<< "${PUSH_HELP}"
  fi

  printf '%s' "${OUT}" >&3
}

# after QUEUE was loaded again: picked messages which are not in the file anymore lose their numbers
function tui_sync_picked {

  local INDEX
  local SEEK
  local REST=()

  for ((INDEX = 0; INDEX < ${#PICKED[@]}; INDEX++)); do

    for ((SEEK = 0; SEEK < ${#QUEUE[@]}; SEEK++)); do

      if [[ "${QUEUE[${SEEK}]}" = "${PICKED[${INDEX}]}" ]]; then

        REST[${#REST[@]}]="${PICKED[${INDEX}]}"

        break
      fi
    done
  done

  PICKED=("${REST[@]}")
}

trap unlock EXIT

case "${COMMAND}" in
  drop)

    lock || exit 1

    load_queue

    if [[ "${#QUEUE[@]}" = "0" ]]; then

      echo "${0} error: queue is empty, FILE=>${FILE}<" >&2

      exit 1
    fi

    if [[ "${1}" -gt "${#QUEUE[@]}" ]]; then

      echo "${0} error: there is no message number >${1}<, messages in the queue: ${#QUEUE[@]}, FILE=>${FILE}<" >&2

      exit 1
    fi

    DROPPED="${QUEUE[$((${1} - 1))]}"

    QUEUE=("${QUEUE[@]:0:$((${1} - 1))}" "${QUEUE[@]:${1}}")

    save_queue || fail_write

    printf '%s\n' "${DROPPED}"

    remaining >&2
    ;;
  compose)

    load_queue

    if [[ "${#QUEUE[@]}" = "0" ]]; then

      echo "${0} error: queue is empty, FILE=>${FILE}<" >&2

      exit 1
    fi

    for NUMBER in "${@}"; do

      if [[ "${NUMBER}" -gt "${#QUEUE[@]}" ]]; then

        echo "${0} error: there is no message number >${NUMBER}<, messages in the queue: ${#QUEUE[@]}, FILE=>${FILE}<" >&2

        exit 1
      fi

      PICKED[${#PICKED[@]}]="${QUEUE[$((NUMBER - 1))]}"
    done

    compose_picked

    printf '%s\n' "${COMPOSED}"
    ;;
  tui | view)

    load_queue

    if [[ "${#QUEUE[@]}" = "0" ]]; then

      echo "${0} error: queue is empty, FILE=>${FILE}<" >&2

      exit 1
    fi

    if ! { : <> /dev/tty; } 2> /dev/null; then

      echo "${0} error: tui needs a terminal, /dev/tty can't be opened" >&2

      exit 1
    fi

    # keys in, screen out. stdout stays free for the final message
    exec 3<> /dev/tty

    STTY_SAVED="$(stty -g <&3)"

    trap 'tui_restore; unlock' EXIT

    # ctrl+c = leaving without picking
    trap 'exit 2' INT TERM

    trap 'exit 1' HUP

    TUI_ON="1"

    # keys come at once (no waiting for enter) and are not printed. min 1: reading waits for a key
    stty -icanon -echo min 1 time 0 <&3

    # alternate screen, cursor hidden
    printf '\033[?1049h\033[?25l' >&3

    tui_index

    EOFS="0"

    while true; do

      tui_draw

      tui_key

      # view: the list can only be looked at (and scrolled), nothing is picked or removed
      if [[ "${COMMAND}" = "view" && "${KEY}" != "eof" && "${KEY}" != "up" && "${KEY}" != "down" && "${KEY}" != "esc" ]]; then

        continue
      fi

      case "${KEY}" in
        eof)

          EOFS="$((EOFS + 1))"

          if [[ "${EOFS}" -ge 3 ]]; then

            tui_die "nothing can be read from the terminal anymore"
          fi

          continue
          ;;
        up)

          if [[ "${CURSOR}" -gt 0 ]]; then

            CURSOR="$((CURSOR - 1))"
          fi
          ;;
        down)

          if [[ "${CURSOR}" -lt "$((${#QUEUE[@]} - 1))" ]]; then

            CURSOR="$((CURSOR + 1))"
          fi
          ;;
        pick)

          tui_number "${CURSOR}"

          if [[ -z "${NUMBER}" ]]; then

            PICKED[${#PICKED[@]}]="${QUEUE[${CURSOR}]}"
          fi
          ;;
        esc)

          if [[ "${#PICKED[@]}" = "0" ]]; then

            exit 2
          fi

          PICKED=()
          ;;
        del)

          TARGET="${QUEUE[${CURSOR}]}"

          if ! lock 2> /dev/null; then

            tui_die "can't get the lock, LOCK=>${LOCK}< (remove it when no other process works on the queue)"
          fi

          # the file as it is now: messages added in the meantime stay (and show up in the list)
          load_queue

          remove_from_queue "${TARGET}"

          if ! save_queue; then

            tui_die "can't write FILE=>${FILE}<"
          fi

          unlock

          if [[ "${#QUEUE[@]}" = "0" ]]; then

            tui_restore

            remaining >&2

            exit 2
          fi

          tui_sync_picked

          tui_index

          if [[ "${CURSOR}" -gt "$((${#QUEUE[@]} - 1))" ]]; then

            CURSOR="$((${#QUEUE[@]} - 1))"
          fi
          ;;
        enter)

          if [[ "${#PICKED[@]}" -gt 0 ]]; then

            compose_picked

            if ! lock 2> /dev/null; then

              tui_die "can't get the lock, LOCK=>${LOCK}< (remove it when no other process works on the queue)"
            fi

            load_queue

            for ((INDEX = 0; INDEX < ${#PICKED[@]}; INDEX++)); do

              remove_from_queue "${PICKED[${INDEX}]}"
            done

            if ! save_queue; then

              tui_die "can't write FILE=>${FILE}<"
            fi

            unlock

            tui_restore

            printf '%s\n' "${COMPOSED}"

            remaining >&2

            exit 0
          fi
          ;;
      esac

      EOFS="0"
    done
    ;;
  count)

    load_queue

    echo "${#QUEUE[@]}"
    ;;
  peek)

    load_queue

    if [[ "${#QUEUE[@]}" = "0" ]]; then

      echo "${0} error: queue is empty, FILE=>${FILE}<" >&2

      exit 1
    fi

    printf '%s\n' "${QUEUE[0]}"
    ;;
  pull)

    lock || exit 1

    load_queue

    if [[ "${#QUEUE[@]}" = "0" ]]; then

      echo "${0} error: queue is empty, FILE=>${FILE}<" >&2

      exit 1
    fi

    HEAD="${QUEUE[0]}"

    QUEUE=("${QUEUE[@]:1}")

    save_queue || fail_write

    printf '%s\n' "${HEAD}"

    remaining >&2
    ;;
  push)

    lock || exit 1

    load_queue

    for ((INDEX = 0; INDEX < ${#QUEUE[@]}; INDEX++)); do

      if [[ "${QUEUE[${INDEX}]}" = "${MESSAGE}" ]]; then

        echo "already in ${FILE}"

        remaining

        exit 0
      fi
    done

    QUEUE[${#QUEUE[@]}]="${MESSAGE}"

    save_queue || fail_write

    echo "added to ${FILE} as message number ${#QUEUE[@]}"

    remaining
    ;;
  add)

    lock || exit 1

    load_queue

    TAIL_INDEX="$((${#QUEUE[@]} - 1))"
    NOTES=""

    if [[ "${TAIL_INDEX}" -ge 0 ]]; then

      NOTES="${QUEUE[${TAIL_INDEX}]}"
    fi

    # new lines around both: only complete lines match
    if [[ $'\n'"${NOTES}"$'\n' = *$'\n'"${MESSAGE}"$'\n'* ]]; then

      echo "already in ${FILE}"

      remaining

      exit 0
    fi

    if [[ -n "${NOTES}" && "${MESSAGE}" != *$'\n'* && "${MESSAGE}" =~ ${SUBJECT_RE} ]]; then

      MESSAGE="- ${MESSAGE}"
    fi

    if [[ $'\n'"${NOTES}"$'\n' = *$'\n'"${MESSAGE}"$'\n'* ]]; then

      echo "already in ${FILE}"

      remaining

      exit 0
    fi

    if [[ -z "${NOTES}" ]]; then

      NOTES="${MESSAGE}"
    elif [[ "${NOTES}" = *$'\n'* ]]; then

      NOTES="${NOTES}"$'\n'"${MESSAGE}"
    else

      # only the subject so far
      NOTES="${NOTES}"$'\n\n'"${MESSAGE}"
    fi

    if [[ "${TAIL_INDEX}" -lt 0 ]]; then

      TAIL_INDEX="0"
    fi

    QUEUE[${TAIL_INDEX}]="${NOTES}"

    save_queue || fail_write

    echo "added to ${FILE}"

    remaining
    ;;
esac
