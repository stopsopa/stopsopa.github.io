
#
# Appends a string (template picked from the list, e.g. Co-Authored-By trailer) at the end of commit messages
# of a range of commits of the current branch (git filter-branch).
# Works on the repository in current working directory ($(pwd)), script itself can live anywhere.
# Leaf of the "ai" menu tree (see pages/ai/PROMPT.md): found through the config dir, works on cwd.
#
# WARNING: it rewrites history - all rewritten commits get new hashes.
#   Force pushing it overrides history on the remote: other clones and open PRs based on old commits
#   will diverge, everybody has to re-clone or hard reset. Make sure nobody works on that branch.
#
# Steps:
#   1. validation: git repository, branch checked out, no uncommitted changes
#   2. strings to append: one or more picked with the fuzzy finder (bash/file/fuzzyMultiple.ts, Tab ticks a row)
#      from the templates - files of the directory git-coauthor-rewrite/ living next to this script
#      (one file = one string). Each picked string is handled separately: a commit gets only those
#      it doesn't contain yet, in the order of the list.
#   3. range of commits, picked interactively:
#        [h] paste two hashes (any order, both included)
#        [l] select both ends from the list of commits (lib/select_commits_from_list.sh)
#        [c] check individual commits on the list of commits (lib/select_commits_checkboxes.sh)
#        [a] all commits of the branch
#   4. plan: list of commits of the range (green - will get the string, gray - contains it already, skipped),
#      then question: continue?
#   5. rewrite. Only commits not containing the string are changed.
#   6. tags: every tag pointing to rewritten commit is moved to its new counterpart (the same place in history)
#      - locally automatically, for the remote only command is printed (force push of tags existing there)
#   Script never pushes anything, it only prints commands to run.
#
# Usage, from any directory inside of the git repository to change:
#
#   # everything asked interactively
#   ai git "coauthor rewrite"
#   /bin/bash /abs/path/to/pages/ai/xx/git/git-coauthor-rewrite.sh
#
# Each input can be also given directly, what is not given is asked interactively:
#
#   two hashes as arguments (any order) -> step 3 (asking for the range) is skipped
#   string on stdin (not empty)         -> step 2 (picking the template) is skipped
#   --force                             -> no confirmation (step 4 only prints the plan)
#
#   # range given: pick template + confirmation
#   ai git "coauthor rewrite" a374d0e3 f116f56c
#
#   # string given: asking for the range + confirmation
#   echo "Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>" | ai git "coauthor rewrite"
#
#   # fully automatic, no questions
#   cat <<EEE | /bin/bash /abs/path/to/pages/ai/xx/git/git-coauthor-rewrite.sh --force a374d0e3 f116f56c
#   Co-Authored-By: Claude Haiku 5.5 <noreply@anthropic.com>
#   EEE
#
# When the string comes from stdin, interactive questions are read from /dev/tty.
#
# New template: create a file in git-coauthor-rewrite/ next to this script, its whole content is the string.
#
# Why it is fast:
#   - ONE `git log` reads messages (+ info about trailers) of the whole range, deciding which commit
#     needs the string is done with bash builtins only (no process per commit)
#   - new messages are written to files before the rewrite - preview shows exactly what will be written,
#     and msg-filter of git filter-branch is just "file for this commit exists ? cat it : cat"
#   - linear history (no merges in the range): rewrite starts from the oldest commit which really changes,
#     not from the beginning of the range
#
# New lines: string is separated from the message with one empty line, unless message already ends with
#   trailers block and the string is a trailer too - then it is added directly under, to keep one block.
#
# After it finishes (the same commands are printed at the end):
#   git log                                              # check the result
#   git diff refs/original/refs/heads/<branch> HEAD      # should print nothing, files are not changed
#   git push --force-with-lease <remote> <branch>        # DANGER: overrides history on the remote
#   git push --force <remote> refs/tags/<tag> ...        # DANGER: moves tags on the remote
#   git reset --hard refs/original/refs/heads/<branch>   # undo (local branch only, before cleanup)
#   git for-each-ref --format='%(refname)' refs/original | xargs -n 1 git update-ref -d   # cleanup of backup
#
# Exit codes:
#   0 - history rewritten, or nothing to do, or stopped by the user (nothing changed), or --help
#   1 - any error (wrong arguments, not a git repository, uncommitted changes, empty string, filter-branch failed)
#
# Other: signatures of rewritten commits and annotated tags are lost.
#   Running it again with the same string changes nothing (commits containing it are skipped).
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

