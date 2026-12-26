#
# ./__linked (whole other repositories linked by "ai linkrepo") is ignored by vscode: search, file watchers, git scan.
# And by git itself: otherwise symlinks to other repositories would be committed.
#
#   CHECK: directory ./__linked doesn't exist (nothing to ignore, settings are not even read),
#          or .vscode/settings.json has everything from vscode_settings.rules.json
#          and "git check-ignore -q --no-index __linked" returns 0 and nothing from __linked is tracked
#   FIX:   1. no rule in git: menu (bash/prompt/radio.sh) with gitignore files used here
#             (bash/git/list-gitignores.sh), "/__linked/" is added at the end of the picked one. esc = skip
#             rule is there (also just added) but something from __linked is tracked: question, yes (default) =
#             "git rm -r --cached -- __linked". Files stay on the disk, removal is staged and left to be committed
#          2. adds to .vscode/settings.json what is missing in place (bash/node/json/jsonInPlace.ts, comments stay),
#             creates the file if needed
#
# - git part asks git, it doesn't read gitignore files: it doesn't matter in which of them the rule is.
#   Skipped when cwd is not a git repository
# - .gitignore of the root of the repository is on the menu also when it doesn't exist yet (it is created then)
# - without terminal menus return their first position: that .gitignore, and yes for untracking
# - --no-index on purpose: without it git says "not ignored" about tracked paths even when the rule matches,
#   which looked like a missing rule and the rule was added again and again
# - tracked files stay tracked no matter the rule, that is why they have to be removed from the index.
#   Never with -f: when git refuses its error is shown, the rest is still done and exit code is 1
# - commit with that removal deletes these links from the disk in other clones which pull it (ai linkrepo restores them)
# - "files.exclude" is not used on purpose: the directory has to stay visible in explorer
# - not covered: language server of TypeScript, add __linked to "exclude" of tsconfig.json by hand
# - forks of vscode (antigravity, cursor ...) read the same file
# Requires: node
#
# Called by ../status.sh, contract of scripts: ../DESING_STATUS.md
#   cd /any/project (its root)
#   /bin/bash /path/to/vscode_settings.sh --label   # prints "ERROR ..." or "CORRECT ...", changes nothing
#   /bin/bash /path/to/vscode_settings.sh           # fix, safe to repeat. Exit code 0 = done, 1 = error
#

GRAY=$'\033[38;5;244m'
RED=$'\033[31m'
GREEN=$'\033[32m'
YELLOW=$'\033[33m'
RESET=$'\033[0m'

_SHELL="$(ps -p $$ -o comm=)"; # bash || sh || zsh
_SHELL="$(basename ${_SHELL//-/})"
case ${_SHELL} in
  zsh)
    _DIR="$( cd "$( dirname "${(%):-%x}" )" && pwd -P )"
    ;;
  sh)
    _DIR="$( cd "$( dirname "${0}" )" && pwd -P )"
    ;;
  *)
    _DIR="$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd -P )"
    ;;
esac

# needed only to reach the tool: bash/node/json/jsonInPlace.ts
_ROOT="$(cd "${_DIR}/../../../../.." && pwd)"

# commit note, see pages/ai/PROMPT.md "Commit notes". Optional: never changes the result of this script
COMMITS_MANAGER="${_DIR}/git_auto_commit/commits_manager.sh"

# vscode terminal injects debugger bootloader through NODE_OPTIONS - not wanted here
export NODE_OPTIONS=

SUBJECT=".vscode/settings.json"

SETTINGS="$(pwd)/.vscode/settings.json"

TOOL="${_ROOT}/bash/node/json/jsonInPlace.ts"

LIST_GITIGNORES="${_ROOT}/bash/git/list-gitignores.sh"

RADIO="${_ROOT}/bash/prompt/radio.sh"

RULES="${_DIR}/vscode_settings.rules.json"

