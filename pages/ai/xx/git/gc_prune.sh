
#
# Shrinks LOCAL git repository in $(pwd): removes for good everything what is not reachable from
# existing refs (branches, tags, remote tracking branches, stash ...). Typical use: after history was
# rewritten (filter-branch, filter-repo, squash, force push) the old commits still take space.
#
# The only thing executed:
#
#   git reflog expire --expire=now --all && git gc --prune=now --aggressive
#
#   reflog is what keeps old (pre rewrite) commits alive, so it is expired first, then gc deletes
#   not reachable objects.
#
# DANGER - it can't be undone:
#   - old commits can't be recovered from this clone anymore (no "git reflog" rescue)
#   - all stashes except the newest one are lost (list of stashes IS a reflog)
#
# Nothing is pushed and nothing on the remote is changed - commands to run by hand are only printed.
#
# Steps:
#   1. validation: inside of a git repository
#   2. state before: size, stashes, backup refs (refs/original), question: continue?
#   3. the command above
#   4. state after: size, how much was freed
#   5. the biggest files (blobs) still present in the history - to see what still takes space
#   6. what to do next - printed only, depending on the state:
#        - old history still kept by something (refs/original, remote tracking branch) -> how to drop it
#        - branch vs its remote -> git push / git push --force-with-lease
#        - GitHub side (gc can't be triggered there, what are the options)
#
# Usage:
#
#   ai git "gc prune"
#   /bin/bash /abs/path/to/pages/ai/xx/git/gc_prune.sh
#
#   # no confirmation
#   ai git "gc prune" --force
#
# Exit codes:
#   0 - done, or stopped by the user (nothing changed)
#   1 - error (not a git repository, no terminal for the question, git command failed)
#

# location of the script is not needed (no helper files) - only the directory it was called in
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

# Prints number of kilobytes given in first argument in human readable form
#   human_size 512       # 512 KB
#   human_size 20480     # 20.00 MB
#   human_size 5242880   # 5.00 GB
function human_size {
  awk -v KB="${1}" 'BEGIN {
    if (KB >= 1048576) { printf "%.2f GB\n", KB / 1048576 }
    else if (KB >= 1024) { printf "%.2f MB\n", KB / 1024 }
    else { printf "%d KB\n", KB }
  }'
}

# prints size of the git directory in kilobytes
function git_dir_kb {
  du -sk "${GIT_DIR_PATH}" 2>/dev/null | cut -f1
}

FORCE="0"
for ARG in "${@}"; do
  if [[ "${ARG}" == "--force" ]]; then
    FORCE="1"
  else
    fail "unknown argument >${ARG}<, the only one allowed is --force"
  fi
done

# ---- step 1: validation

if ! git rev-parse --git-dir >/dev/null 2>&1; then
  fail "current directory is not inside of git repository"
fi

# --git-common-dir: the real .git also when called inside of a worktree
GIT_DIR_PATH="$(cd "$(git rev-parse --git-common-dir)" && pwd -P)"

if [[ "${FORCE}" == "0" && ! -t 0 ]]; then
  if ! (: </dev/tty) 2>/dev/null; then
    fail "no terminal available for the confirmation - use --force"
  fi
  exec </dev/tty
fi

# ---- step 2: state before

BEFORE_KB="$(git_dir_kb)"
STASHES="$(git stash list 2>/dev/null | wc -l | tr -d ' ')"
ORIGINALS="$(git for-each-ref --format='%(refname)' refs/original | wc -l | tr -d ' ')"

cat <<EEE

${BOLD}Repository:${RESET} ${GIT_DIR_PATH}

${BOLD}Before:${RESET} $(human_size "${BEFORE_KB}") ${GRAY}(${BEFORE_KB} KB)${RESET}

$(git count-objects -vH)

${BOLD}Command to execute:${RESET}

  ${YELLOW}git reflog expire --expire=now --all && git gc --prune=now --aggressive${RESET}
${RED}${BOLD}
  It can't be undone: commits not reachable from branches / tags (e.g. history from before a rewrite
  or a force push) are deleted from this clone for good. "git reflog" will not help anymore.
${RESET}
EEE

if [[ "${STASHES}" -gt 1 ]]; then
  cat <<EEE
${RED}${BOLD}  WARNING: there are >${STASHES}< stashes - all except the newest one will be LOST
  (list of stashes is a reflog). Apply or commit them first: git stash list
${RESET}
EEE
fi

if [[ "${ORIGINALS}" != "0" ]]; then
  cat <<EEE
${YELLOW}  NOTICE: there are >${ORIGINALS}< backup refs in refs/original (left by git filter-branch).
  They keep the OLD history alive, so it will NOT be deleted. To delete it too, stop here, run:

    git for-each-ref --format='%(refname)' refs/original | xargs -n 1 git update-ref -d

  and start again.
${RESET}
EEE
fi

# --force skips the confirmation
if [[ "${FORCE}" == "0" ]]; then
  read -r -p "Continue? [y/N]: " ANSWER

  if [[ "${ANSWER}" != "y" && "${ANSWER}" != "Y" ]]; then
    echo "stopped, nothing changed"
    exit 0
  fi
fi

# ---- step 3: the command

echo ""