# _DIR / _ROOT are used only to reach helpers (templates, lib, fuzzy finder), the target of the work is always _PWD
_ROOT="$(cd "${_DIR}/../../../.." && pwd)"
FUZZY="${_ROOT}/bash/file/fuzzyMultiple.ts"
TEMPLATES_DIR="${_DIR}/git-coauthor-rewrite"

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

# Reads the string to append from file given in first argument into APPEND,
# removes leading and trailing empty lines and detects if the string is git trailer (APPEND_IS_TRAILER).
function load_append {
  # command substitution removes trailing new lines
  APPEND="$(cat "${1}")"

  while [[ "${APPEND}" == $'\n'* ]]; do
    APPEND="${APPEND#$'\n'}"
  done

  APPEND_IS_TRAILER=""
  if [[ -n "$(printf 'subject\n\n%s\n' "${APPEND}" | git interpret-trailers --parse 2>/dev/null)" ]]; then
    APPEND_IS_TRAILER="true"
  fi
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

# prints parents of the commit given in first argument (space separated, nothing for the root commit)
function parents_of {
  git rev-list --parents -n 1 "${1}" | cut -d' ' -f2- -s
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

Appends a string (template picked from the list) at the end of the message of each commit in a range
of current branch (rewrites history) and moves tags to the rewritten commits
(locally only - nothing is pushed, commands to push branch and tags are printed at the end).
Works on the git repository in current working directory.

Usage:

  /bin/bash ${0} [--force] [<hash> <hash>]
  ai git "coauthor rewrite" [--force] [<hash> <hash>]

  echo "string to append" | /bin/bash ${0} [--force] [<hash> <hash>]

Arguments:

  (no hashes)        range is asked interactively: paste two hashes / select range from the list /
                     check individual commits / all commits
  <hash> <hash>      both ends of the range (inclusive), any order, both in history of current branch
  --force            no confirmation
  --help, -h         this page
  stdin              not empty: string to append, picking of the template is skipped

Templates (one file = one string):

  ${TEMPLATES_DIR}

Notes:

  - before any change list of commits is shown with question: continue?
  - commits already containing the string are left untouched
  - string is separated from the message with one empty line, unless message already
    ends with trailers block and the string is a trailer too - then it joins that block
  - branch is not pushed, command to do it is printed at the end
  - previous state is kept in refs/original/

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
# validation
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

# git filter-branch has to be executed from the root of the working tree
_TOP="$(git rev-parse --show-toplevel)"
cd "${_TOP}" || fail "can't cd to >${_TOP}<"

TMP="$(mktemp -d)"
trap 'rm -rf "${TMP}"' EXIT

# ---------------------------------------------------------------------------------------------
# step 2: string to append - stdin (when not empty) or template picked with the fuzzy finder
# ---------------------------------------------------------------------------------------------

# stdin is not a terminal and it is not empty -> it is the string to append.
# After reading it stdin is switched to the terminal, so interactive questions still work.
#
# Strings to append end up in two parallel arrays:
#   APPENDS          the strings (stdin: one, templates: one per picked template, in the order of the list)
#   APPENDS_TRAILER  "true" when the string of the same index is a git trailer, otherwise empty
APPENDS=()
APPENDS_TRAILER=()
APPEND=""
if [[ ! -t 0 ]]; then
  cat > "${TMP}/append.txt"
  load_append "${TMP}/append.txt"
  if [[ -n "${APPEND}" ]]; then
    APPENDS+=("${APPEND}")
    APPENDS_TRAILER+=("${APPEND_IS_TRAILER}")
  fi
  if [[ -z "${APPEND}" || "${FORCE}" == "0" || "${#HASHES[@]}" == "0" ]]; then
    if ! (: </dev/tty) 2>/dev/null; then
      fail "no terminal available for interactive questions - provide two hashes, string on stdin and --force"
    fi
    exec </dev/tty
  fi
fi

if [[ "${#APPENDS[@]}" == "0" ]]; then
  if [[ ! -d "${TEMPLATES_DIR}" ]]; then
    fail "directory with templates not found >${TEMPLATES_DIR}<"
  fi
  if [[ ! -f "${FUZZY}" ]]; then
    fail "fuzzy finder not found >${FUZZY}<"
  fi
  if ! command -v node >/dev/null 2>&1; then
    fail "node is required to run >${FUZZY}<"
  fi

  echo "${BOLD}Pick templates to append${RESET} (type to search, Tab to tick one or more, enter to confirm, esc to abort)"

  # paths relative to the directory of templates, hidden files skipped.
  # Ticked lines come back, nothing when nothing was ticked or when aborted.
  # --list <(...): the list is not accepted through stdin, stdin of the picker has to stay a terminal.
  # PROMPT_DELIMITER="": whole line is the value (no "value:comment" splitting)
  TEMPLATES="$(PROMPT_DELIMITER="" NODE_OPTIONS= node "${FUZZY}" --list <(cd "${TEMPLATES_DIR}" && find . -type f ! -name '.*' | sed 's#^\./##' | sort))"

  if [[ -z "${TEMPLATES}" ]]; then
    echo "stopped, no template picked, nothing changed"
    exit 0
  fi

  while IFS= read -r TEMPLATE; do
    if [[ -n "${TEMPLATE}" ]]; then
      echo "  ${TEMPLATE}"

      load_append "${TEMPLATES_DIR}/${TEMPLATE}"

      if [[ -z "${APPEND}" ]]; then
        fail "template is empty >${TEMPLATES_DIR}/${TEMPLATE}<"
      fi

      APPENDS+=("${APPEND}")
      APPENDS_TRAILER+=("${APPEND_IS_TRAILER}")
    fi
  done <<< "${TEMPLATES}"
fi

# ---------------------------------------------------------------------------------------------
# step 3: range of commits - arguments, pasted hashes, selected from the list or all
# ---------------------------------------------------------------------------------------------

# empty HASH_A + HASH_B means: all commits of the branch
HASH_A=""
HASH_B=""
# not empty PICKED means: only these individual commits (checked on the list, newest first)
PICKED=()
if [[ "${#HASHES[@]}" == "2" ]]; then
  HASH_A="$(git rev-parse --verify --quiet "${HASHES[0]}^{commit}")"
  HASH_B="$(git rev-parse --verify --quiet "${HASHES[1]}^{commit}")"
  if [[ -z "${HASH_A}" || -z "${HASH_B}" ]]; then
    fail "argument is not a commit, first >${HASHES[0]}< second >${HASHES[1]}<"
  fi
else
  cat <<EEE

${BOLD}Which commits should get the string?${RESET}

  [h] paste two hashes (any order, both included)
  [l] select both ends of the range from the list of commits
  [c] check individual commits on the list of commits
  [a] all commits of branch >${BRANCH}<
  [q] quit

EEE
  while true; do
    read -r -p "[h/l/c/a/q]: " MODE
    case "${MODE}" in
      h|H)
        HASH_A="$(ask_hash "Paste first hash: ")"
        HASH_B="$(ask_hash "Paste second hash: ")"
        break
        ;;
      l|L)
        SELECTED="$(/bin/bash "${_DIR}/lib/select_commits_from_list.sh")"
        if [[ -z "${SELECTED}" ]]; then
          echo "stopped, no range selected, nothing changed"
          exit 0
        fi
        read -r HASH_A HASH_B <<< "${SELECTED}"
        break
        ;;
      c|C)
        while IFS= read -r LINE; do
          if [[ -n "${LINE}" ]]; then
            PICKED+=("${LINE}")
          fi
        done <<< "$(/bin/bash "${_DIR}/lib/select_commits_checkboxes.sh")"
        if [[ "${#PICKED[@]}" == "0" ]]; then
          echo "stopped, no commits checked, nothing changed"
          exit 0
        fi
        break
        ;;
      a|A)
        break
        ;;
      q|Q)
        echo "stopped, nothing changed"
        exit 0
        ;;
      *)
        echo "unknown answer >${MODE}<"
        ;;
    esac
  done
