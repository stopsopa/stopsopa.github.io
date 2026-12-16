
#
# Signs existing, not signed commits of the current branch (git filter-branch + git commit-tree -S).
# For repositories where part of the history was committed before signing was configured.
# Works on the repository in current working directory ($(pwd)), script itself can live anywhere.
# Leaf of the "ai" menu tree (see pages/ai/PROMPT.md): found through the config dir, works on cwd.
#
# Signing uses current git configuration (user.signingkey, gpg.format ...) - check it first with
# pages/ai/xx/status/scripts/git_1_gpgsign.sh (ai status, position "git gpgsign").
#
# WARNING: it rewrites history - all rewritten commits get new hashes.
#   Force pushing it overrides history on the remote: other clones and open PRs based on old commits
#   will diverge, everybody has to re-clone or hard reset. Make sure nobody works on that branch.
#
# Steps:
#   1. validation: git repository, branch checked out, no uncommitted changes, test signature can be made
#   2. commits to sign, selected with lib/select_commits.sh:
#        two hashes as arguments (any order, both included), or interactively:
#        [h] paste two hashes  [l] select range from the list  [c] check individual commits  [a] all commits
#   3. plan: list of selected commits (green - will be signed, gray - signed already, skipped),
#      then question: continue?
#   4. rewrite: selected not signed commits are signed.
#   5. tags: every tag pointing to rewritten commit is moved to its new counterpart (the same place in history)
#      - locally automatically, for the remote only command is printed (force push of tags existing there)
#   Script never pushes anything, it only prints commands to run.
#
# Important - signature covers hash of the parent, so it doesn't survive a rewrite:
#   - every commit AFTER the oldest signed-now commit is rewritten too (new parent = new hash)
#   - rewritten commits which had a signature before are signed again (with YOUR key, also when the original
#     signature was made by somebody else) - otherwise they would end up not signed. Their number is in the plan.
#   - not selected, not signed commits stay not signed (only their hashes change)
#   - linear history (no merges): rewrite starts from the oldest commit which is really signed.
#     History with merges: rewrite starts from the beginning of the range (or of the history for [c] and [a]).
#
# Author, committer and both dates of commits are preserved.
# GitHub shows "Verified" only when email of the COMMITTER is a verified email of the account owning the key.
#
# Usage, from any directory inside of the git repository to change:
#
#   # everything asked interactively
#   ai git "gpgsign commits"
#   /bin/bash /abs/path/to/pages/ai/xx/git/gpgsign_commits.sh
#
#   # range given: only confirmation
#   ai git "gpgsign commits" a374d0e3 f116f56c
#
#   # fully automatic, no questions
#   /bin/bash /abs/path/to/pages/ai/xx/git/gpgsign_commits.sh --force a374d0e3 f116f56c
#
# After it finishes (the same commands are printed at the end):
#   git log --show-signature                             # check the result
#   git diff refs/original/refs/heads/<branch> HEAD      # should print nothing, files are not changed
#   git push --force-with-lease <remote> <branch>        # DANGER: overrides history on the remote
#   git push --force <remote> refs/tags/<tag> ...        # DANGER: moves tags on the remote
#   git reset --hard refs/original/refs/heads/<branch>   # undo (local branch only, before cleanup)
#   git for-each-ref --format='%(refname)' refs/original | xargs -n 1 git update-ref -d   # cleanup of backup
#
# Exit codes:
#   0 - history rewritten, or nothing to do, or stopped by the user (nothing changed), or --help
#   1 - any error (wrong arguments, not a git repository, uncommitted changes, signing not working, rewrite failed)
#
# Other: annotated tags are recreated without their signatures.
#   Running it again changes nothing (signed commits are skipped).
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
  echo "${0} error: ${1} (called in _PWD=>${_PWD}<)"
  exit 1
}

# prints parents of the commit given in first argument (space separated, nothing for the root commit)
function parents_of {
  git rev-list --parents -n 1 "${1}" | cut -d' ' -f2- -s
}

# Reads one record of `git rev-list --header` (given in first argument) into:
#   REC_HASH     full hash
#   REC_SIGNED   "1" when the commit has a signature (gpgsig header), otherwise "0"
#   REC_SUBJECT  first line of the message
# Record: hash, headers (tree, parent, author, committer, gpgsig ...), empty line, message indented with 4 spaces
function parse_record {
  local BODY="${1#*$'\n\n'}"
  REC_HASH="${1%%$'\n'*}"
  REC_SIGNED="0"
  # only headers are searched (part before the first empty line), so text of the message can't confuse it
  if [[ "${1%%$'\n\n'*}" == *$'\ngpgsig'* ]]; then
    REC_SIGNED="1"
  fi
  REC_SUBJECT="${BODY%%$'\n'*}"
  REC_SUBJECT="${REC_SUBJECT#    }"
}

