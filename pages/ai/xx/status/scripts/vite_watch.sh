#
# ./__linked (whole other repositories linked by "ai linkrepo") is ignored by the watcher of vite dev server.
# The watcher follows symlinks, so without it it crawls all linked repositories: node at 140% of cpu,
# gigabytes of memory, every request waiting hundreds of ms.
#
# The same patch "ai linkrepo" proposes before its picker (pages/ai/xx/linkrepo/linkrepo_vite_patch.sh), here as
# a position of "ai status": visible also when the question of linkrepo was rejected, or when the config was created later.
# Analysis and writing is done by the same tool: pages/ai/xx/linkrepo/linkrepo_vite_patch.ts (design: linkrepo.md there)
#
#   CHECK: directory ./__linked doesn't exist (nothing to ignore),
#          or no vite config in current directory and its subdirectories,
#          or every config found has in server.watch.ignored: '**/__linked/**', '**/build/**', '**/cdn/**'
#   FIX:   1. prints the search (find), configs found and for each of them what is missing and where it will be added
#          2. one question for all of them (bash/prompt/radio.sh): no (default, also esc and without terminal) / yes
#          3. yes: adds what is missing to every config, in place (comments and formatting stay)
#
# - vite config: vite.config.js .mjs .ts .cjs .mts .cts, searched with find in current directory and all subdirectories.
#   Directories never entered: node_modules, .git, .venv, __linked (configs of linked repositories are not ours)
# - no "watch" (or no "server") in the config is ERROR too: vite watches also without it, with defaults which
#   don't ignore __linked. The missing level is added with everything below it
# - build and cdn (products of the build) are required together with __linked: the list is in REQUIRED of the tool
# - config which can't be patched (server from a variable, watch: null, ignored not an array, mergeConfig ...):
#   ERROR, picking prints the report and what to add by hand, the file is not modified, exit code 1.
#   Other configs are still fixed
# Requires: node
#
# Called by ../status.sh, contract of scripts: ../DESING_STATUS.md
#   cd /any/project (its root)
#   /bin/bash /path/to/vite_watch.sh --label   # prints "ERROR ..." or "CORRECT ...", changes nothing
#   /bin/bash /path/to/vite_watch.sh           # fix, safe to repeat. Exit code 0 = done or skipped, 1 = error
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

_PWD="$(pwd)"

# needed only to reach the menu: bash/prompt/radio.sh
_ROOT="$(cd "${_DIR}/../../../../.." && pwd)"

RADIO="${_ROOT}/bash/prompt/radio.sh"

# commit note, see pages/ai/PROMPT.md "Commit notes". Optional: never changes the result of this script
COMMITS_MANAGER="${_DIR}/git_auto_commit/commits_manager.sh"

# finds what is missing in the config and adds it in place
TOOL="${_DIR}/../../linkrepo/linkrepo_vite_patch.ts"

# vscode terminal injects debugger bootloader through NODE_OPTIONS - not wanted here
export NODE_OPTIONS=

SUBJECT="vite watcher"

# the search for vite configs, executed in current directory. Also printed (function searched), so one place
# the same search is in linkrepo_vite_patch.sh
FIND=(
  find .
  "(" -type d "(" -name "node_modules" -o -name ".git" -o -name ".venv" -o -name "__linked" ")" -prune ")"
  -o "(" -type f "("
    -name "vite.config.js" -o -name "vite.config.mjs" -o -name "vite.config.ts"
    -o -name "vite.config.cjs" -o -name "vite.config.mts" -o -name "vite.config.cts"
  ")" -print ")"
)