fi

# empty OLDER means: no lower limit, entire history of the branch
OLDER=""
NEWER="${HEAD_HASH}"
RANGE="entire history of the branch"
if [[ "${#PICKED[@]}" -gt 0 ]]; then
  RANGE="${#PICKED[@]} commits checked individually"
fi
if [[ -n "${HASH_A}" ]]; then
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
  if ! git merge-base --is-ancestor "${NEWER}" "${HEAD_HASH}"; then
    fail "commit >${NEWER}< is not in the history of current branch >${BRANCH}<"
  fi
  RANGE="${OLDER} .. ${NEWER} (inclusive)"
fi

# everything reachable from parents of OLDER is outside of the range (no OLDER: nothing excluded)
RANGE_NEG=()
if [[ -n "${OLDER}" ]]; then
  for PARENT in $(parents_of "${OLDER}"); do
    RANGE_NEG+=("^${PARENT}")
  done
fi

# ---------------------------------------------------------------------------------------------
# what will be touched: one git log for the whole range, the rest with bash builtins only
# ---------------------------------------------------------------------------------------------

mkdir "${TMP}/msg"

# One record per commit (NUL separated, newest first, parents always after children):
#   line 1: hash
#   line 2: trailers of the message in one line (empty: message doesn't end with trailers block)
#   rest:   raw message
#
# Individually checked commits: only they are read (--no-walk), in the order they were given (newest first).
LOG_ARGS=(--topo-order "${NEWER}" "${RANGE_NEG[@]}")
if [[ "${#PICKED[@]}" -gt 0 ]]; then
  LOG_ARGS=(--no-walk=unsorted "${PICKED[@]}")