# ---------------------------------------------------------------------------------------------
# arguments: --force (anywhere), --help and optional two commit hashes
# ---------------------------------------------------------------------------------------------

FORCE="0"
HASHES=()
for ARG in "${@}"; do
  case "${ARG}" in
    --help|-h)
      cat <<EEE

Signs existing, not signed commits of current branch (rewrites history) and moves tags to the rewritten
commits (locally only - nothing is pushed, commands to push branch and tags are printed at the end).
Works on the git repository in current working directory.

Usage:

  /bin/bash ${0} [--force] [<hash> <hash>]
  ai git "gpgsign commits" [--force] [<hash> <hash>]

Arguments:

  (no hashes)        commits are selected interactively: paste two hashes / select range from the list /
                     check individual commits / all commits
  <hash> <hash>      both ends of the range (inclusive), any order, both in history of current branch
  --force            no confirmation
  --help, -h         this page

Notes:

  - before any change list of commits is shown with question: continue?
  - commits signed already are left untouched
  - commits after the oldest signed-now commit get new hashes. Those which had a signature
    are signed again (with your key), those not signed and not selected stay not signed
  - branch is not pushed, command to do it is printed at the end
  - previous state is kept in refs/original/
  - check configuration of signing first: ai status (git gpgsign)

EEE
      exit 0
      ;;
    --force)
      FORCE="1"
      ;;
    *)
      HASHES+=("${ARG}")
      ;;
  esac
done

if [[ "${#HASHES[@]}" != "0" && "${#HASHES[@]}" != "2" ]]; then
  fail "expected 0 or 2 commit hashes, given >${#HASHES[@]}<"
fi

# ---------------------------------------------------------------------------------------------
# step 1: validation
# ---------------------------------------------------------------------------------------------

if ! git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  fail "current directory is not inside of git working tree"
fi

HEAD_HASH="$(git rev-parse --verify --quiet "HEAD^{commit}")"
if [[ -z "${HEAD_HASH}" ]]; then
  fail "repository has no commits yet"
fi

BRANCH="$(git symbolic-ref --quiet --short HEAD)"
if [[ -z "${BRANCH}" ]]; then
  fail "HEAD is detached, checkout a branch first"
fi

if [[ -n "$(git status --porcelain --untracked-files=no)" ]]; then
  fail "there are uncommitted changes, commit or stash them first"
fi

# Is signing working at all? Signed commit is created exactly the way the rewrite will do it.
# It is a dangling object (no branch points to it) - it changes nothing.
SIGN_TEST="$(git commit-tree -S "HEAD^{tree}" -p HEAD -m "gpgsign test" 2>&1 </dev/null)"
if [[ "${?}" != "0" ]]; then
  cat <<EEE
${RED}
${0} error: git can't sign a commit, nothing changed (called in _PWD=>${_PWD}<)
${RESET}
  output of git:

${SIGN_TEST}

  check configuration of signing:

    ai status (position: git gpgsign)

EEE
  exit 1
fi

# questions need the terminal, also when stdin is something else (script called from a pipe)
if [[ ! -t 0 && ( "${FORCE}" == "0" || "${#HASHES[@]}" == "0" ) ]]; then
  if ! (: </dev/tty) 2>/dev/null; then
    fail "no terminal available for interactive questions - provide two hashes and --force"
  fi
  exec </dev/tty
fi

# git filter-branch has to be executed from the root of the working tree
_TOP="$(git rev-parse --show-toplevel)"
cd "${_TOP}" || fail "can't cd to >${_TOP}<"

TMP="$(mktemp -d)"
trap 'rm -rf "${TMP}"' EXIT

# ---------------------------------------------------------------------------------------------
# step 2: which commits
# ---------------------------------------------------------------------------------------------

SELECTION="$(/bin/bash "${_DIR}/lib/select_commits.sh" "${HASHES[@]}")"
CODE="${?}"

if [[ "${CODE}" == "2" ]]; then
  echo "stopped, nothing selected, nothing changed"
  exit 0
fi

if [[ "${CODE}" != "0" ]]; then
  # the reason was printed already by lib/select_commits.sh
  exit 1
fi

# first line: mode (all / range / picked), next lines: hashes (see lib/select_commits.sh)
MODE=""
SELECTED=()
while IFS= read -r LINE; do
  if [[ -z "${MODE}" ]]; then
    MODE="${LINE}"
  elif [[ -n "${LINE}" ]]; then
    SELECTED+=("${LINE}")
  fi
done <<< "${SELECTION}"

