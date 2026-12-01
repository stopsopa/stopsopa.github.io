
#
# DANGER rewrites history: finds the BIGGEST files of the whole history of the git repository in $(pwd),
# lets pick some of them and removes picked ones from every commit of every local branch and every tag
# (git filter-branch --index-filter). After that the file looks like it was never committed.
# Typical use: repository is too big - in preparation for "git push --force" and then shrinking
# the repository (gc_prune.sh).
#
# Sibling of purge_path.sh: that one finds files by name, this one by size. Removing works the same way.
#
# Files are searched in everything what was EVER committed (also files deleted long ago),
# not only in what exists now.
#
# Steps:
#   1. validation: git repository, not detached HEAD, clean working tree
#   2. question: how many files to find (default 100), or taken from the argument
#   3. the biggest files of the history of local branches and tags are found.
#      Size of a file = all its versions together, not compressed (every changed version of a file
#      is stored in the history, removing the path removes all of them).
#   4. list with checkboxes (lib/list_ui.sh), from the biggest to the smallest, columns:
#        [ ] checkbox | size | full path
#   5. summary + confirmation
#   6. git filter-branch: files removed from all commits, commits which became empty are dropped,
#      tags are moved to rewritten commits
#   7. verification (no commit of local branches / tags has those files anymore)
#      and what to run next - only PRINTED: force push, gc prune
#
# Not touched: remote tracking branches (origin/...) and the remote itself - nothing is pushed.
# A branch which exists only on the remote has to be checked out locally first to be rewritten.
#
# Good to know:
#   - hashes of all commits starting from the first one which had the file will change,
#     other clones of the repository will diverge after the force push
#   - signatures (gpg) of rewritten commits and tags are lost
#   - old history is kept in refs/original (backup of git filter-branch) until gc_prune.sh is used,
#     to undo before that: git reset --hard refs/original/refs/heads/<branch>
#   - files which exist in the current commit are DELETED FROM DISK too (listed before confirmation) -
#     copy them somewhere else first if you want to keep them
#   - paths with new line character in the name are not supported
#
# Usage (from any directory inside of the repository):
#
#   # number of files asked interactively
#   ai git "purge biggest"
#   /bin/bash /abs/path/to/pages/ai/xx/git/purge_biggest.sh
#
#   # 30 biggest files, no question about the number
#   ai git "purge biggest" 30
#
#   # no confirmation before the rewrite (selection is still interactive)
#   ai git "purge biggest" --force 30
#
# Exit codes:
#   0 - done, or stopped by the user (nothing changed)
#   1 - error (not a git repository, detached HEAD, uncommitted changes, no terminal, filter-branch failed)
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

# function list_ui
source "${_DIR}/lib/list_ui.sh"

# prints error in the standard format and stops the script
function fail {
  echo "${0} error: ${1} (called in _PWD=>${_PWD}<)"
  exit 1
}

# awk function: number of bytes -> human readable size, always the same width (to form a column)
#   human(512)       ->  "   0.50 KB"
#   human(20971520)  ->  "  20.00 MB"
AWK_HUMAN='
  function human(BYTES) {
    if (BYTES >= 1073741824) { return sprintf("%7.2f GB", BYTES / 1073741824) }
    if (BYTES >= 1048576) { return sprintf("%7.2f MB", BYTES / 1048576) }
    return sprintf("%7.2f KB", BYTES / 1024)
  }
'

# arguments: --force (anywhere) and optional number of files to find
FORCE="0"
LIMIT=""
for ARG in "${@}"; do
  if [[ "${ARG}" == "--force" ]]; then
    FORCE="1"
  elif [[ "${ARG}" =~ ^[0-9]+$ && "${ARG}" != "0" ]]; then
    LIMIT="${ARG}"
  else
    fail "unknown argument >${ARG}<, allowed: --force and number of files to find (bigger than 0)"
  fi
done

# ---- step 1: validation

if ! git rev-parse --git-dir >/dev/null 2>&1; then
  fail "current directory is not inside of git repository"
fi

TOPLEVEL="$(git rev-parse --show-toplevel 2>/dev/null)"
if [[ -z "${TOPLEVEL}" ]]; then
  fail "can't find the root of the working tree (bare repository?)"
fi

# git filter-branch has to be executed from the root of the working tree
if ! cd "${TOPLEVEL}"; then
  fail "can't enter the root of the working tree TOPLEVEL=>${TOPLEVEL}<"
fi

if ! git rev-parse --verify --quiet HEAD >/dev/null; then
  fail "repository has no commits yet"
fi

BRANCH="$(git symbolic-ref --quiet --short HEAD)"
if [[ -z "${BRANCH}" ]]; then
  fail "HEAD is detached - checkout a branch first"
fi

if ! git rm -h 2>&1 | grep -q -- "--pathspec-from-file"; then
  fail "git is too old, at least 2.26 is needed (git rm --pathspec-from-file): $(git --version)"
fi