# sets REASON and PLAN (output of the tool), returns 0 = as expected, 1 = fix is needed, 2 = can't be checked
function check {

  local CODE

  PLAN=""

  if [[ ! -d "$(pwd)/__linked" ]]; then

    REASON="nothing to do, no directory ./__linked here to hide from vscode"

    return 0
  fi

  if ! command -v node > /dev/null 2>&1; then

    REASON="node is not installed"

    return 2
  fi

  PLAN="$(node "${TOOL}" check "${SETTINGS}" "${RULES}" 2>&1)"
  CODE="${?}"

  if [[ "${CODE}" = "0" ]]; then

    REASON="directory ./__linked is excluded from vscode search, file watchers and git scan"

    return 0
  fi

  # 10 = something to add, anything else = error
  if [[ "${CODE}" != "10" ]]; then

    REASON="can't be parsed or has unexpected type of a setting, pick to see"

    return 2
  fi

  if [[ -f "${SETTINGS}" ]]; then

    REASON="directory ./__linked is not excluded from vscode search, file watchers or git scan, pick to add rules"
  else

    REASON="doesn't exist, pick to create it with rules excluding ./__linked from vscode search, file watchers and git scan"
  fi

  return 1
}

# sets GIT_REASON (empty = git part doesn't apply here), returns 0 = as expected, 1 = no rule (fix is needed),
# 3 = rule is there but something from __linked is tracked already (no rule will help, it has to be untracked)
function check_git {

  GIT_REASON=""

  if [[ ! -d "$(pwd)/__linked" ]]; then

    return 0
  fi

  if ! git rev-parse --show-toplevel > /dev/null 2>&1; then

    return 0
  fi

  if ! git check-ignore -q --no-index __linked 2> /dev/null; then

    GIT_REASON="not ignored by git"

    return 1
  fi

  if [[ -n "$(git ls-files -- __linked 2> /dev/null | head -n 1)" ]]; then

    GIT_REASON="ignored by git but something from it is tracked already"

    return 3
  fi

  GIT_REASON="ignored by git"

  return 0
}

