#
# Interactive change of the message of any commit of the current branch (not only the last one).
# Commits made after it are kept (replayed on top, so they get new hashes).
#
# WARNING: it rewrites history. If the commit was already pushed, force push will be needed.
#
# Steps:
#   1. which commit - hash given as argument, or asked interactively
#      (above the question the command to call this script directly with a hash is printed):
#        [p] paste commit hash
#        [l] select ONE commit from the numbered list of latest commits (lib/list_ui.sh),
#            after the question how many latest commits to show (default 50)
#   2. edit its message in default git editor (usually vi/vim)
#   3. plan: graph (red - old commit, green - new commit, gray - kept) + exact command, ask if proceed
#   4. execute
#
# How it is done (no interactive rebase, no conflicts possible - content of commits doesn't change):
#   - new commit is created with `git commit-tree`: the same tree, parents and author, new message.
#     It is created before confirmation - just a dangling object, it changes nothing until step 4.
#   - picked commit is HEAD     -> git reset --soft <new commit>
#   - picked commit is not HEAD -> git rebase --onto <new commit> <picked commit>
#
# Usage (run from inside of the git repository, on the branch to modify):
#
#   # commit asked interactively (paste hash / select from list)
#   /bin/bash pages/ai/xx/git/reword.sh
#   ai git reword
#
#   # commit given: straight to the editor
#   /bin/bash pages/ai/xx/git/reword.sh a374d0e3
#   ai git reword a374d0e3
#
# Limitations:
#   - clean working tree (checked at the very beginning by lib/require_clean.sh)
#   - no merge commits after picked commit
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

# as early as possible: before asking for anything
if ! /bin/bash "${_DIR}/lib/require_clean.sh"; then
  exit 1
fi

# ---- step 1: which commit

# function list_ui
source "${_DIR}/lib/list_ui.sh"

if [[ "${#}" -gt 1 ]]; then
  fail "expected at most one argument (commit hash), given >${#}<"
fi

HEAD_HASH="$(git rev-parse HEAD)"

# the command to call this script directly, without the questions below
SELF_COMMAND="/bin/bash $(printf '%q' "${_DIR}/${_0}")"

TARGET=""
if [[ -n "${1}" ]]; then
  TARGET="$(git rev-parse --verify --quiet "${1}^{commit}")"
  if [[ -z "${TARGET}" ]]; then
    fail "argument is not a commit >${1}<"
  fi
else
  # questions need the terminal, also when stdin is something else
  if [[ ! -t 0 ]]; then
    if ! (: </dev/tty) 2>/dev/null; then
      fail "no terminal available for interactive questions - provide commit hash as an argument"
    fi
    exec </dev/tty
  fi

  cat <<EEE

${BOLD}To skip the questions below pass the commit hash as an argument:${RESET}

  ${SELF_COMMAND} <commit hash>
  ai git reword <commit hash>

${BOLD}Which commit to reword?${RESET}

  [p] paste commit hash
  [l] select from the list of latest commits
  [q] quit