# empty OLDER means: no lower limit, entire history of the branch
OLDER=""
RANGE_NEG=()
case "${MODE}" in
  all)
    RANGE="entire history of the branch"
    LIST_ARGS=(--topo-order "${HEAD_HASH}")
    ;;
  range)
    OLDER="${SELECTED[0]}"
    NEWER="${SELECTED[1]}"
    RANGE="${OLDER} .. ${NEWER} (inclusive)"
    # everything reachable from parents of OLDER is outside of the range
    for PARENT in $(parents_of "${OLDER}"); do
      RANGE_NEG+=("^${PARENT}")
    done
    LIST_ARGS=(--topo-order "${NEWER}" "${RANGE_NEG[@]}")
    ;;
  picked)
    RANGE="${#SELECTED[@]} commits checked individually"
    # only these commits (--no-walk), in the order they were given (newest first)
    LIST_ARGS=(--no-walk=unsorted "${SELECTED[@]}")
    ;;
  *)
    fail "unknown mode >${MODE}< returned by lib/select_commits.sh"
    ;;
esac

# ---------------------------------------------------------------------------------------------
# what will be touched: one git rev-list for selected commits, the rest with bash builtins only
# ---------------------------------------------------------------------------------------------

# existence of file ${TMP}/sign/<hash> = commit will be created with signature during the rewrite
mkdir "${TMP}/sign"

# raw commits (NUL separated, newest first, parents always after children) - signature is one of the headers,
# so no verification of signatures is needed to know if a commit is signed (that would be a process per commit)
git rev-list --header "${LIST_ARGS[@]}" > "${TMP}/selected.bin"

TOTAL="0"
TO_SIGN="0"
OLDEST_TO_SIGN=""
while IFS= read -r -d '' REC || [[ -n "${REC}" ]]; do
  parse_record "${REC}"
  TOTAL="$((TOTAL + 1))"
  if [[ "${REC_SIGNED}" == "1" ]]; then
    printf '%s\n' "${GRAY}    ${REC_HASH:0:8} ${REC_SUBJECT}  (signed already)${RESET}"
  else
    : > "${TMP}/sign/${REC_HASH}"
    printf '%s\n' "${GREEN}  + ${REC_HASH:0:8} ${REC_SUBJECT}${RESET}"
    TO_SIGN="$((TO_SIGN + 1))"
    OLDEST_TO_SIGN="${REC_HASH}"
  fi
done < "${TMP}/selected.bin" > "${TMP}/plan.txt"

cat <<EEE

${BOLD}Selected commits:${RESET}  ${GREEN}+ will be signed${RESET}   ${GRAY}skipped${RESET}

EEE

cat "${TMP}/plan.txt"

if [[ "${TO_SIGN}" == "0" ]]; then
  cat <<EEE

${YELLOW}all >${TOTAL}< selected commits are signed already, nothing to do${RESET}

EEE
  exit 0
fi

# Where the rewrite starts: beginning of the range (nothing for "all" and "picked" = beginning of the history),
# but when the history is linear (no merges) it is safe to start later - from the oldest commit to sign.
REWRITE_FROM="${OLDER}"
if [[ "$(git rev-list --min-parents=2 --count "${HEAD_HASH}" "${RANGE_NEG[@]}")" == "0" ]]; then
  REWRITE_FROM="${OLDEST_TO_SIGN}"
fi

# everything reachable from parents of REWRITE_FROM stays untouched (no REWRITE_FROM: entire history)
NEG=()
if [[ -n "${REWRITE_FROM}" ]]; then
  for PARENT in $(parents_of "${REWRITE_FROM}"); do
    NEG+=("^${PARENT}")
  done
fi

# All commits which will be rewritten: those which have a signature would lose it
# (rewrite creates commits from scratch) - they are marked to be signed again.
git rev-list --header "${HEAD_HASH}" "${NEG[@]}" > "${TMP}/scope.bin"

REWRITTEN="0"
RESIGN="0"
while IFS= read -r -d '' REC || [[ -n "${REC}" ]]; do
  parse_record "${REC}"
  REWRITTEN="$((REWRITTEN + 1))"
  if [[ "${REC_SIGNED}" == "1" ]]; then
    : > "${TMP}/sign/${REC_HASH}"
    RESIGN="$((RESIGN + 1))"
  fi
done < "${TMP}/scope.bin"

# tags pointing to commits which will be rewritten
TAG_REFS=()
while IFS= read -r LINE; do
  if [[ -n "${LINE}" ]]; then
    TAG_REFS+=("refs/tags/${LINE}")
  fi
done <<< "$(if [[ -n "${REWRITE_FROM}" ]]; then git tag --contains "${REWRITE_FROM}"; else git tag; fi)"

# ---------------------------------------------------------------------------------------------
# step 3: plan + confirmation
# ---------------------------------------------------------------------------------------------

cat <<EEE

