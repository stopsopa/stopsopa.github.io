#
# Interactive squash of a range of commits of the current branch into one commit.
#
# User pastes two commit hashes (in any order). Script figures out which one is older and which newer
# and squashes everything from older to newer (both included) into single commit.
# Commits made after the newer one are kept (they are replayed on top, so they get new hashes).
#
# WARNING: it rewrites history. If squashed commits were already pushed, force push will be needed.
#
# Steps:
#   1. help page, wait for key
#   2. ask for first hash, then for second hash
#   3. list of commits from the range: pick with up/down arrows (or k/j) + enter the commit which message
#      will be used as a template (preselected: the newer commit)
#   4. open default git editor (git var GIT_EDITOR, usually vi/vim) with the message of the picked commit
#   5. confirmation page: graph (green - commit which will remain, red - commits which will be removed)
#      and the exact command which will be executed
#   6. execute
#
# How squashing is done (no interactive rebase, no conflicts possible):
#   - new commit is created with `git commit-tree`: tree of the newer commit, parent of the older commit,
#     edited message, author + author date of the newer commit.
#     It is created before confirmation - it is just a dangling object, it changes nothing until step 6.
#   - newer commit is HEAD     -> git reset --soft <new commit>
#   - newer commit is not HEAD -> git rebase --onto <new commit> <newer commit>
#
# Usage (no arguments, run from inside of the git repository you want to modify, on the branch to modify):
#
#   /bin/bash pages/ai/xx/git/squash.sh
#
# Each input can be also given directly, what is not given is asked interactively:
#
#   two hashes as arguments (any order) -> steps 1 and 2 (help, asking for hashes) are skipped
#   commit message on stdin (not empty) -> steps 3 and 4 (picking template, editor) are skipped
#   --force                             -> no confirmation (step 5 only prints the plan)
#
#   # hashes given: pick template + editor + confirmation
#   /bin/bash pages/ai/xx/git/squash.sh fcb6a4ae 40922f34
#
#   # message given: help + asking for hashes + confirmation
#   echo "new commit" | /bin/bash pages/ai/xx/git/squash.sh
#
#   # both given: only confirmation
#   cat <<EEE | /bin/bash pages/ai/xx/git/squash.sh fcb6a4ae 40922f34
#   new commit
#   EEE
#
#   # fully automatic, no questions
#   echo "new commit" | /bin/bash pages/ai/xx/git/squash.sh --force fcb6a4ae 40922f34
#
# When the message comes from stdin, interactive questions are read from /dev/tty.
# --force without message on stdin still opens the picker and the editor.
#
# Requirements / limitations:
#   - clean working tree (no staged or unstaged changes)
#   - both commits have to be in the history of HEAD
#   - no merge commits from the older commit up to HEAD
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

GRAY=$'\033[38;5;244m'
RED=$'\033[31m'
GREEN=$'\033[32m'
YELLOW=$'\033[33m'
BOLD=$'\033[1m'
RESET=$'\033[0m'

