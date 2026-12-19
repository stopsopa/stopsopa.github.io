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
#
# Every command except peek and count also says on stderr (pull) or stdout (add, push) how many messages remain
# in the queue after it: "remaining in queue: N".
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
# Exit code:
#   0 - done (also: it was there already, or --if-changed found nothing to add)
#   1 - error (stderr): nothing on stdin, not a git repository, no branch (detached HEAD), file can't be written,
#       queue is empty (pull, peek)
#

SEPARATOR="-- >8 --"

# "-" one or more, spaces / tabs one or more, ">8", spaces / tabs one or more, "-" one or more
SEPARATOR_RE=$'^-+[ \t]+>8[ \t]+-+$'

SUBJECT_RE='^[a-z]+(\([^)]*\))?!?: '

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
  *)

    echo "${0} error: unknown command >${COMMAND}<, expected add, push, pull, peek or count" >&2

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

trap unlock EXIT

case "${COMMAND}" in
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