directory:            ${_TOP}
branch:               ${BRANCH}
selected:             ${RANGE}
selected commits:     ${TOTAL}
to sign:              ${TO_SIGN} ${GRAY}(the rest of selected is signed already)${RESET}
signing key:          $(git config --get user.signingkey) ${GRAY}(gpg.format: $(git config --get gpg.format))${RESET}
commits rewritten:    ${REWRITTEN} ${GRAY}(from the oldest signed-now commit up to HEAD - all get new hashes)${RESET}
signed again:         ${RESIGN} ${GRAY}(rewritten commits which have a signature now - it would be lost otherwise)${RESET}
tags to move:         ${#TAG_REFS[@]} ${GRAY}${TAG_REFS[*]#refs/tags/}${RESET}
${YELLOW}
  This modifies history: signed commits and all commits after them get new hashes.
  Already pushed commits will require force push.
${RESET}
EEE

# --force skips the confirmation
if [[ "${FORCE}" == "0" ]]; then
  read -r -p "Continue? [y/N]: " ANSWER

  if [[ "${ANSWER}" != "y" && "${ANSWER}" != "Y" ]]; then
    echo "stopped, nothing changed"
    exit 0
  fi
fi

# ---------------------------------------------------------------------------------------------
# step 4: rewrite
# ---------------------------------------------------------------------------------------------

git for-each-ref --format='%(refname) %(objectname)' refs/tags > "${TMP}/tags_before.txt"

export FILTER_BRANCH_SQUELCH_WARNING="1"
export GPGSIGN_DIR="${TMP}/sign"

# commit-filter is evaluated by git filter-branch for every rewritten commit (not expanded here - single quotes):
# marked commit is created with signature, the rest explicitly without (no matter what commit.gpgsign says).
# Author, committer and dates are preserved by git filter-branch itself.
if ! git filter-branch -f \
  --commit-filter 'if [ -f "${GPGSIGN_DIR}/${GIT_COMMIT}" ]; then git commit-tree -S "$@"; else git commit-tree --no-gpg-sign "$@"; fi' \
  --tag-name-filter cat \
  -- "${NEG[@]}" HEAD "${TAG_REFS[@]}"; then
  fail "git filter-branch failed"
fi

git for-each-ref --format='%(refname) %(objectname)' refs/tags > "${TMP}/tags_after.txt"

# tags which point to different object than before
MOVED=()
while IFS= read -r LINE; do
  if [[ -n "${LINE}" ]] && ! grep -qxF "${LINE}" "${TMP}/tags_before.txt"; then
    MOVED+=("${LINE%% *}")
  fi
done <<< "$(cat "${TMP}/tags_after.txt")"

REMOTE="$(git config "branch.${BRANCH}.remote")"
REMOTE="${REMOTE:-origin}"

# Command moving tags on the remote - only printed, never executed by this script.
# Limited to moved tags which exist on the remote (read only git ls-remote),
# if the remote can't be listed then all moved tags are proposed.
TO_PUSH=("${MOVED[@]}")
if git ls-remote --tags "${REMOTE}" > "${TMP}/tags_remote.txt" 2>/dev/null; then
  TO_PUSH=()
  for TAG_REF in "${MOVED[@]}"; do
    if grep -qE "[[:space:]]${TAG_REF}\$" "${TMP}/tags_remote.txt"; then
      TO_PUSH+=("${TAG_REF}")
    fi
  done
fi

TAGS_COMMAND="# no moved tags exist on the remote, nothing to push"
if [[ "${#TO_PUSH[@]}" -gt 0 ]]; then
  TAGS_COMMAND="git push --force ${REMOTE} ${TO_PUSH[*]}"
fi

cat <<EEE

${GREEN}history rewritten${RESET}

commits signed:     ${TO_SIGN}
signed again:       ${RESIGN}
tags moved locally: ${#MOVED[@]} ${GRAY}${MOVED[*]#refs/tags/}${RESET}

What next:

  # check the result (%G?: G good signature, N not signed, U good but unknown validity)
  git log --format='%h %G? %s'

  # should print nothing, files are not changed
  git diff refs/original/refs/heads/${BRANCH} HEAD

  # undo (local branch only, works until cleanup below)
  git reset --hard refs/original/refs/heads/${BRANCH}
${RED}${BOLD}
  WARNING: two commands below override history (branch >${BRANCH}< and tags) on remote >${REMOTE}<.
  All rewritten commits have new hashes. Other clones and open PRs based on old commits
  will diverge - everybody has to re-clone or hard reset. It can't be undone on the remote
  once old commits are garbage collected there. Make sure nobody else works on that branch.
${RESET}
  # push the branch
  git push --force-with-lease ${REMOTE} ${BRANCH}

  # move tags on the remote to the same places in the new history
  ${TAGS_COMMAND}

  # cleanup of backup refs, when sure all is fine
  git for-each-ref --format='%(refname)' refs/original | xargs -n 1 git update-ref -d

EEE
