#
# Adds a message given on stdin to notes of the current branch: .git/__commits/<branch>
#
# Notes are the message of the next commit: add_q.sh (cmd+s, cmd+e in Sublime Merge) commits with them and deletes the file.
# Created to let scripts and AI agents add to them without knowing where the file is, and without duplicates when
# the same thing is reported many times. Whole flow: ADD_Q.md
#
# Steps:
#   1. read the message from stdin, empty lines at its beginning and end are removed
#   2. find the file: .git/__commits/[current branch], "feat/x" = file "x" in directory "feat"
#   3. message is there already -> nothing is changed
#   4. otherwise append it at the end, file and directories are created when missing
#
# - "already there" = the whole message, as complete lines one after another, exact match. So "- fix" is added next to
#   "- fix tooltip", and a message with more lines is added when only some of them are there
# - the first line of the file is the subject of the commit, so the first message should be like "feat: add popover".
#   Not validated here
# - when there is only the subject in the file, an empty line is added after it: git expects it before the body
# - works on the repository of current directory, also from its subdirectory. In a linked worktree the file is in .git
#   of the main one, the same as in add_q.sh
#
# Usage:
#   cd /any/git/repository
#
#   echo "feat: add popover" | /bin/bash /path/to/append_commit.sh
#       # added to .git/__commits/master
#
#   echo "- fix color of tooltip" | /bin/bash /path/to/append_commit.sh
#       # added to .git/__commits/master
#
#   echo "- fix color of tooltip" | /bin/bash /path/to/append_commit.sh
#       # already in .git/__commits/master
#
#   /bin/bash /path/to/append_commit.sh <<'EEE'
#   - change one
#   - change two
#   EEE
#       # more lines at once, 'EEE' in quotes: $ and ` in the message are left alone
#
#   The file after all of that:
#
#       feat: add popover
#
#       - fix color of tooltip
#       - change one
#       - change two
#
# Exit code:
#   0 - added, or it was there already. One line on stdout says which one
#   1 - error (stderr): nothing on stdin, not a git repository, no branch (detached HEAD), file can't be written
#

if [[ "${#}" != "0" ]]; then

  echo "${0} error: unexpected arguments >${*}<, message has to be given on stdin" >&2

  exit 1
fi

# otherwise "cat" would wait for typing
if [[ -t 0 ]]; then

  echo "${0} error: no message on stdin, usage: echo \"- my change\" | /bin/bash ${0}" >&2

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

if ! GIT_COMMON_DIR_PATH="$(git rev-parse --git-common-dir 2> /dev/null)"; then

  echo "${0} error: not a git repository, pwd=>$(pwd)<" >&2

  exit 1
fi

BRANCH="$(git branch --show-current)"

if [[ -z "${BRANCH}" ]]; then

  echo "${0} error: no branch is checked out (detached HEAD), pwd=>$(pwd)<" >&2

  exit 1
fi

FILE="${GIT_COMMON_DIR_PATH}/__commits/${BRANCH}"

NOTES=""

if [[ -f "${FILE}" ]]; then

  if ! NOTES="$(cat "${FILE}")"; then

    echo "${0} error: can't read FILE=>${FILE}<" >&2

    exit 1
  fi
fi

# new lines around both: only complete lines match
if [[ $'\n'"${NOTES}"$'\n' = *$'\n'"${MESSAGE}"$'\n'* ]]; then

  echo "already in ${FILE}"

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

if ! mkdir -p "$(dirname "${FILE}")" || ! printf '%s\n' "${NOTES}" > "${FILE}"; then

  echo "${0} error: can't write FILE=>${FILE}<" >&2

  exit 1
fi

echo "added to ${FILE}"