fi

git log -z --format='%H%n%(trailers:only=true,unfold=true,separator=%x2C)%n%B' \
  "${LOG_ARGS[@]}" > "${TMP}/log.bin"

# For every commit not containing the string its new message is written to ${TMP}/msg/<hash>
# (existence of that file = commit will be changed), list for the confirmation page goes to ${TMP}/plan.txt
TOTAL="0"
CHANGED="0"
OLDEST_CHANGED=""
NEWEST_CHANGED=""
while IFS= read -r -d '' REC || [[ -n "${REC}" ]]; do
  HASH="${REC%%$'\n'*}"
  REST="${REC#*$'\n'}"
  TRAILERS="${REST%%$'\n'*}"
  MSG="${REST#*$'\n'}"

  while [[ "${MSG}" == $'\n'* ]]; do
    MSG="${MSG#$'\n'}"
  done
  while [[ "${MSG}" == *$'\n' ]]; do
    MSG="${MSG%$'\n'}"
  done

  TOTAL="$((TOTAL + 1))"
  LABEL="${HASH:0:8} ${MSG%%$'\n'*}"

  # Every string the message doesn't contain yet is added, one after another.
  # TAIL_IS_TRAILERS: what the message ends with at the moment - decides about the separator (see "New lines").
  NEW_MSG="${MSG}"
  ADDED="0"
  TAIL_IS_TRAILERS="${TRAILERS}"
  for I in "${!APPENDS[@]}"; do
    if [[ "${MSG}" != *"${APPENDS[${I}]}"* ]]; then
      SEP=$'\n\n'
      if [[ -z "${NEW_MSG}" ]]; then
        SEP=""
      elif [[ -n "${APPENDS_TRAILER[${I}]}" && -n "${TAIL_IS_TRAILERS}" ]]; then
        SEP=$'\n'
      fi
      NEW_MSG="${NEW_MSG}${SEP}${APPENDS[${I}]}"
      TAIL_IS_TRAILERS="${APPENDS_TRAILER[${I}]}"
      ADDED="$((ADDED + 1))"
    fi
  done

  if [[ "${ADDED}" == "0" ]]; then
    printf '%s\n' "${GRAY}    ${LABEL}  (contains it already)${RESET}"
  else
    printf '%s\n' "${NEW_MSG}" > "${TMP}/msg/${HASH}"
    printf '%s\n' "${GREEN}  + ${LABEL}${RESET}${GRAY}  (${ADDED} of ${#APPENDS[@]} added)${RESET}"
    CHANGED="$((CHANGED + 1))"
    OLDEST_CHANGED="${HASH}"
    if [[ -z "${NEWEST_CHANGED}" ]]; then
      NEWEST_CHANGED="${HASH}"
    fi
  fi
