#
# Makes sure that gitz (https://github.com/stopsopa/gitz, files encrypted in git, plain in the working directory)
# is set up in the repository in the current directory. Created because the setup doesn't come with a clone and
# git says nothing when it is missing: files listed in gitz.sh are then stored plain by "git add".
#
# - "gitz status" decides: exit code 0 = CORRECT, anything else = ERROR
# - "gitz init" is the fix. It repairs filters, attributes and hooks. It can't repair everything what status reports
#   (e.g. the key is not in the ssh-agent, a file is stored plain already): that stays ERROR, the output says what to do
# - repository without gitz.sh in the root is ERROR too, "gitz init" creates that file there (the label warns about it)
# - removing core.hooksPath (hooks_path.sh) moves git back to .git/hooks, so hooks of gitz might be missing there:
#   fix hooks_path.sh first, then this one
#
# Executed by pages/ai/xx/status/status.sh (contract is described in ../DESING_STATUS.md).
# WARNING: it has the same name as the list of files in root of repositories (gitz.sh), but it is not that file.
#
# Usage:
#   cd /any/git/repository
#   /bin/bash /path/to/scripts/gitz.sh --label   # one line: "ERROR ..." or "CORRECT ...", changes nothing
#   /bin/bash /path/to/scripts/gitz.sh           # "gitz init" if needed (safe to repeat), prints "gitz status",
#                                                # waits for a key (only in terminal). Exit 0: done, exit 1: error
#

RED=$'\033[31m'
GREEN=$'\033[32m'
RESET=$'\033[0m'

# sets REASON, returns 0 = as expected, 1 = fix is needed, 2 = can't be checked
function check {

  local OUTPUT
  local FAILED
  local TOPLEVEL

  if ! command -v gitz > /dev/null 2>&1; then

    REASON="gitz is not installed (not in PATH)"

    return 2
  fi

  TOPLEVEL="$(git rev-parse --show-toplevel 2> /dev/null)"

  if [[ -z "${TOPLEVEL}" ]]; then

    REASON="not a git repository"

    return 2
  fi

  # GITZ_CHECK_RESTART=false: skips slow test of the Keychain, it never changes the exit code
  if OUTPUT="$(GITZ_CHECK_RESTART=false gitz status 2>&1 < /dev/null)"; then

    REASON="set up"

    return 0
  fi

  if [[ ! -f "${TOPLEVEL}/gitz.sh" ]]; then

    REASON="not used here (no gitz.sh), pick to run 'gitz init' which creates it"

    return 1
  fi

  # "FAIL filters: not set up ..." -> "filters", joined with ", "
  FAILED="$(sed -n 's/^FAIL \([^:]*\):.*$/\1/p' <<< "${OUTPUT}")"
  FAILED="${FAILED//$'\n'/, }"

  # no FAIL line: the problem is in one of listed files
  REASON="failed: ${FAILED:-listed files}, pick to run 'gitz init'"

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

    if [[ "${CODE}" = "1" ]]; then

      gitz init || fail "'gitz init' failed, pwd=>$(pwd)<"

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
