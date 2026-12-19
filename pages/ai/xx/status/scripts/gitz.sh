#
# gitz (https://github.com/stopsopa/gitz, files encrypted in git) is set up in this clone. The setup doesn't come
# with a clone and without it "git add" silently stores files listed in gitz.sh as plain text.
#
#   CHECK: exit code of "gitz status", only when gitz.sh is in the root of the repository
#   FIX:   "gitz init", then prints "gitz status"
#
# - repository without gitz.sh in its root = CORRECT (gitz is optional, not every repository needs it),
#   picking it still runs "gitz init" which creates that file
# - not everything is fixed by "gitz init" (key not in ssh-agent, file stored plain already): stays ERROR
# - fix git_0_hooks_path.sh first: removing core.hooksPath changes the directory where hooks of gitz have to be
# - not to be confused with gitz.sh in root of repositories, that one is the list of files
#
# Called by ../status.sh, contract of scripts: ../DESING_STATUS.md
#   cd /any/git/repository
#   /bin/bash /path/to/gitz.sh --label   # prints "ERROR ..." or "CORRECT ...", changes nothing
#   /bin/bash /path/to/gitz.sh           # fix, safe to repeat. Exit code 0 = done, 1 = error
#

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

# commit note, see pages/ai/PROMPT.md "Commit notes". Optional: never changes the result of this script
COMMITS_MANAGER="${_DIR}/git_auto_commit/commits_manager.sh"

RED=$'\033[31m'
GREEN=$'\033[32m'
RESET=$'\033[0m'

# sets REASON and USED (not empty = gitz.sh is present), returns 0 = as expected, 1 = fix is needed, 2 = can't be checked
function check {

  local OUTPUT
  local FAILED
  local TOPLEVEL
  local CODE

  USED=""

  TOPLEVEL="$(git rev-parse --show-toplevel 2> /dev/null)"

  if [[ -z "${TOPLEVEL}" ]]; then

    REASON="not a git repository"

    return 2
  fi

  # before the test of PATH: repository which doesn't use gitz is fine also on a machine without gitz
  if [[ ! -f "${TOPLEVEL}/gitz.sh" ]]; then

    REASON="not used here (no gitz.sh), pick to run 'gitz init' which creates it"

    return 0
  fi

  USED="1"

  if ! command -v gitz > /dev/null 2>&1; then

    REASON="gitz.sh is present but gitz is not installed (not in PATH)"

    return 2
  fi

  # GITZ_CHECK_RESTART=false: skips slow test of the Keychain, it never changes the exit code
  OUTPUT="$(GITZ_CHECK_RESTART=false gitz status 2>&1 < /dev/null)"
  CODE="${?}"

  if [[ "${CODE}" = "0" ]]; then

    REASON="set up"

    return 0
  fi

  # "FAIL filters: not set up ..." -> "filters", joined with ", "
  FAILED="$(sed -n 's/^FAIL \([^:]*\):.*$/\1/p' <<< "${OUTPUT}")"
  FAILED="${FAILED//$'\n'/, }"

  # no FAIL line: the problem is in one of listed files
  REASON="gitz.sh is present but 'gitz status' exit ${CODE} (fails: ${FAILED:-listed files}), pick to run 'gitz init'"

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

      echo "CORRECT gitz: ${REASON}"
    else

      echo "ERROR   gitz: ${REASON}"
    fi
    ;;
  "")

    check
    CODE="${?}"

    if [[ "${CODE}" = "2" ]]; then

      fail "${REASON}, pwd=>$(pwd)<"
    fi

    # no gitz.sh is CORRECT (code 0), but picking it means: start to use gitz here
    if [[ "${CODE}" = "1" || -z "${USED}" ]]; then

      command -v gitz > /dev/null 2>&1 || fail "gitz is not installed (not in PATH)"

      gitz init || fail "'gitz init' failed, pwd=>$(pwd)<"

      echo "chore(gitz): set up gitz.sh" | /bin/bash "${COMMITS_MANAGER}" add --if-changed "$(git rev-parse --show-toplevel)/gitz.sh" || true

      echo ""
    fi

    gitz status || fail "'gitz status' still reports problems, see above"

    pause
    ;;
  *)

    echo "${RED}${0} error: unknown argument \${1}=>${1}<, expected --label or nothing${RESET}" >&2

    exit 1
    ;;
esac
