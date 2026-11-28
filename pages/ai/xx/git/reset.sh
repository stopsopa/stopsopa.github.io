#
# Interactive `git reset` of the current branch to a commit picked from the list.
#
# Steps:
#   1. pick the commit with up/down arrows from the last 50 commits
#   2. pick the mode:
#        soft - commits above picked one disappear from the branch, but their changes stay staged.
#               Working tree and uncommitted changes are untouched.
#        hard - commits above picked one disappear together with their changes
#               and ALL uncommitted changes of tracked files are lost (untracked files stay).
#   3. plan: graph (red - commits removed from the branch, green - commit which becomes HEAD),
#      for hard also list of uncommitted changes which will be lost, exact command, ask if proceed
#   4. execute
#
# Command: git reset --soft|--hard <picked commit>
#
# Usage (no arguments, run from inside of the git repository, on the branch to modify):
#
#   /bin/bash pages/ai/xx/git/reset.sh
#
# Removed commits are still reachable for some time through `git reflog`, the script prints
# hash of the old HEAD at the end to make going back easy.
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

# ---- step 1: pick the commit

load_commits -n 50
pick "Pick the commit to reset the current branch to"
TARGET="${COMMIT_HASHES[${PICKED}]}"

HEAD_HASH="$(git rev-parse HEAD)"

# ---- step 2: pick the mode

MODES=(soft hard)
PICK_LABELS=(
  "soft - keep changes of removed commits staged, working tree untouched"
  "hard - discard removed commits and ALL uncommitted changes of tracked files"
)
pick "Pick reset mode"
MODE="${MODES[${PICKED}]}"

CMD=(git reset "--${MODE}" "${TARGET}")

# ---- step 3: plan + confirmation

cat <<EEE

${BOLD}Plan:${RESET}  ${GREEN}+ becomes HEAD${RESET}   ${RED}- will be removed from the branch${RESET}

EEE

print_commits "${RED}" "- " "${TARGET}..HEAD"
print_commits "${GREEN}" "+ " -1 "${TARGET}"

if [[ "${MODE}" == "hard" ]]; then
  DIRTY="$(git status --short --untracked-files=no)"
  if [[ -n "${DIRTY}" ]]; then
    cat <<EEE

${BOLD}Uncommitted changes which will be LOST:${RESET}
${RED}
${DIRTY}
${RESET}
EEE
  fi
else
  cat <<EEE

${GRAY}changes of removed commits will stay staged, working tree untouched${RESET}
EEE
fi

confirm "${CMD[*]}"

# ---- step 4: execute

if ! "${CMD[@]}"; then
  fail "command failed >${CMD[*]}<"
fi

cat <<EEE
${GREEN}
done
${RESET}
to go back to the old HEAD:

  git reset --${MODE} ${HEAD_HASH}

EEE
