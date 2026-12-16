#
# Makes sure that core.hooksPath is not set in .git/config of the repository in the current directory.
# Created to get rid of "hooksPath = .git/.sshhooks" left there by pages/ssh/sshh.sh: when it is set
# git runs hooks ONLY from that directory and silently ignores .git/hooks.
#
# Default state is the setting not being there at all (then git uses .git/hooks).
# Empty value is not the default, that is why the fix is --unset-all and not setting it to "".
#
# Any value is reported, also the one set by husky (.husky/_): removing that one switches husky off.
# Only .git/config is checked and changed, value from global / system config is just printed after the fix.
#
# Executed by pages/ai/xx/status/status.sh (contract is described in ../DESING_STATUS.md).
#
# Usage:
#   cd /any/git/repository
#   /bin/bash /path/to/hooks_path.sh --label   # one line: "ERROR ..." or "CORRECT ...", changes nothing
#   /bin/bash /path/to/hooks_path.sh           # removes it from .git/config (safe to repeat), prints current state,
#                                              # waits for a key (only in terminal). Exit 0: done, exit 1: error
#

GRAY=$'\033[38;5;244m'
RED=$'\033[31m'
GREEN=$'\033[32m'
RESET=$'\033[0m'

KEY="core.hooksPath"

# sets REASON, returns 0 = as expected, 1 = fix is needed, 2 = can't be checked
function check {

  local VALUE

  if ! git rev-parse --git-dir > /dev/null 2>&1; then

    REASON="not a git repository"

    return 2
  fi

  # exit code decides, not the value: the setting might be there with empty value
  if VALUE="$(git config --local --get-all "${KEY}")"; then

    # more than one value is possible, label has to be one line
    REASON="is set to >${VALUE//$'\n'/, }<, pick to remove it"

    return 1
  fi

  REASON="not set (default)"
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

      echo "CORRECT git ${KEY}: ${REASON}"
    else

      echo "ERROR   git ${KEY}: ${REASON}"
    fi
    ;;
  "")

    check
    CODE="${?}"

    if [[ "${CODE}" = "2" ]]; then

      fail "${REASON}, pwd=>$(pwd)<"
    fi

    if [[ "${CODE}" = "1" ]]; then

      git config --local --unset-all "${KEY}" || fail "can't remove KEY=>${KEY}< from .git/config"

      echo "${GREEN}${KEY}: removed from .git/config${RESET}"
    else

      echo "${GREEN}${KEY}: nothing to do, not set in .git/config${RESET}"
    fi

    cat <<EEE
${GRAY}
current value: $(git config --show-origin --get "${KEY}" || echo "not set (default)")
hooks directory used by git: $(git rev-parse --git-path hooks)
${RESET}
EEE

    pause
    ;;
  *)

    echo "${RED}${0} error: unknown argument \${1}=>${1}<, expected --label or nothing${RESET}" >&2

    exit 1
    ;;
esac
