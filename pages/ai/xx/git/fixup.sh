#
# Interactive "add what I have staged to an older commit".
# Typical case: small fix which belongs to a commit made few commits ago, not to a new commit.
#
# WARNING: it rewrites history. If the commit was already pushed, force push will be needed.
#
# Steps:
#   1. check that something is staged (git add ...) - only staged changes are moved
#   2. pick the receiving commit with up/down arrows from the last 50 commits
#   3. plan: staged changes (stat) + graph (red - old commit, green - commit with staged changes added,
#      gray - kept) + exact commands, ask if proceed
#   4. execute
#
# Commands:
#   - picked commit is HEAD     -> git commit --amend --no-edit
#   - picked commit is not HEAD -> git commit --fixup=<picked commit>
#                                  git -c sequence.editor=true rebase -i --autosquash --autostash <parent of picked>
#     (sequence.editor=true accepts the todo list as is, so the rebase is not really interactive.
#      --autostash takes care of not staged changes, they are back after the rebase)
#
# Usage (no arguments, run from inside of the git repository, on the branch to modify):
#
#   git add path/to/fixed/file
#   /bin/bash pages/ai/xx/git/fixup.sh
#
# Limitations: no merge commits after picked commit.
# Unlike squash.sh / reword.sh here content of a commit changes, so later commits touching the same lines
# might CONFLICT. Then the rebase stops: resolve + `git rebase --continue`, or `git rebase --abort`
# and `git reset --soft HEAD^` to have the changes staged again.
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

# ---- step 1: something has to be staged

if git diff --cached --quiet; then
  fail "nothing staged - first stage (git add) changes which should go into the older commit"
fi

# ---- step 2: pick the commit

load_commits -n 50
pick "Pick the commit which will receive staged changes"
TARGET="${COMMIT_HASHES[${PICKED}]}"

HEAD_HASH="$(git rev-parse HEAD)"

# empty when picked commit is the root commit
PARENT="$(git rev-parse --verify --quiet "${TARGET}^")"

CMD2=()
if [[ "${TARGET}" == "${HEAD_HASH}" ]]; then
  CMD1=(git commit --amend --no-edit)
else
  no_merges "${TARGET}"
  CMD1=(git commit "--fixup=${TARGET}")
  if [[ -n "${PARENT}" ]]; then
    CMD2=(git -c sequence.editor=true rebase -i --autosquash --autostash "${PARENT}")
  else
    CMD2=(git -c sequence.editor=true rebase -i --autosquash --autostash --root)
  fi
fi

# ---- step 3: plan + confirmation

cat <<EEE

${BOLD}Staged changes to move:${RESET}

$(git diff --cached --stat)

${BOLD}Plan:${RESET}  ${GREEN}+ commit with staged changes added (new hash)${RESET}   ${RED}- will be removed${RESET}   ${GRAY}kept (new hash) / untouched${RESET}

EEE

print_commits "${GRAY}" "  " "${TARGET}..HEAD"
print_commits "${RED}" "- " -1 "${TARGET}"
echo "${GREEN}+ * ???????? $(git log -1 --format=%s "${TARGET}")  [+ staged changes]${RESET}"
if [[ -n "${PARENT}" ]]; then
  print_commits "${GRAY}" "  " -1 "${PARENT}"
fi

if [[ "${#CMD2[@]}" == "0" ]]; then
  confirm "${CMD1[*]}"
else
  confirm "${CMD1[*]}" "${CMD2[*]}"
fi

# ---- step 4: execute

if ! "${CMD1[@]}"; then
  fail "command failed >${CMD1[*]}<"
fi

if [[ "${#CMD2[@]}" != "0" ]]; then
  if ! "${CMD2[@]}"; then
    fail "rebase stopped >${CMD2[*]}< - resolve conflicts and 'git rebase --continue', or 'git rebase --abort' and then 'git reset --soft HEAD^' to have the changes staged again"
  fi
fi

cat <<EEE
${GREEN}
done
${RESET}
state before (staged changes not included):

  ${HEAD_HASH}

EEE