# prints error in the standard format and stops the script
function fail {
  echo "${0} error: ${1}"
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

if ! git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  fail "not inside git repository, pwd >$(pwd)<"
fi

# as early as possible: before asking for anything
if ! /bin/bash "${_DIR}/lib/require_clean.sh"; then
  exit 1
fi

# arguments: --force (anywhere) and optional two commit hashes
FORCE="0"
HASHES=()
for ARG in "${@}"; do
  if [[ "${ARG}" == "--force" ]]; then
    FORCE="1"
  else
    HASHES+=("${ARG}")
  fi
done

if [[ "${#HASHES[@]}" != "0" && "${#HASHES[@]}" != "2" ]]; then
  fail "expected 0 or 2 commit hashes, given >${#HASHES[@]}<"
fi

# stdin is not a terminal and it is not empty -> it is the commit message.
# After reading it stdin is switched to the terminal, so interactive questions still work.
STDIN_MSG="0"
PIPED_MSG=""
if [[ ! -t 0 ]]; then
  PIPED_MSG="$(cat)"
  if [[ -n "${PIPED_MSG//[[:space:]]/}" ]]; then
    STDIN_MSG="1"
  fi
  if [[ "${STDIN_MSG}" == "0" || "${FORCE}" == "0" || "${#HASHES[@]}" == "0" ]]; then
    if ! (: </dev/tty) 2>/dev/null; then
      fail "no terminal available for interactive questions - provide two hashes, message on stdin and --force"
    fi
    exec </dev/tty
  fi
fi

# ---- step 1: help page

if [[ "${#HASHES[@]}" == "0" ]]; then
  cat <<EEE
${BOLD}
squash.sh - squash range of commits into one
${RESET}
  1. paste two commit hashes (order doesn't matter)
  2. pick with arrows the commit which message will be the template
  3. edit the commit message
  4. review the graph + exact command, confirm
  5. everything from older to newer commit (both included) becomes one commit,
     commits after the newer one are kept (with new hashes)
${YELLOW}
  This modifies history. Already pushed commits will require force push.
${RESET}
EEE

  read -n 1 -s -r -p "Press any key to continue (ctrl+c to abort) ..."
  echo ""
  echo ""
fi

# ---- step 2: hashes

if [[ "${#HASHES[@]}" == "2" ]]; then
  HASH_A="$(git rev-parse --verify --quiet "${HASHES[0]}^{commit}")"
  HASH_B="$(git rev-parse --verify --quiet "${HASHES[1]}^{commit}")"
  if [[ -z "${HASH_A}" || -z "${HASH_B}" ]]; then
    fail "argument is not a commit, first >${HASHES[0]}< second >${HASHES[1]}<"
  fi
else
  HASH_A="$(ask_hash "Paste first hash: ")"
  HASH_B="$(ask_hash "Paste second hash: ")"
fi

if [[ "${HASH_A}" == "${HASH_B}" ]]; then
  fail "both hashes point to the same commit >${HASH_A}<"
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

HEAD_HASH="$(git rev-parse HEAD)"

if ! git merge-base --is-ancestor "${NEWER}" "${HEAD_HASH}"; then
  fail "commit >${NEWER}< is not in the history of HEAD >${HEAD_HASH}<"
fi

# empty when older commit is the root commit
PARENT="$(git rev-parse --verify --quiet "${OLDER}^")"

OLDER_PARENTS="$(git rev-list --parents -n 1 "${OLDER}" | wc -w | tr -d ' ')"
MERGES="$(git rev-list --min-parents=2 --count "${OLDER}..HEAD")"

if [[ "${OLDER_PARENTS}" -gt 2 || "${MERGES}" != "0" ]]; then
  fail "merge commits found between >${OLDER}< and HEAD - not supported"
fi

# ---- step 3: pick the commit which message will be used as a template

if [[ -n "${PARENT}" ]]; then
  PICK_RANGE="${PARENT}..${NEWER}"
else
  PICK_RANGE="${NEWER}"
fi

# commits of the squashed range, newest first (index 0 is the newer commit)
RANGE_HASHES=()
RANGE_LABELS=()
while read -r H SHORT SUBJECT; do
  RANGE_HASHES+=("${H}")
  RANGE_LABELS+=("${SHORT} ${SUBJECT}")
done <<<"$(git log --format='%H %h %s' "${PICK_RANGE}")"

COUNT="${#RANGE_HASHES[@]}"
SELECTED="0"

# labels are cut to the terminal width, wrapped line would break redrawing of the list
COLS="$(tput cols 2>/dev/null)"
if [[ -z "${COLS}" ]]; then
  COLS="80"
fi

# prints the list of commits with the selected one highlighted
function draw_list {
  local I
  local LABEL
  for I in "${!RANGE_HASHES[@]}"; do
    LABEL="${RANGE_LABELS[${I}]}"
    LABEL="${LABEL:0:$((COLS - 5))}"
    if [[ "${I}" == "${SELECTED}" ]]; then
      printf '\033[K%s\n' "${GREEN}${BOLD}> * ${LABEL}${RESET}"
    else
      printf '\033[K%s\n' "${GRAY}  * ${LABEL}${RESET}"
    fi
  done
}

MSG_FILE="$(mktemp)"
trap 'rm -f "${MSG_FILE}"' EXIT

if [[ "${STDIN_MSG}" == "0" ]]; then
  cat <<EEE

${BOLD}Pick the commit which message will be used as a template${RESET} (up/down or k/j, enter to confirm):

EEE

  draw_list

  while true; do
    IFS= read -rsn1 KEY
    # arrows come as escape sequence: ESC [ A (up), ESC [ B (down)
    if [[ "${KEY}" == $'\033' ]]; then
      IFS= read -rsn2 KEY
    fi
    case "${KEY}" in
      "[A" | k)
        if [[ "${SELECTED}" -gt 0 ]]; then
          SELECTED="$((SELECTED - 1))"
        fi
        ;;
      "[B" | j)
        if [[ "${SELECTED}" -lt "$((COUNT - 1))" ]]; then
          SELECTED="$((SELECTED + 1))"
        fi
        ;;
      "")
        break
        ;;
    esac
    # move cursor back to the first line of the list and redraw
    printf '\033[%sA' "${COUNT}"
    draw_list
  done

  TEMPLATE="${RANGE_HASHES[${SELECTED}]}"

  # ---- step 4: edit message

  git log -1 --format=%B "${TEMPLATE}" >"${MSG_FILE}"

  EDITOR_CMD="$(git var GIT_EDITOR)"

  # the same way git itself launches the editor (editor command might contain arguments)
  if ! /bin/sh -c "${EDITOR_CMD} \"\$@\"" "${EDITOR_CMD}" "${MSG_FILE}"; then
    fail "editor >${EDITOR_CMD}< exited with error"
  fi