EEE

  while [[ -z "${TARGET}" ]]; do
    read -r -p "[p/l/q]: " ANSWER
    case "${ANSWER}" in
      p|P)
        # asked until existing commit is given
        while [[ -z "${TARGET}" ]]; do
          read -r -p "Paste commit hash: " INPUT
          INPUT="${INPUT//[[:space:]]/}"
          if [[ -n "${INPUT}" ]]; then
            TARGET="$(git rev-parse --verify --quiet "${INPUT}^{commit}")"
          fi
          if [[ -z "${TARGET}" ]]; then
            echo "${RED}>${INPUT}< is not a commit, try again${RESET}"
          fi
        done
        ;;
      l|L)
        LIMIT=""
        while [[ -z "${LIMIT}" ]]; do
          read -r -p "How many latest commits to show [50]: " LIMIT
          LIMIT="${LIMIT//[[:space:]]/}"
          if [[ -z "${LIMIT}" ]]; then
            LIMIT="50"
          elif [[ ! "${LIMIT}" =~ ^[0-9]+$ || "${LIMIT}" == "0" ]]; then
            echo "${RED}>${LIMIT}< is not a number bigger than 0, try again${RESET}"
            LIMIT=""
          fi
        done

        # latest commits of the current branch, newest first: full hash + row of the list
        LIST_HASHES=()
        UI_LABELS=()
        while IFS= read -r LINE; do
          if [[ -n "${LINE}" ]]; then
            LIST_HASHES+=("${LINE%% *}")
            UI_LABELS+=("${LINE#* }")
          fi
        done <<< "$(git log --format='%H %h %ad %s' --date=short -n "${LIMIT}" HEAD)"

        UI_TITLE="Pick ONE commit to reword (${#LIST_HASHES[@]} latest commits)"
        UI_MODE="single"
        UI_CURSOR="0"
        UI_ANCHOR=""
        if list_ui; then
          TARGET="${LIST_HASHES[${UI_CURSOR}]}"
        else
          echo "${GRAY}list aborted, nothing picked${RESET}"
        fi
        ;;
      q|Q)
        echo "stopped, nothing changed"
        exit 0
        ;;
      *)
        echo "unknown answer >${ANSWER}<"
        ;;
    esac
  done
fi

if ! git merge-base --is-ancestor "${TARGET}" "${HEAD_HASH}"; then
  fail "commit >${TARGET}< is not in the history of the current branch"
fi

cat <<EEE

${BOLD}Commit to reword:${RESET} $(git log -1 --format='%h %ad %s' --date=short "${TARGET}")

${GRAY}the same directly:${RESET}

  ${SELF_COMMAND} ${TARGET}

EEE

if [[ "${TARGET}" != "${HEAD_HASH}" ]]; then
  no_merges "${TARGET}"
fi

# ---- step 2: edit message

MSG_FILE="$(mktemp)"
trap 'rm -f "${MSG_FILE}"' EXIT

git log -1 --format=%B "${TARGET}" >"${MSG_FILE}"
OLD_MSG="$(git stripspace <"${MSG_FILE}")"

edit_message "${MSG_FILE}"

if [[ "${MSG}" == "${OLD_MSG}" ]]; then
  echo "message not changed, nothing to do"
  exit 0
fi

# ---- new commit (dangling object, changes nothing yet)

read -r -a PARENTS <<<"$(git log -1 --format=%P "${TARGET}")"

NEW="$(recommit "${TARGET}" "${TARGET}^{tree}" "${MSG_FILE}" "${PARENTS[@]}")"

if [[ -z "${NEW}" ]]; then
  fail "git commit-tree failed, TARGET=>${TARGET}<"
fi

if [[ "${TARGET}" == "${HEAD_HASH}" ]]; then
  CMD=(git reset --soft "${NEW}")
else
  CMD=(git rebase --onto "${NEW}" "${TARGET}")
fi

# ---- step 3: plan + confirmation

cat <<EEE

${BOLD}Plan:${RESET}  ${GREEN}+ new commit${RESET}   ${RED}- will be removed${RESET}   ${GRAY}kept (new hash) / untouched${RESET}

EEE

print_commits "${GRAY}" "  " "${TARGET}..HEAD"
print_commits "${RED}" "- " -1 "${TARGET}"
print_commits "${GREEN}" "+ " -1 "${NEW}"
if [[ "${#PARENTS[@]}" != "0" ]]; then
  print_commits "${GRAY}" "  " -1 "${PARENTS[0]}"
fi

cat <<EEE

${BOLD}Full new message:${RESET}
${GREEN}
${MSG}
${RESET}
EEE

confirm "${CMD[*]}"

# ---- step 4: execute

if ! "${CMD[@]}"; then
  fail "command failed >${CMD[*]}<, to restore: git reset --hard ${HEAD_HASH}"
fi

cat <<EEE
${GREEN}
done
${RESET}
to undo:

  git reset --soft ${HEAD_HASH}

EEE
