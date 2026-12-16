#
# Git runs hooks from .git/hooks. With core.hooksPath set (e.g. .git/.sshhooks by pages/ssh/sshh.sh) it ignores them.
#
#   CHECK: core.hooksPath is not set in .git/config
#   FIX:   git config --local --unset-all core.hooksPath (default is no setting at all, not an empty value)
#
# - any value is ERROR, also the one of husky (.husky/_): the fix switches husky off
# - value from global config is never changed, only printed
#
# Called by ../status.sh, contract of scripts: ../DESING_STATUS.md
#   cd /any/git/repository
#   /bin/bash /path/to/git_0_hooks_path.sh --label   # prints "ERROR ..." or "CORRECT ...", changes nothing
#   /bin/bash /path/to/git_0_hooks_path.sh           # fix, safe to repeat. Exit code 0 = done, 1 = error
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