else
  # commit message was given on stdin: no picking, no editor
  echo "${PIPED_MSG}" >"${MSG_FILE}"
fi

MSG="$(git stripspace <"${MSG_FILE}")"

if [[ -z "${MSG}" ]]; then
  fail "empty commit message - aborting"
fi

echo "${MSG}" >"${MSG_FILE}"

# ---- new commit (dangling object, changes nothing yet)

TREE_ARGS=("${NEWER}^{tree}")
if [[ -n "${PARENT}" ]]; then
  TREE_ARGS+=(-p "${PARENT}")
fi

NEW="$(
  GIT_AUTHOR_NAME="$(git log -1 --format=%an "${NEWER}")" \
    GIT_AUTHOR_EMAIL="$(git log -1 --format=%ae "${NEWER}")" \
    GIT_AUTHOR_DATE="$(git log -1 --format=%aD "${NEWER}")" \
    git commit-tree "${TREE_ARGS[@]}" -F "${MSG_FILE}"
)"

if [[ -z "${NEW}" ]]; then
  fail "git commit-tree failed, NEWER=>${NEWER}< PARENT=>${PARENT}<"
fi

if [[ "${NEWER}" == "${HEAD_HASH}" ]]; then
  CMD=(git reset --soft "${NEW}")
else
  CMD=(git rebase --onto "${NEW}" "${NEWER}")
fi

# ---- step 5: confirmation page

if [[ -n "${PARENT}" ]]; then
  LOG_RANGE="${PARENT}..HEAD"
else
  LOG_RANGE="HEAD"
fi

NEW_SHORT="$(git rev-parse --short "${NEW}")"
NEW_SUBJECT="$(git log -1 --format=%s "${NEW}")"

cat <<EEE

${BOLD}Plan:${RESET}  ${GREEN}+ will remain (new commit)${RESET}   ${RED}- will be removed${RESET}   ${GRAY}kept (new hash) / untouched${RESET}

EEE

IN_RANGE="0"
while read -r H SHORT SUBJECT; do
  if [[ "${H}" == "${NEWER}" ]]; then
    IN_RANGE="1"
  fi
  if [[ "${IN_RANGE}" == "1" ]]; then
    echo "${RED}- * ${SHORT} ${SUBJECT}${RESET}"
  else
    echo "${GRAY}  * ${SHORT} ${SUBJECT}${RESET}"
  fi
  if [[ "${H}" == "${OLDER}" ]]; then
    IN_RANGE="0"
    echo "${GREEN}+ * ${NEW_SHORT} ${NEW_SUBJECT}${RESET}"
  fi
done <<<"$(git log --format='%H %h %s' "${LOG_RANGE}")"

if [[ -n "${PARENT}" ]]; then
  echo "${GRAY}  * $(git log -1 --format='%h %s' "${PARENT}")${RESET}"
fi

cat <<EEE

${BOLD}Full new message:${RESET}
${GREEN}
${MSG}
${RESET}
${BOLD}Command to execute:${RESET}

  ${YELLOW}${CMD[*]}${RESET}

EEE

# --force skips the confirmation
if [[ "${FORCE}" == "0" ]]; then
  read -r -p "Continue? [y/N]: " ANSWER

  if [[ "${ANSWER}" != "y" && "${ANSWER}" != "Y" ]]; then
    echo "aborted, nothing changed"
    exit 0
  fi
fi

# ---- step 6: execute

if ! "${CMD[@]}"; then
  fail "command failed >${CMD[*]}<, to restore: git reset --hard ${HEAD_HASH}"
fi

cat <<EEE
${GREEN}
done
${RESET}
to undo:

  git reset --hard ${HEAD_HASH}

EEE
