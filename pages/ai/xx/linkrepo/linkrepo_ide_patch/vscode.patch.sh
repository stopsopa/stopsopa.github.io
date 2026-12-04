#
# Patch for Visual Studio Code: makes vscode ignore ./__linked (directory with repositories linked by "ai linkrepo")
# for everything heavy, but keeps it visible and explorable in explorer (left panel).
# Executed by ../linkrepo_ide_patch.sh (IDE detector) when vscode is detected. Design: ../linkrepo.md
#
# Works on .vscode/settings.json of CURRENT DIRECTORY (directory where "ai linkrepo" was called):
#   "search.exclude":                   { "**/__linked": true }       search + quick open (Cmd+P)
#   "files.watcherExclude":             { "**/__linked/**": true }    file watchers
#   "git.repositoryScanIgnoredFolders": ["node_modules", "__linked"]  linked repos not listed in Source Control
#   "files.exclude" is NOT used on purpose - it would hide the directory in explorer.
#
# Steps:
#   0. /bin/bash add_to_gitignore.sh (next to this file): makes sure __linked is ignored by git,
#      has own question when something has to be added. Its result doesn't stop this script
#   1. check what is missing - settings.json is json with comments, so it is edited with universal tool
#      bash/node/json/jsonInPlace.ts (adds only missing pieces, comments and formatting stay untouched)
#      what to add is defined in vscode.patch.rules.json (next to this file)
#   2. nothing missing     -> one gray line, no questions (this is the case for every next run)
#   3. something missing   -> list of what will be added (or that file will be created) + question [y/N]
#                             y = written, anything else = skipped
#   4. error (file can't be parsed, key with unexpected type) -> message + rules to add by hand,
#                             waits for any key. File is not modified
#
# Exit code:
#   0 - rules are in place (were already or just added)
#   1 - skipped by the user or error (ignored by linkrepo.sh - it continues anyway)
#
# Usage:
#   cd /any/project/directory
#   /bin/bash /path/to/pages/ai/xx/linkrepo/linkrepo_ide_patch/vscode.patch.sh
#
# Requires: node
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

_ROOT="$(cd "${_DIR}/../../../../.." && pwd)"

# vscode terminal injects debugger bootloader through NODE_OPTIONS - not wanted here
export NODE_OPTIONS=

SETTINGS="${_PWD}/.vscode/settings.json"

# universal tool editing json in place (keeps comments) + what we want to have in settings.json
TOOL="${_ROOT}/bash/node/json/jsonInPlace.ts"

RULES="${_DIR}/vscode.patch.rules.json"

# shared step of all IDE patches, whatever happens there we continue with settings.json
/bin/bash "${_DIR}/add_to_gitignore.sh"

PLAN="$(node "${TOOL}" check "${SETTINGS}" "${RULES}" 2>&1)"

CODE="${?}"

if [[ "${CODE}" == "0" ]]; then

  if [[ -n "${PLAN}" ]]; then

    echo "${YELLOW}${PLAN}${RESET}"
  fi

  echo "${GRAY}vscode: __linked is ignored already in ${SETTINGS}${RESET}"

  exit 0
fi

if [[ "${CODE}" != "10" ]]; then

  cat <<EEE
${RED}
${0} error: can't patch SETTINGS=>${SETTINGS}< - file is not modified

${PLAN}
${RESET}
add by hand what is missing:

  "search.exclude": { "**/__linked": true },
  "files.watcherExclude": { "**/__linked/**": true },
  "git.repositoryScanIgnoredFolders": ["node_modules", "__linked"]

EEE

  printf '%s' "press any key to continue..."

  read -r -n 1 -s

  echo ""

  exit 1
fi

cat <<EEE
${YELLOW}
vscode detected: __linked should be ignored by search, file watchers and git scan
(it stays visible in explorer)

${PLAN}
${RESET}
EEE

echo "apply?"

# menu (bash/prompt/radio.sh): "no" is first = default, esc = nothing returned = no
ANSWER="$(/bin/bash "${_ROOT}/bash/prompt/radio.sh" --list <(printf '%s\n' "no: ${SETTINGS} will not be modified" "yes: add what is listed above"))"

if [[ "${ANSWER}" != "yes" ]]; then

  echo "${0} error: rejected - ${SETTINGS} is not modified"

  exit 1
fi

if node "${TOOL}" write "${SETTINGS}" "${RULES}"; then

  echo "${GREEN}vscode: done${RESET}"
else

  echo "${RED}${0} error: can't write SETTINGS=>${SETTINGS}<${RESET}"

  exit 1
fi