done < "${TMP}/log.bin" > "${TMP}/plan.txt"

# Where the rewrite starts: beginning of the range, but when the range is linear (no merges)
# it is safe to start later - from the oldest commit which really changes.
REWRITE_FROM="${OLDER}"
if [[ -n "${OLDEST_CHANGED}" && "$(git rev-list --min-parents=2 --count "${NEWER}" "${RANGE_NEG[@]}")" == "0" ]]; then
  REWRITE_FROM="${OLDEST_CHANGED}"
fi

# everything reachable from parents of REWRITE_FROM stays untouched (no REWRITE_FROM: entire history)
NEG=()
if [[ -n "${REWRITE_FROM}" ]]; then
  for PARENT in $(parents_of "${REWRITE_FROM}"); do
    NEG+=("^${PARENT}")
  done
fi

# tags pointing to commits which will be rewritten
TAG_REFS=()
while IFS= read -r LINE; do
  if [[ -n "${LINE}" ]]; then
    TAG_REFS+=("refs/tags/${LINE}")
  fi
done <<< "$(if [[ -n "${REWRITE_FROM}" ]]; then git tag --contains "${REWRITE_FROM}"; else git tag; fi)"

# ---------------------------------------------------------------------------------------------
# step 4: plan + confirmation
# ---------------------------------------------------------------------------------------------

for I in "${!APPENDS[@]}"; do
  cat <<EEE

${BOLD}String to append ($((I + 1)) of ${#APPENDS[@]}):${RESET}
${GRAY}--------------------------------------------------${RESET}
${YELLOW}${APPENDS[${I}]}${RESET}
${GRAY}--------------------------------------------------${RESET}
EEE
done

cat <<EEE

${BOLD}Commits of the range:${RESET}  ${GREEN}+ will get missing strings${RESET}   ${GRAY}skipped${RESET}

EEE

cat "${TMP}/plan.txt"

if [[ "${CHANGED}" == "0" ]]; then
  cat <<EEE

${YELLOW}all >${TOTAL}< commits of the range contain the string already, nothing to do${RESET}

EEE
  exit 0
fi

cat <<EEE

${BOLD}Example of new message (commit ${NEWEST_CHANGED:0:8}):${RESET}
${GRAY}--------------------------------------------------${RESET}
$(cat "${TMP}/msg/${NEWEST_CHANGED}")
${GRAY}--------------------------------------------------${RESET}

directory:        ${_TOP}
branch:           ${BRANCH}
range:            ${RANGE}
commits in range: ${TOTAL}
to change:        ${CHANGED} ${GRAY}(the rest contains the string already)${RESET}
tags to move:     ${#TAG_REFS[@]} ${GRAY}${TAG_REFS[*]#refs/tags/}${RESET}
${YELLOW}
  This modifies history: changed commits and all commits after them get new hashes.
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
# step 5: rewrite
# ---------------------------------------------------------------------------------------------

git for-each-ref --format='%(refname) %(objectname)' refs/tags > "${TMP}/tags_before.txt"

export FILTER_BRANCH_SQUELCH_WARNING="1"
export COAUTHOR_MSG_DIR="${TMP}/msg"

# msg-filter is evaluated by git filter-branch for every rewritten commit (not expanded here - single quotes):
# commit with prepared new message gets it, the rest keeps the message as is
if ! git filter-branch -f \
  --msg-filter 'if [ -f "${COAUTHOR_MSG_DIR}/${GIT_COMMIT}" ]; then cat "${COAUTHOR_MSG_DIR}/${GIT_COMMIT}"; else cat; fi' \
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

messages changed:   ${CHANGED}
tags moved locally: ${#MOVED[@]} ${GRAY}${MOVED[*]#refs/tags/}${RESET}

What next:

  # check the result
  git log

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