if ! git reflog expire --expire=now --all; then
  fail "command failed >git reflog expire --expire=now --all<"
fi

if ! git gc --prune=now --aggressive; then
  fail "command failed >git gc --prune=now --aggressive< (reflog is expired already)"
fi

# ---- step 4: state after

AFTER_KB="$(git_dir_kb)"
FREED_KB="$((BEFORE_KB - AFTER_KB))"

cat <<EEE

${BOLD}After:${RESET} ${GREEN}${BOLD}$(human_size "${AFTER_KB}")${RESET} ${GRAY}(${AFTER_KB} KB)${RESET}   before: $(human_size "${BEFORE_KB}")   freed: ${GREEN}$(human_size "${FREED_KB#-}")${RESET}$(if [[ "${FREED_KB}" -lt 0 ]]; then echo " (it got bigger)"; fi)

$(git count-objects -vH)

EEE

# ---- step 5: the biggest files still in the history

cat <<EEE
${BOLD}The biggest files (blobs) still reachable in the history${RESET} ${GRAY}(all refs, size of one version of the file)${RESET}

EEE

git rev-list --objects --all \
  | git cat-file --batch-check='%(objecttype) %(objectsize) %(rest)' \
  | awk '$1 == "blob"' \
  | sort -k2 -n -r \
  | head -n 20 \
  | awk '{
      SIZE = $2
      # path is everything after the second field (it can contain spaces)
      PATH = $0
      sub(/^[^ ]+ [^ ]+ /, "", PATH)
      if (SIZE >= 1073741824) { printf "  %8.2f GB  %s\n", SIZE / 1073741824, PATH }
      else if (SIZE >= 1048576) { printf "  %8.2f MB  %s\n", SIZE / 1048576, PATH }
      else { printf "  %8.2f KB  %s\n", SIZE / 1024, PATH }
    }'

# ---- step 6: what next (only printed, nothing is executed)

BRANCH="$(git symbolic-ref --quiet --short HEAD)"
REMOTE=""
UPSTREAM=""
if [[ -n "${BRANCH}" ]]; then
  REMOTE="$(git config "branch.${BRANCH}.remote")"
  UPSTREAM="$(git rev-parse --abbrev-ref --symbolic-full-name '@{upstream}' 2>/dev/null)"
fi
REMOTE="${REMOTE:-origin}"

cat <<EEE

${BOLD}What next${RESET} ${GRAY}(nothing below was executed - run by hand what applies)${RESET}

EEE

# branch vs its remote tracking branch (state from the last fetch / push, no network here)
if [[ -z "${BRANCH}" ]]; then
  cat <<EEE
  ${YELLOW}HEAD is detached - no branch to compare with the remote.${RESET}

EEE
elif [[ -z "${UPSTREAM}" ]]; then
  cat <<EEE
  Branch >${BRANCH}< has no upstream (never pushed or not tracking). To push it:

    git push -u ${REMOTE} ${BRANCH}

EEE
else
  # two numbers: commits only in upstream (behind), commits only in HEAD (ahead)
  read -r BEHIND AHEAD <<< "$(git rev-list --left-right --count "${UPSTREAM}...HEAD" 2>/dev/null)"

  if [[ "${BEHIND}" == "0" && "${AHEAD}" == "0" ]]; then
    cat <<EEE
  Branch >${BRANCH}< is the same as >${UPSTREAM}< (state from the last fetch) - ${GREEN}nothing to push${RESET}.

EEE
  elif [[ "${BEHIND}" == "0" ]]; then
    cat <<EEE
  Branch >${BRANCH}< is >${AHEAD}< commits ahead of >${UPSTREAM}< - normal push is enough:

    git push ${REMOTE} ${BRANCH}

EEE
  else
    cat <<EEE
  Branch >${BRANCH}< and >${UPSTREAM}< have different histories (local only: ${AHEAD}, remote only: ${BEHIND}).
  If that is the result of a rewrite of history and local version is the right one:
${RED}${BOLD}
    # DANGER: overrides history on the remote, other clones will diverge
    git push --force-with-lease ${REMOTE} ${BRANCH}
${RESET}
  If the remote has just new commits of somebody else - don't force, do: git pull

  ${YELLOW}Until then >${UPSTREAM}< still points to the old history and keeps it alive in this clone -
  after the push run this script again to really free the space.${RESET}

EEE
  fi
fi

cat <<EEE
  Check the size again any time:

    git count-objects -vH

  ${BOLD}Size barely changed?${RESET} Then the big files are still in the history of a branch or a tag (list above):
  deleting a file in a new commit doesn't remove it from older commits. History has to be rewritten
  first (e.g. https://github.com/newren/git-filter-repo), then force push, then this script again:

    git filter-repo --invert-paths --path <path to the file>

  ${BOLD}GitHub side:${RESET} gc can't be triggered there by you. Force push only moves the branch, old objects stay
  on the server until GitHub runs its own garbage collection. Size shown by GitHub is recalculated
  from time to time, so it lags. Options:

    - wait - usually it shrinks on its own
    - ask GitHub Support to run gc on the repository: https://support.github.com
    - delete and recreate the repository, then push this clone - the only immediate way,
      but issues, stars and settings are lost

  Current size in GitHub:

    ai git "repo size" this

EEE