# rule can't help here: shows what is tracked, asks and removes it from the index (never from the disk)
# returns 0 = untracked or skipped by the user, 1 = git refused
function untrack_git {

  local ANSWER
  local OUTPUT

  cat <<EEE
${YELLOW}
__linked: ignored by git, but these are tracked already (rules don't apply to tracked files):

$(git ls-files -- __linked | head -n 20)

to untrack them (files stay on the disk, removal is staged, commit it yourself):
  git rm -r --cached -- __linked

other clones: these links disappear from the disk after pulling that commit, "ai linkrepo" restores them
${RESET}
untrack? (esc = skip)

EEE

  # not zero exit code = esc
  if ! ANSWER="$(/bin/bash "${RADIO}" --list <(printf '%s\n' "yes: untrack, files stay on the disk" "no: leave them tracked"))"; then

    ANSWER="no"
  fi

  if [[ "${ANSWER}" != "yes" ]]; then

    echo "__linked: skipped, still tracked by git"

    return 0
  fi

  if ! OUTPUT="$(git rm -r --cached -- __linked 2>&1)"; then

    cat <<EEE >&2
${RED}
${0} error: can't untrack __linked in $(pwd), git said:

${OUTPUT}
${RESET}
EEE

    return 1
  fi

  echo "${GREEN}__linked: untracked, removal is staged - commit it${RESET}"

  echo "chore(git): untrack __linked" | /bin/bash "${COMMITS_MANAGER}" add --if-changed __linked || true
}

# asks in which gitignore file the rule should land and adds it there
# returns 1 only when untracking (needed when something was committed before the rule) failed
function fix_git {

  local TOPLEVEL
  local LOCAL
  local LIST
  local PICKED
  local RULE

  TOPLEVEL="$(git rev-parse --show-toplevel)"

  LOCAL="${TOPLEVEL}/.gitignore"

  LIST="$(/bin/bash "${LIST_GITIGNORES}")"

  # has to be possible to pick also when it doesn't exist yet
  if ! grep -qxF -- "${LOCAL}" <<< "${LIST}"; then

    LIST="${LOCAL}"$'\n'"${LIST}"
  fi

  # not in the root of the repository: the rule is anchored, it needs the path from the root
  RULE="/$(git rev-parse --show-prefix)__linked/"

  cat <<EEE

directory ./__linked is not ignored by git
pick the file where the rule ${RULE} will be added (esc = skip):

EEE

  # PROMPT_DELIMITER="": paths are shown as they are, not split on colon. Not zero exit code = esc
  if ! PICKED="$(PROMPT_DELIMITER="" /bin/bash "${RADIO}" --list <(echo "${LIST}"))"; then

    echo "__linked: skipped, nothing added to any gitignore file"

    return 0
  fi

  # no new line at the end of the file: the rule would be glued to its last line
  if [[ -s "${PICKED}" && -n "$(tail -c 1 "${PICKED}")" ]]; then

    echo "" >> "${PICKED}" || fail "can't write PICKED=>${PICKED}<"
  fi

  echo "${RULE}" >> "${PICKED}" || fail "can't write PICKED=>${PICKED}<"

  echo "${GREEN}__linked: rule ${RULE} added to ${PICKED}${RESET}"

  if [[ "${PICKED}" = "${LOCAL}" ]]; then

    echo "chore(git): ignore __linked in .gitignore" | /bin/bash "${COMMITS_MANAGER}" add --if-changed "${PICKED}" || true
  fi

  check_git

  if [[ "${?}" = "3" ]]; then

    untrack_git

    return "${?}"
  fi

  return 0
}

# the menu of status.sh covers the output, so it has to wait until the output is read
function pause {

  if [[ -t 0 ]]; then

    printf '\n%s' "${GREEN}Press any key to continue...${RESET}"

    IFS= read -r -s -n 1

    echo ""
  fi
}

function fail {

  echo "${RED}${0} error: ${1}${RESET}" >&2

  pause

  exit 1
}

case "${1}" in
  --label)

    check
    CODE="${?}"

    check_git
    GIT_CODE="${?}"

    if [[ "${CODE}" = "0" && "${GIT_CODE}" = "0" ]]; then

      echo "CORRECT ${SUBJECT}: ${REASON}${GIT_REASON:+, and ${GIT_REASON}}"
    elif [[ "${CODE}" = "0" ]]; then

      if [[ "${GIT_CODE}" = "3" ]]; then

        echo "ERROR   ${SUBJECT}: is fine, but directory ./__linked is ${GIT_REASON}, pick to untrack"
      else

        echo "ERROR   ${SUBJECT}: is fine, but directory ./__linked is ${GIT_REASON}, pick to choose gitignore file for the rule"
      fi
    elif [[ "${GIT_CODE}" = "0" ]]; then

      echo "ERROR   ${SUBJECT}: ${REASON}"
    else

      echo "ERROR   ${SUBJECT}: ${REASON}; also ${GIT_REASON}"
    fi
    ;;
  "")

    # first: the rest might end with an error (settings which can't be parsed) and this part doesn't depend on it
    check_git
    GIT_CODE="${?}"

    GIT_FAILED=""

    if [[ "${GIT_CODE}" = "1" ]]; then

      fix_git || GIT_FAILED="1"

      echo ""
    elif [[ "${GIT_CODE}" = "3" ]]; then

      untrack_git || GIT_FAILED="1"

      echo ""
    fi

    check
    CODE="${?}"

    # warnings or error of the tool. Plan of changes (1) is skipped here: "write" below prints the same
    if [[ -n "${PLAN}" && "${CODE}" != "1" ]]; then

      cat <<EEE
${GRAY}
${PLAN}
${RESET}
EEE
    fi

    if [[ "${CODE}" = "2" ]]; then

      cat <<EEE
add by hand what is missing:

  "search.exclude": { "**/__linked": true },
  "files.watcherExclude": { "**/__linked/**": true },
  "git.repositoryScanIgnoredFolders": ["node_modules", "__linked"]

EEE

      fail "file is not modified, SETTINGS=>${SETTINGS}<"
    fi

    if [[ "${CODE}" = "1" ]]; then

      node "${TOOL}" write "${SETTINGS}" "${RULES}" || fail "can't write SETTINGS=>${SETTINGS}<"

      echo "${GREEN}${SUBJECT}: done${RESET}"

      echo "chore(vscode): ignore __linked in .vscode/settings.json" | /bin/bash "${COMMITS_MANAGER}" add --if-changed "${SETTINGS}" || true
    else

      echo "${GREEN}${SUBJECT}: nothing to do, ${REASON}${RESET}"
    fi

    pause

    # reported above, by untrack_git
    if [[ -n "${GIT_FAILED}" ]]; then

      exit 1
    fi
    ;;
  *)

    echo "${RED}${0} error: unknown argument \${1}=>${1}<, expected --label or nothing${RESET}" >&2

    exit 1
    ;;
esac