if ! /bin/bash "${_DIR}/lib/require_clean.sh"; then
  exit 1
fi

if [[ ! -t 0 ]]; then
  if ! (: </dev/tty) 2>/dev/null; then
    fail "no terminal available - this script is interactive"
  fi
  exec </dev/tty
fi

TMP_DIR="$(mktemp -d)"
if [[ ! -d "${TMP_DIR}" ]]; then
  fail "can't create temporary directory"
fi
trap 'rm -rf "${TMP_DIR}"' EXIT

REFS_COUNT="$(git for-each-ref --format='%(refname)' refs/heads refs/tags | wc -l | tr -d ' ')"

cat <<EEE

${BOLD}Repository:${RESET} ${TOPLEVEL}
${BOLD}Scope:${RESET}      >${REFS_COUNT}< local branches + tags

EEE

# branches which exist only on the remote are not rewritten - just a notice
REMOTE_ONLY=""
while IFS= read -r LINE; do
  if [[ -z "${LINE}" || "${LINE}" == */HEAD ]]; then
    continue
  fi
  # origin/feature/x -> feature/x
  if ! git show-ref --verify --quiet "refs/heads/${LINE#*/}"; then
    REMOTE_ONLY+="    ${LINE}"$'\n'
  fi
done <<< "$(git for-each-ref --format='%(refname:short)' refs/remotes)"

if [[ -n "${REMOTE_ONLY}" ]]; then
  cat <<EEE
${YELLOW}  NOTICE: these branches exist only on the remote - they are NOT searched and NOT rewritten.
  To include one stop here and create local branch first: git branch <name> <remote>/<name>

${REMOTE_ONLY}${RESET}
EEE
fi

# ---- step 2: how many files

while [[ -z "${LIMIT}" ]]; do
  read -r -p "How many biggest files to find [100]: " LIMIT
  LIMIT="${LIMIT//[[:space:]]/}"
  if [[ -z "${LIMIT}" ]]; then
    LIMIT="100"
  elif [[ ! "${LIMIT}" =~ ^[0-9]+$ || "${LIMIT}" == "0" ]]; then
    echo "${RED}>${LIMIT}< is not a number bigger than 0, try again${RESET}"
    LIMIT=""
  fi
done

# ---- step 3: the biggest files of the history

echo ""
echo "${GRAY}searching for >${LIMIT}< biggest files in the history of local branches and tags ...${RESET}"

# Lines "<bytes><tab><path>", from the biggest. Every version of a file is a separate object (blob)
# in the history - sizes of all versions of one path are added together.
git rev-list --objects --branches --tags HEAD \
  | git cat-file --batch-check='%(objecttype) %(objectsize) %(rest)' \
  | awk '
      $1 == "blob" {
        # "blob <size> <path>" - path is everything after the second space (it can contain spaces)
        P = $0
        sub(/^[^ ]+ [^ ]+ /, "", P)
        if (P == "" || P == $0) { next }
        SIZE[P] += $2
      }
      END {
        for (P in SIZE) { printf "%d\t%s\n", SIZE[P], P }
      }
    ' \
  | LC_ALL=C sort -t "$(printf '\t')" -k1,1nr -k2 \
  | head -n "${LIMIT}" > "${TMP_DIR}/biggest"

FOUND_PATHS=()
FOUND_SIZES=()
UI_LABELS=()
while IFS=$'\t' read -r BYTES LABEL ONE; do
  if [[ -n "${ONE}" ]]; then
    FOUND_PATHS+=("${ONE}")
    FOUND_SIZES+=("${BYTES}")
    UI_LABELS+=("${LABEL}  ${ONE}")
  fi
done <<< "$(awk -F '\t' "${AWK_HUMAN}"'{ printf "%s\t%s\t%s\n", $1, human($1), $2 }' "${TMP_DIR}/biggest")"

if [[ "${#FOUND_PATHS[@]}" == "0" ]]; then
  fail "no files found in the history"
fi

# ---- step 4: selection

UI_TITLE="${#FOUND_PATHS[@]} biggest files of the history (size = all versions together) - check what to remove"
UI_MODE="multi"
UI_CURSOR="0"
UI_ANCHOR=""

if ! list_ui; then
  echo "stopped, nothing changed"
  exit 0
fi

SELECTED=()
SELECTED_BYTES="0"
for I in "${!FOUND_PATHS[@]}"; do
  if [[ "${UI_CHECKED[${I}]}" == "1" ]]; then
    SELECTED+=("${FOUND_PATHS[${I}]}")
    SELECTED_BYTES="$((SELECTED_BYTES + FOUND_SIZES[I]))"
  fi
done

if [[ "${#SELECTED[@]}" == "0" ]]; then
  echo "nothing checked, nothing changed"
  exit 0
fi

function print_selected {
  local I
  for I in "${!FOUND_PATHS[@]}"; do
    if [[ "${UI_CHECKED[${I}]}" == "1" ]]; then
      echo "  ${UI_LABELS[${I}]}"
    fi
  done
}

