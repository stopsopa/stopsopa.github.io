#
# Patch for vite: optional step executed by pages/ai/xx/linkrepo/linkrepo.sh (ai linkrepo) just before the picker,
# right after linkrepo_gitignore_patch.sh. It runs always, whatever terminal is used.
# Makes sure every vite config found in CURRENT DIRECTORY (directory where "ai linkrepo" was called)
# and in its subdirectories has:
#
#   server: { watch: { ignored: ['**/__linked/**', '**/build/**', '**/cdn/**'] } }
#
# Why: ./__linked holds symlinks to whole other repositories (which link further ones). Watcher of vite dev server
# follows symlinks, so without this it crawls all of them (node at 140% of cpu, gigabytes of memory, every request
# waiting hundreds of ms). build/ and cdn/ are products of the build. Whole design: pages/ai/xx/linkrepo/linkrepo.md
#
# PRESENCE OF THIS FILE IS THE SWITCH (the same as for linkrepo_gitignore_patch.sh):
#   file exists next to linkrepo.sh  -> linkrepo.sh runs it, waits until it exits, then continues to the picker
#   file renamed / moved / deleted   -> linkrepo.sh continues like nothing happened
#
# Detection of vite: only by name of the config file (package.json is not inspected), searched with find
# in current directory and all its subdirectories (monorepo, config in a subproject):
#   vite.config.js  vite.config.mjs  vite.config.ts  vite.config.cjs  vite.config.mts  vite.config.cts
# Directories never entered: node_modules, .git, .venv, __linked (configs of linked repositories are not ours).
# Symlinks are not followed. Every config found is checked (also when there are few in one directory).
#
#   find . \( -type d \( -name 'node_modules' -o -name '.git' -o -name '.venv' -o -name '__linked' \) -prune \) \
#     -o \( -type f \( -name 'vite.config.js' -o -name 'vite.config.mjs' ... \) -print \)
#
# Steps:
#   1. no config file found  -> gray message (names looked for, directories skipped), exit 0, no questions
#   2. for every config found: node linkrepo_vite_patch.ts check [file] (next to this file, it finds what is
#      missing in server.watch.ignored and where to add it - the config is code, so own scanner, no library)
#   3. nothing missing       -> one gray line, no questions (this is the case for every next run)
#   4. something missing     -> presented: file found + how it was detected, what was found / not found
#                               (server, server.watch, server.watch.ignored and its elements), what will be added
#                               and where. Then question (no is default): yes = written, anything else = skipped
#   5. error (shape of the config not supported: server from variable, watch: null, ignored not an array ...)
#                            -> message + what to add by hand, waits for any key. File is not modified
#
# Exit code:
#   0 - no vite config or everything is in place (was already or just added)
#   1 - skipped by the user or error (ignored by linkrepo.sh - it continues anyway)
#
# Usage:
#   cd /any/project/directory
#   /bin/bash /path/to/pages/ai/xx/linkrepo/linkrepo_vite_patch.sh
#
#   ai linkrepo      # called automatically before the picker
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

_ROOT="$(cd "${_DIR}/../../../.." && pwd)"

# commit note, see pages/ai/PROMPT.md "Commit notes". Optional: never changes the result of this script
COMMITS_MANAGER="${_DIR}/../status/scripts/git_auto_commit/commits_manager.sh"

# vscode terminal injects debugger bootloader through NODE_OPTIONS - not wanted here
export NODE_OPTIONS=

if ! command -v node >/dev/null 2>&1; then

  echo "${0} error: node is not installed"

  exit 1
fi

# finds what is missing in the config and adds it in place (keeps comments and formatting)
TOOL="${_DIR}/linkrepo_vite_patch.ts"

# all names of config file vite accepts (only for messages, the same list is in find below)
NAMES="vite.config.js vite.config.mjs vite.config.ts vite.config.cjs vite.config.mts vite.config.cts"

# directories never entered by the search
PRUNED="node_modules .git .venv __linked"

# paths relative to current directory (./ stripped), one per line, sorted to have stable order of questions
FOUND="$(
  cd "${_PWD}" && find . \
    \( -type d \( -name 'node_modules' -o -name '.git' -o -name '.venv' -o -name '__linked' \) -prune \) \
    -o \( -type f \( \
      -name 'vite.config.js' -o -name 'vite.config.mjs' -o -name 'vite.config.ts' \
      -o -name 'vite.config.cjs' -o -name 'vite.config.mts' -o -name 'vite.config.cts' \
    \) -print \) 2>/dev/null | sed 's#^\./##' | sort
)"

if [[ -z "${FOUND}" ]]; then

  cat <<EEE
${GRAY}vite: no config in ${_PWD} and its subdirectories - nothing to patch
      (looked for: ${NAMES}, skipped directories: ${PRUNED})${RESET}
EEE

  exit 0
fi

STATUS="0"

# the list goes through file descriptor 3 (not stdin) on purpose:
# stdin has to stay the terminal for the questions inside of the loop
while IFS= read -r NAME <&3; do

  if [[ -z "${NAME}" ]]; then

    continue
  fi

  CONFIG="${_PWD}/${NAME}"

  REPORT="$(node "${TOOL}" check "${CONFIG}" 2>&1)"

  CODE="${?}"

  if [[ "${CODE}" == "0" ]]; then

    echo "${GRAY}vite: __linked, build, cdn are ignored by the watcher already in ${CONFIG}${RESET}"

    continue
  fi

  if [[ "${CODE}" != "10" ]]; then

    cat <<EEE
${RED}
${0} error: can't patch CONFIG=>${CONFIG}< - file is not modified

${REPORT}
${RESET}
add by hand what is missing:

  server: {
    watch: {
      ignored: ['**/__linked/**', '**/build/**', '**/cdn/**'],
    },
  },

EEE

    printf '%s' "press any key to continue..."

    read -r -n 1 -s

    echo ""

    STATUS="1"

    continue
  fi

  cat <<EEE
${YELLOW}
vite detected: ${CONFIG}
  how: find in ${_PWD} (with subdirectories) for files named like vite config
  looked for: ${NAMES}
  skipped directories: ${PRUNED}
  all found:
${FOUND}

watcher of vite dev server should ignore: '**/__linked/**', '**/build/**', '**/cdn/**'
(it follows symlinks of __linked to other repositories: high cpu, gigabytes of memory, slow requests)

${REPORT}
${RESET}
EEE

  echo "apply?"

  # menu (bash/prompt/radio.sh): "no" is first = default, esc = nothing returned = no
  ANSWER="$(/bin/bash "${_ROOT}/bash/prompt/radio.sh" --list <(printf '%s\n' "no: ${CONFIG} will not be modified" "yes: add what is listed above"))"

  if [[ "${ANSWER}" != "yes" ]]; then

    echo "${0} error: rejected - ${CONFIG} is not modified"

    STATUS="1"

    continue
  fi

  if node "${TOOL}" write "${CONFIG}"; then

    echo "${GREEN}vite: done ${CONFIG}${RESET}"

    echo "chore(vite): ignore __linked, build and cdn in watcher of dev server" | /bin/bash "${COMMITS_MANAGER}" add --if-changed "${CONFIG}" || true
  else

    echo "${RED}${0} error: can't write CONFIG=>${CONFIG}<${RESET}"

    STATUS="1"
  fi
done 3<<< "${FOUND}"

exit "${STATUS}"
