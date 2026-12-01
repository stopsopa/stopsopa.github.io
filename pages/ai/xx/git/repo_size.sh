
#
# Read only: tells how big a GitHub repository is (size reported by GitHub API: GET /repos/{owner}/{repo}).
# The repository doesn't have to be mine and doesn't have to be cloned.
# Works on $(pwd) only for the option "this repository" - then the remote of the current branch is used.
#
# Steps:
#   1. which repository - argument or asked interactively:
#        [t] this repository (github remote of the repository in $(pwd))
#        [l] link to any GitHub repository
#   2. owner/repo is extracted from the link. Accepted forms:
#        https://github.com/owner/repo            https://github.com/owner/repo.git
#        https://github.com/owner/repo/tree/main  git@github.com:owner/repo.git
#        ssh://git@github.com/owner/repo.git      owner/repo
#   3. size is fetched: with gh cli when it is installed and authenticated (private repositories work too),
#      otherwise with curl without authentication (public repositories only, 60 requests per hour)
#   4. size is printed. For "this repository" also the size of local .git directory.
#
# Size from GitHub is approximate: size of git data on their disk (whole history, all branches),
# recalculated from time to time - not immediately after a push. Files of LFS are not counted.
#
# Usage:
#
#   # asked interactively
#   ai git "repo size"
#   /bin/bash /abs/path/to/pages/ai/xx/git/repo_size.sh
#
#   # this repository, no question
#   ai git "repo size" this
#
#   # any repository, no question
#   ai git "repo size" https://github.com/torvalds/linux
#   /bin/bash /abs/path/to/pages/ai/xx/git/repo_size.sh torvalds/linux
#
# Exit codes:
#   0 - size printed (or stopped by the user)
#   1 - error (not a GitHub link, repository not found or private without access, no remote, network)
#

# location of the script is not needed (no helper files) - only the directory it was called in
_PWD="$(pwd)"

GRAY=$'\033[38;5;244m'
GREEN=$'\033[32m'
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

if [[ "${#}" -gt 1 ]]; then
  fail "expected at most one argument (link to a repository or 'this'), given >${#}<"
fi

if [[ "${1}" == "--help" || "${1}" == "-h" ]]; then
  cat <<EEE

Tells how big a GitHub repository is (size reported by GitHub, approximate).

Usage:

  /bin/bash ${0} [this | <link to GitHub repository> | owner/repo]
  ai git "repo size" [this | <link to GitHub repository> | owner/repo]

  (no argument)   asked interactively: this repository / link
  this            GitHub remote of the repository in current directory
  <link>          https://github.com/owner/repo, git@github.com:owner/repo.git, owner/repo ...

EEE
  exit 0
fi

# ---- step 1: which repository

TARGET="${1}"

if [[ -z "${TARGET}" ]]; then
  cat <<EEE

${BOLD}Size of which repository?${RESET}

  [t] show size of this repository in github
  [l] provide link to a repository (doesn't have to be yours)
  [q] quit

EEE
  while true; do
    read -r -p "[t/l/q]: " ANSWER
    case "${ANSWER}" in
      t|T)
        TARGET="this"
        break
        ;;
      l|L)
        read -r -p "Paste link to the repository: " TARGET
        TARGET="${TARGET//[[:space:]]/}"
        if [[ -n "${TARGET}" && "${TARGET}" != "this" ]]; then
          break
        fi
        echo "link is empty"
        ;;
      q|Q)
        echo "stopped"
        exit 0
        ;;
      *)
        echo "unknown answer >${ANSWER}<"
        ;;
    esac
  done
fi

# "this": link is the url of the remote of the current branch (origin when the branch has no remote)
THIS="0"
LINK="${TARGET}"
if [[ "${TARGET}" == "this" ]]; then
  THIS="1"

  if ! git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
    fail "current directory is not inside of git working tree"
  fi

  REMOTE="$(git config "branch.$(git symbolic-ref --quiet --short HEAD).remote")"
  REMOTE="${REMOTE:-origin}"

  LINK="$(git remote get-url "${REMOTE}" 2>/dev/null)"

  if [[ -z "${LINK}" ]]; then
    fail "repository has no remote >${REMOTE}<"
  fi
fi

# ---- step 2: owner/repo from the link

SLUG="${LINK}"
if [[ "${SLUG}" == *github.com[:/]* ]]; then
  # everything up to "github.com:" or "github.com/" removed
  SLUG="${SLUG#*github.com[:/]}"
elif [[ "${SLUG}" == *://* || "${SLUG}" == *@* ]]; then
  fail "only GitHub repositories are supported, given >${LINK}<"
fi

# first two segments of the path, without .git, query string and anchor
SLUG="${SLUG%%[?#]*}"
OWNER="${SLUG%%/*}"
REPO="${SLUG#*/}"
REPO="${REPO%%/*}"
REPO="${REPO%.git}"

if [[ "${SLUG}" != */* || ! "${OWNER}" =~ ^[A-Za-z0-9_.-]+$ || ! "${REPO}" =~ ^[A-Za-z0-9_.-]+$ ]]; then
  fail "can't extract owner/repo from >${LINK}<"
fi

SLUG="${OWNER}/${REPO}"

# ---- step 3: size from GitHub API (in kilobytes)

if command -v gh >/dev/null 2>&1 && gh auth status >/dev/null 2>&1; then
  SOURCE="gh cli (authenticated)"
  SIZE_KB="$(gh api "repos/${SLUG}" --jq '.size' 2>&1)"
  if [[ "${?}" != "0" ]]; then
    cat <<EEE

${0} error: can't read repository >${SLUG}< from GitHub

  It doesn't exist, or it is private and account of gh cli has no access to it.

  output of gh:

${SIZE_KB}

EEE
    exit 1
  fi
else
  SOURCE="curl (not authenticated - public repositories only)"
  RESPONSE="$(curl -sS -H "Accept: application/vnd.github+json" "https://api.github.com/repos/${SLUG}" 2>&1)"
  # top level field of the json:   "size": 12345,
  SIZE_KB="$(echo "${RESPONSE}" | grep -m 1 -E '^  "size":' | tr -dc '0-9')"
  if [[ -z "${SIZE_KB}" ]]; then
    cat <<EEE

${0} error: can't read repository >${SLUG}< from GitHub

  It doesn't exist, it is private (then gh cli is needed: https://cli.github.com + gh auth login)
  or limit of not authenticated requests is used up.

  response:

${RESPONSE}

EEE
    exit 1
  fi
fi

if [[ ! "${SIZE_KB}" =~ ^[0-9]+$ ]]; then
  fail "unexpected size returned by GitHub >${SIZE_KB}< for >${SLUG}<"
fi

# ---- step 4: result

cat <<EEE

repository:     https://github.com/${SLUG}
size in GitHub: ${GREEN}${BOLD}$(human_size "${SIZE_KB}")${RESET} ${GRAY}(${SIZE_KB} KB, approximate, whole history, without LFS)${RESET}
source:         ${GRAY}${SOURCE}${RESET}
EEE

if [[ "${THIS}" == "1" ]]; then
  # du -sk: kilobytes, the same unit as GitHub. --git-common-dir: correct also inside of a worktree
  LOCAL_KB="$(du -sk "$(git rev-parse --git-common-dir)" 2>/dev/null | cut -f1)"
  if [[ "${LOCAL_KB}" =~ ^[0-9]+$ ]]; then
    echo "local .git:     ${BOLD}$(human_size "${LOCAL_KB}")${RESET} ${GRAY}(${LOCAL_KB} KB, this clone)${RESET}"
  fi
fi

echo ""