# ---- step 5: summary + confirmation

# paths are taken literally, characters like * ? [ : in names are not patterns
export GIT_LITERAL_PATHSPECS="1"

# list for git rm: separated with NUL
PATHSPEC_FILE="${TMP_DIR}/pathspec"
ON_DISK=""
: > "${PATHSPEC_FILE}"
for ONE in "${SELECTED[@]}"; do
  printf '%s\0' "${ONE}" >> "${PATHSPEC_FILE}"
  if git ls-files --error-unmatch -- "${ONE}" >/dev/null 2>&1; then
    ON_DISK+="    ${ONE}"$'\n'
  fi
done

COMMITS_BEFORE="$(git rev-list --count --branches --tags HEAD -- "${SELECTED[@]}")"
STASHES="$(git stash list 2>/dev/null | wc -l | tr -d ' ')"
SELECTED_HUMAN="$(awk -v BYTES="${SELECTED_BYTES}" "${AWK_HUMAN}"'BEGIN { TEXT = human(BYTES); sub(/^ +/, "", TEXT); print TEXT }')"

cat <<EEE

${BOLD}To remove from all commits of >${REFS_COUNT}< local branches + tags:${RESET}

$(print_selected)

  files:                        >${#SELECTED[@]}<
  size (all versions together): >${SELECTED_HUMAN}< ${GRAY}(not compressed - the repository shrinks by less than that)${RESET}
  commits touching those files: >${COMMITS_BEFORE}<
${RED}${BOLD}
  History will be rewritten: hashes of commits change, force push will be needed,
  other clones of this repository will diverge. Signatures of rewritten commits are lost.
${RESET}
EEE

if [[ -n "${ON_DISK}" ]]; then
  cat <<EEE
${RED}${BOLD}  These exist in the current commit - they will be DELETED FROM DISK too
  (copy them somewhere else first if they are still needed):

${ON_DISK}${RESET}
EEE
fi

if [[ "${STASHES}" != "0" ]]; then
  cat <<EEE
${YELLOW}  NOTICE: there are >${STASHES}< stashes - they are not rewritten and they stay attached to the old history.
${RESET}
EEE
fi

if [[ "${FORCE}" == "0" ]]; then
  read -r -p "Rewrite the history? [y/N]: " ANSWER

  if [[ "${ANSWER}" != "y" && "${ANSWER}" != "Y" ]]; then
    echo "stopped, nothing changed"
    exit 0
  fi
fi

# ---- step 6: rewrite

echo ""

# index-filter is evaluated by git filter-branch for every commit (not expanded here - single quotes),
# PURGE_PATHSPEC_FILE has to be exported to be visible there.
# -f: backup refs of previous run (refs/original) are overridden
export PURGE_PATHSPEC_FILE="${PATHSPEC_FILE}"
export FILTER_BRANCH_SQUELCH_WARNING="1"

if ! git filter-branch -f --prune-empty \
  --index-filter 'git rm -r -q --cached --ignore-unmatch --pathspec-from-file="${PURGE_PATHSPEC_FILE}" --pathspec-file-nul' \
  --tag-name-filter cat \
  -- --branches --tags; then
  fail "git filter-branch failed"
fi

# ---- step 7: verification + what next

COMMITS_AFTER="$(git rev-list --count --branches --tags HEAD -- "${SELECTED[@]}")"

echo ""

if [[ "${COMMITS_AFTER}" == "0" ]]; then
  echo "${GREEN}${BOLD}Done:${RESET} no commit of local branches / tags has selected files anymore (before: ${COMMITS_BEFORE} commits)."
else
  echo "${RED}${BOLD}WARNING:${RESET} still >${COMMITS_AFTER}< commits of local branches / tags touch selected files (before: ${COMMITS_BEFORE}) - check: git log --all --oneline -- <path>"
fi

REMOTES="$(git remote)"

cat <<EEE

${BOLD}What next${RESET} ${GRAY}(nothing below was executed - run by hand what applies)${RESET}

  Check the result:

    git log --oneline --branches --tags | head -n 20

  Undo (works only until "gc prune" below): old history is in refs/original

    git reset --hard refs/original/refs/heads/${BRANCH}
${RED}${BOLD}
  # DANGER: overrides history on the remote, other clones will diverge
EEE

if [[ -z "${REMOTES}" ]]; then
  cat <<EEE
  git push --force --all <remote>
  git push --force --tags <remote>
EEE
else
  while IFS= read -r LINE; do
    cat <<EEE
  git push --force --all ${LINE}
  git push --force --tags ${LINE}
EEE
  done <<< "${REMOTES}"
fi

cat <<EEE
${RESET}
  Disk space is not freed yet - removed files are still kept by the backup refs (refs/original),
  reflog and remote tracking branches. After the force push:

    git for-each-ref --format='%(refname)' refs/original | xargs -n 1 git update-ref -d
    ai git "gc prune"

EEE
