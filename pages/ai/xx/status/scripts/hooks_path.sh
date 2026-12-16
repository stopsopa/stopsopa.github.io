#
# Makes sure that core.hooksPath is not set in .git/config of the repository in the current directory.
# Created to get rid of "hooksPath = .git/.sshhooks" left there by pages/ssh/sshh.sh: when it is set
# git runs hooks ONLY from that directory and silently ignores .git/hooks.
#
# Default state is the setting not being there at all (then git uses .git/hooks).
# Empty value is not the default, that is why the fix is --unset-all and not setting it to "".
#
# Any value is reported, also the one set by husky (.husky/_): removing that one switches husky off.
# Only .git/config is checked and changed, value from global / system config is just visible in --status.
#
# Executed by pages/ai/xx/status/status.sh (contract of arguments and exit codes is described there).
#
# Usage:
#   cd /any/git/repository
#   /bin/bash /path/to/hooks_path.sh --check    # exit 0: not set, exit 1: set (value is printed), exit 2: error
#   /bin/bash /path/to/hooks_path.sh            # removes it from .git/config, without questions
#   /bin/bash /path/to/hooks_path.sh --status   # prints current value, where it is set and directory used by git
#

GRAY=$'\033[38;5;244m'
RED=$'\033[31m'
GREEN=$'\033[32m'
YELLOW=$'\033[33m'
RESET=$'\033[0m'

KEY="core.hooksPath"

if ! git rev-parse --git-dir > /dev/null 2>&1; then

  echo "${RED}${0} error: not a git repository, pwd=>$(pwd)<${RESET}" >&2

  exit 2
fi

case "${1}" in
  --check)

    # exit code decides, not the value: the setting might be there with empty value
    if VALUE="$(git config --local --get-all "${KEY}")"; then

      echo "${YELLOW}${KEY} is set in .git/config to >${VALUE}<, default: not set${RESET}"

      exit 1
    fi

    echo "${GREEN}${KEY} is not set in .git/config${RESET}"
    ;;
  --status)

    if VALUE="$(git config --show-origin --get "${KEY}")"; then

      echo "${YELLOW}${KEY}: ${VALUE}${RESET}"
    else

      echo "${GREEN}${KEY}: not set (default)${RESET}"
    fi

    echo "${GRAY}hooks directory used by git: $(git rev-parse --git-path hooks)${RESET}"
    ;;
  "")

    # nothing to remove: --unset-all would end with exit code 5
    if ! git config --local --get-all "${KEY}" > /dev/null; then

      exit 0
    fi

    if ! git config --local --unset-all "${KEY}"; then

      echo "${RED}${0} error: can't remove KEY=>${KEY}< from .git/config${RESET}" >&2

      exit 2
    fi
    ;;
  *)

    echo "${RED}${0} error: unknown argument \${1}=>${1}<, expected --check, --status or nothing${RESET}" >&2

    exit 2
    ;;
esac
