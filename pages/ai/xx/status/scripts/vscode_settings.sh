#
# ./__linked (whole other repositories linked by "ai linkrepo") is ignored by vscode: search, file watchers, git scan.
#
#   CHECK: directory ./__linked doesn't exist (nothing to ignore, settings are not even read),
#          or .vscode/settings.json has everything from vscode_settings.rules.json
#   FIX:   adds what is missing in place (bash/node/json/jsonInPlace.ts, comments stay), creates the file if needed
#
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
APPEND_COMMIT="${_DIR}/git_auto_commit/append_commit.sh"

# vscode terminal injects debugger bootloader through NODE_OPTIONS - not wanted here
export NODE_OPTIONS=

SUBJECT=".vscode/settings.json"

SETTINGS="$(pwd)/.vscode/settings.json"

TOOL="${_ROOT}/bash/node/json/jsonInPlace.ts"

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

    if check; then

      echo "CORRECT ${SUBJECT}: ${REASON}"
    else

      echo "ERROR   ${SUBJECT}: ${REASON}"
    fi
    ;;
  "")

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

      echo "chore(vscode): ignore __linked in .vscode/settings.json" | /bin/bash "${APPEND_COMMIT}" --if-changed "${SETTINGS}" || true
    else

      echo "${GREEN}${SUBJECT}: nothing to do, ${REASON}${RESET}"
    fi

    pause
    ;;
  *)

    echo "${RED}${0} error: unknown argument \${1}=>${1}<, expected --label or nothing${RESET}" >&2

    exit 1
    ;;
esac