# sets REASON, FOUND (all configs), MISSING (configs to patch), BROKEN (configs which can't be patched):
# paths relative to current directory, one in each line
# returns 0 = as expected, 1 = fix is needed, 2 = can't be checked
function check {

  local NAME

  FOUND=""
  MISSING=""
  BROKEN=""

  if [[ ! -d "${_PWD}/__linked" ]]; then

    REASON="nothing to do, no directory ./__linked here to hide from vite"

    return 0
  fi

  FOUND="$(cd "${_PWD}" && "${FIND[@]}" 2> /dev/null | sed 's#^\./##' | sort)"

  if [[ -z "${FOUND}" ]]; then

    REASON="nothing to do, no vite config here (vite.config.js .mjs .ts .cjs .mts .cts, also in subdirectories)"

    return 0
  fi

  if ! command -v node > /dev/null 2>&1; then

    REASON="node is not installed"

    return 2
  fi

  while IFS= read -r NAME; do

    node "${TOOL}" check "${_PWD}/${NAME}" > /dev/null 2>&1

    # 0 = in place, 10 = something to add, anything else = shape of the config not supported
    case "${?}" in
      0)
        ;;
      10)
        MISSING="${MISSING}${MISSING:+$'\n'}${NAME}"
        ;;
      *)
        BROKEN="${BROKEN}${BROKEN:+$'\n'}${NAME}"
        ;;
    esac
  done <<< "${FOUND}"

  if [[ -n "${MISSING}" ]]; then

    REASON="__linked, build or cdn not ignored in $(short_list "${MISSING}"), pick to add"

    if [[ -n "${BROKEN}" ]]; then

      REASON="${REASON}; by hand: $(short_list "${BROKEN}")"
    fi

    return 1
  fi

  if [[ -n "${BROKEN}" ]]; then

    REASON="$(short_list "${BROKEN}") can't be patched automatically, pick to see what to add by hand"

    return 1
  fi

  REASON="__linked, build, cdn are ignored in $(short_list "${FOUND}")"

  return 0
}

# list of files (one in each line) -> one line for the label
function short_list {

  local COUNT

  COUNT="$(wc -l <<< "${1}" | tr -d ' ')"

  if [[ "${COUNT}" -gt "2" ]]; then

    echo "${COUNT} vite configs"
  else

    echo "${1//$'\n'/, }"
  fi
}

# prints how vite configs were searched and what was found (nothing when the search was not needed)
function searched {

  if [[ ! -d "${_PWD}/__linked" ]]; then

    return 0
  fi

  cat <<EEE
${GRAY}
vite configs searched in ${_PWD} with:

  $(printf '%q ' "${FIND[@]}")

found:

${FOUND:-nothing}
${RESET}
EEE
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

    if [[ "${CODE}" = "2" ]]; then

      fail "${REASON}, pwd=>$(pwd)<"
    fi

    searched

    if [[ "${CODE}" = "0" ]]; then

      echo "${GREEN}${SUBJECT}: ${REASON}${RESET}"

      pause

      exit 0
    fi

    FAILED=""

    if [[ -n "${MISSING}" ]]; then

      # everything is presented first: what was found in each config, what is missing and where it will be added
      while IFS= read -r NAME; do

        cat <<EEE
${NAME}:
${GRAY}
$(node "${TOOL}" check "${_PWD}/${NAME}" 2>&1)
${RESET}
EEE
      done <<< "${MISSING}"

      echo "patch what is listed above? (esc = no)"
      echo ""

      # "no" is first = default, also without terminal. Not zero exit code = esc
      if ! ANSWER="$(/bin/bash "${RADIO}" --list <(printf '%s\n' "no: nothing will be modified" "yes: add what is missing to: ${MISSING//$'\n'/, }"))"; then

        ANSWER="no"
      fi

      if [[ "${ANSWER}" != "yes" ]]; then

        echo "${SUBJECT}: skipped, nothing is modified"

        pause

        exit 0
      fi

      while IFS= read -r NAME; do

        if node "${TOOL}" write "${_PWD}/${NAME}"; then

          echo "${GREEN}${SUBJECT}: done ${NAME}${RESET}"

          echo "chore(vite): ignore __linked, build and cdn in watcher of dev server" | /bin/bash "${COMMITS_MANAGER}" add --if-changed "${_PWD}/${NAME}" || true
        else

          echo "${RED}${0} error: can't write CONFIG=>${_PWD}/${NAME}<${RESET}" >&2

          FAILED="1"
        fi

        echo ""
      done <<< "${MISSING}"
    fi

    if [[ -n "${BROKEN}" ]]; then

      while IFS= read -r NAME; do

        cat <<EEE
${YELLOW}
${NAME}: can't be patched automatically, file is not modified

$(node "${TOOL}" check "${_PWD}/${NAME}" 2>&1)
${RESET}
EEE
      done <<< "${BROKEN}"

      cat <<EEE
add by hand what is missing:

  server: {
    watch: {
      ignored: ['**/__linked/**', '**/build/**', '**/cdn/**'],
    },
  },

EEE

      FAILED="1"
    fi

    if [[ -n "${FAILED}" ]]; then

      fail "not everything was fixed, see above"
    fi

    pause
    ;;
  *)

    echo "${RED}${0} error: unknown argument \${1}=>${1}<, expected --label or nothing${RESET}" >&2

    exit 1
    ;;
esac
