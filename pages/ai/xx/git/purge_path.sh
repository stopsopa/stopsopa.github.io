
#
# DANGER rewrites history: removes files / directories from the WHOLE history of the git repository
# in $(pwd) - from every commit of every local branch and every tag (git filter-branch --index-filter).
# After that the path looks like it was never committed. Typical use: big or secret files committed
# by mistake, in preparation for "git push --force" and then shrinking the repository (gc_prune.sh).
#
# Paths are searched in everything what was EVER committed (also files deleted long ago),
# not only in what exists now.
#
# Steps:
#   1. validation: git repository, not detached HEAD, clean working tree
#   2. list of every file and directory which ever existed in local branches and tags is collected
#   3. search phrase is asked (or taken from arguments): case insensitive, part of the path,
#      many words = all of them have to be in the path, empty = everything
#   4. matching paths are shown as list with checkboxes (lib/list_ui.sh), prefix of each row:
#        HEAD   exists in the current commit - it will be DELETED FROM DISK too
#        hist   exists only in older commits / other branches
#      directories end with / - checking a directory removes everything inside of it
#   5. [s] search again (checked paths are collected, so many searches can be combined),
#      [c] continue, [q] quit
#   6. summary + confirmation
#   7. git filter-branch: paths removed from all commits, commits which became empty are dropped,
#      tags are moved to rewritten commits
#   8. verification (no commit of local branches / tags has those paths anymore)
#      and what to run next - only PRINTED: force push, gc prune
#
# Not touched: remote tracking branches (origin/...) and the remote itself - nothing is pushed.
# A branch which exists only on the remote has to be checked out locally first to be rewritten.
#
# Good to know:
#   - hashes of all commits starting from the first one which had the path will change,
#     other clones of the repository will diverge after the force push
#   - signatures (gpg) of rewritten commits and tags are lost
#   - old history is kept in refs/original (backup of git filter-branch) until gc_prune.sh is used,
#     to undo before that: git reset --hard refs/original/refs/heads/<branch>
#   - copy files marked HEAD somewhere else first if you want to keep them on the disk
#   - paths with new line character in the name are not supported
#
# Usage (from any directory inside of the repository):
#
#   # search phrase asked interactively
#   ai git "purge path"
#   /bin/bash /abs/path/to/pages/ai/xx/git/purge_path.sh
#
#   # first search phrase from arguments
#   ai git "purge path" node_modules
#   ai git "purge path" .env stopsopa
#
#   # no confirmation before the rewrite (selection is still interactive)
#   ai git "purge path" --force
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

FORCE="0"
SEARCH=""
SEARCH_GIVEN="0"
for ARG in "${@}"; do
  if [[ "${ARG}" == "--force" ]]; then
    FORCE="1"
  else
    SEARCH="${SEARCH:+${SEARCH} }${ARG}"
    SEARCH_GIVEN="1"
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

# ---- step 2: every path which ever existed in local branches and tags

# Prints lines "<FLAG><tab><path>", sorted by path, directories with / at the end
#   FLAG: HEAD - exists in the current commit, hist - only somewhere else in the history
function list_paths {
  git ls-tree -r -t -z HEAD | tr '\0' '\n' > "${TMP_DIR}/head"

  git rev-list --objects --branches --tags HEAD \
    | git cat-file --batch-check='%(objecttype) %(rest)' > "${TMP_DIR}/objects"

  awk '
    FNR == NR {
      # "<mode> <type> <hash><tab><path>"
      TAB = index($0, "\t")
      P = substr($0, TAB + 1)
      if ($2 == "tree") { P = P "/" }
      IN_HEAD[P] = 1
      next
    }
    $1 == "tree" || $1 == "blob" {
      # "<type> <path>", path is empty for the root directory
      P = substr($0, 6)
      if (P == "") { next }
      if ($1 == "tree") { P = P "/" }
      if (!(P in SEEN)) {
        SEEN[P] = 1
        print (P in IN_HEAD ? "HEAD" : "hist") "\t" P
      }
    }
  ' "${TMP_DIR}/head" "${TMP_DIR}/objects" | LC_ALL=C sort -t "$(printf '\t')" -k2
}

echo ""
echo "${GRAY}collecting paths from the history of local branches and tags ...${RESET}"

list_paths > "${TMP_DIR}/all"

ALL_COUNT="$(wc -l < "${TMP_DIR}/all" | tr -d ' ')"

if [[ "${ALL_COUNT}" == "0" ]]; then
  fail "no files found in the history"
fi

REFS_COUNT="$(git for-each-ref --format='%(refname)' refs/heads refs/tags | wc -l | tr -d ' ')"

cat <<EEE

${BOLD}Repository:${RESET} ${TOPLEVEL}
${BOLD}Scope:${RESET}      >${REFS_COUNT}< local branches + tags, >${ALL_COUNT}< files and directories ever committed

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

# ---- step 3, 4, 5: search + selection

SELECTED=()

# adds path to SELECTED when it is not there yet
function select_path {
  local ONE
  for ONE in "${SELECTED[@]}"; do
    if [[ "${ONE}" == "${1}" ]]; then
      return 0
    fi
  done
  SELECTED+=("${1}")
}

