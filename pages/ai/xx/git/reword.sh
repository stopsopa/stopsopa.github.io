#
# Interactive change of the message of any commit of the current branch (not only the last one).
# Commits made after it are kept (replayed on top, so they get new hashes).
#
# WARNING: it rewrites history. If the commit was already pushed, force push will be needed.
#
# Steps:
#   1. pick the commit with up/down arrows from the last 50 commits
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
# Usage (no arguments, run from inside of the git repository, on the branch to modify):
#
#   /bin/bash pages/ai/xx/git/reword.sh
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

# ---- step 1: pick the commit

load_commits -n 50
pick "Pick the commit to reword"
TARGET="${COMMIT_HASHES[${PICKED}]}"

HEAD_HASH="$(git rev-parse HEAD)"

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