function print_selected {
  local ONE
  if [[ "${#SELECTED[@]}" == "0" ]]; then
    echo "  ${GRAY}nothing selected yet${RESET}"
    return 0
  fi
  for ONE in "${SELECTED[@]}"; do
    echo "  ${ONE}"
  done
}

while true; do
  if [[ "${SEARCH_GIVEN}" == "0" ]]; then
    read -r -p "Search phrase (part of the path, many words = all required, empty = everything): " SEARCH
  fi
  SEARCH_GIVEN="0"

  # every word of the phrase has to be in the path, case insensitive, no regular expressions
  SEARCH="${SEARCH}" awk -F '\t' '
    BEGIN { COUNT = split(tolower(ENVIRON["SEARCH"]), WORDS, /[ \t]+/) }
    {
      P = tolower($2)
      for (I = 1; I <= COUNT; I++) {
        if (WORDS[I] != "" && index(P, WORDS[I]) == 0) { next }
      }
      print
    }
  ' "${TMP_DIR}/all" > "${TMP_DIR}/matches"

  MATCH_PATHS=()
  UI_LABELS=()
  while IFS= read -r LINE; do
    if [[ -n "${LINE}" ]]; then
      MATCH_PATHS+=("${LINE#*$'\t'}")
      UI_LABELS+=("${LINE%%$'\t'*}  ${LINE#*$'\t'}")
    fi
  done < "${TMP_DIR}/matches"

  if [[ "${#MATCH_PATHS[@]}" == "0" ]]; then
    echo "${YELLOW}nothing found for >${SEARCH}<${RESET}"
  else
    UI_TITLE="Found ${#MATCH_PATHS[@]} for >${SEARCH}< - check what to remove from the history (HEAD = also deleted from disk)"
    UI_MODE="multi"
    UI_CURSOR="0"
    UI_ANCHOR=""
    if list_ui; then
      for I in "${!MATCH_PATHS[@]}"; do
        if [[ "${UI_CHECKED[${I}]}" == "1" ]]; then
          select_path "${MATCH_PATHS[${I}]}"
        fi
      done
    else
      echo "${GRAY}list aborted, nothing added${RESET}"
    fi
  fi

  cat <<EEE

${BOLD}Selected to remove from the history:${RESET}

$(print_selected)

EEE

  ANSWER=""
  while true; do
    if [[ "${#SELECTED[@]}" == "0" ]]; then
      read -r -p "[s] search again  [q] quit: " ANSWER
    else
      read -r -p "[s] search again (add more)  [c] continue  [q] quit: " ANSWER
    fi
    if [[ "${ANSWER}" == "q" || "${ANSWER}" == "s" ]]; then
      break
    fi
    if [[ "${ANSWER}" == "c" && "${#SELECTED[@]}" != "0" ]]; then
      break
    fi
  done

  if [[ "${ANSWER}" == "q" ]]; then
    echo "stopped, nothing changed"
    exit 0
  fi
  if [[ "${ANSWER}" == "c" ]]; then
    break
  fi
done

# ---- step 6: summary + confirmation

# paths are taken literally, characters like * ? [ : in names are not patterns
export GIT_LITERAL_PATHSPECS="1"

# list for git rm: separated with NUL, directories without / at the end
PATHSPEC_FILE="${TMP_DIR}/pathspec"
PATHS=()
ON_DISK=""
: > "${PATHSPEC_FILE}"
for ONE in "${SELECTED[@]}"; do
  PATHS+=("${ONE%/}")
  printf '%s\0' "${ONE%/}" >> "${PATHSPEC_FILE}"
  if git ls-files --error-unmatch -- "${ONE%/}" >/dev/null 2>&1; then
    ON_DISK+="    ${ONE}"$'\n'
  fi
done

COMMITS_BEFORE="$(git rev-list --count --branches --tags HEAD -- "${PATHS[@]}")"
STASHES="$(git stash list 2>/dev/null | wc -l | tr -d ' ')"

cat <<EEE

${BOLD}To remove from all commits of >${REFS_COUNT}< local branches + tags:${RESET}

$(print_selected)

  commits touching those paths: >${COMMITS_BEFORE}<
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
  echo "Rewrite the history?"

  # menu bash/prompt/radio.sh (4 levels up = root of the project): "no" is first = preselected,
  # it is also returned when there is nobody to ask. Esc = nothing returned, treated as "no" too
  ANSWER="$(/bin/bash "${_DIR}/../../../../bash/prompt/radio.sh" --list <(printf 'no: stop, nothing changes\nyes: rewrite the history\n') --preselected <(echo "no") || true)"

  if [[ "${ANSWER}" != "yes" ]]; then
    echo "stopped, nothing changed"
    exit 0
  fi
fi

# ---- step 7: rewrite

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

# ---- step 8: verification + what next

COMMITS_AFTER="$(git rev-list --count --branches --tags HEAD -- "${PATHS[@]}")"

echo ""

if [[ "${COMMITS_AFTER}" == "0" ]]; then
  echo "${GREEN}${BOLD}Done:${RESET} no commit of local branches / tags has selected paths anymore (before: ${COMMITS_BEFORE} commits)."
else
  echo "${RED}${BOLD}WARNING:${RESET} still >${COMMITS_AFTER}< commits of local branches / tags touch selected paths (before: ${COMMITS_BEFORE}) - check: git log --all --oneline -- <path>"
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
