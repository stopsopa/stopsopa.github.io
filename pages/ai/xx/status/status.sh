#
# Checks (and fixes when accepted) setup of the repository in the current directory, then prints its status.
# Created to have one command which brings any repository to the expected state (e.g. git config changed
# by other tools) and shows that state. Every single thing to check is separate script in ./scripts.
#
# Registered in pages/ai/xx.ts as command "status" (menu behind alias "ai").
#
# Steps:
#   1. find all pages/ai/xx/status/scripts/*.sh, sorted alphabetically
#   2. for each: script.sh --check
#        exit 0      -> nothing to do
#        exit 1      -> menu no / yes (bash/prompt/radio.sh, default: no), yes -> script.sh (no arguments = fix)
#        other codes -> error, the fix is not offered
#   3. for each again (always all of them): script.sh --status
#
# Contract of script in ./scripts (executed in the directory where status.sh was called):
#   script.sh --check    exit 0 = as expected, exit 1 = fix is needed (print why), other = check is not possible
#   script.sh            apply the fix, without questions. Non zero exit code = failed
#   script.sh --status   print current state
#   New check = just new *.sh file in ./scripts, there is nothing to register.
#
# Usage:
#   cd /any/project/directory
#   ai status
#   /bin/bash /path/to/pages/ai/xx/status/status.sh
#   /bin/bash /path/to/pages/ai/xx/status/status.sh < /dev/null   # nobody to ask = "no" everywhere, nothing is changed
#
# Exit code:
#   0 - all scripts worked (also when fix was rejected)
#   1 - no scripts found, or any --check, fix or --status failed
#

GRAY=$'\033[38;5;244m'
RED=$'\033[31m'
GREEN=$'\033[32m'
BOLD=$'\033[1m'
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

# needed only to reach the menu: bash/prompt/radio.sh
_ROOT="$(cd "${_DIR}/../../../.." && pwd)"

SCRIPTS_DIR="${_DIR}/scripts"

LIST="$(find "${SCRIPTS_DIR}" -maxdepth 1 -type f -name '*.sh' | LC_ALL=C sort)"

if [[ -z "${LIST}" ]]; then

  echo "${RED}${0} error: no *.sh scripts found in SCRIPTS_DIR=>${SCRIPTS_DIR}<${RESET}" >&2

  exit 1
fi

EXIT_CODE="0"

# the list is read through descriptor 3: stdin has to stay the terminal, the menu needs it
while IFS= read -r SCRIPT <&3; do

  NAME="$(basename "${SCRIPT}")"

  echo "${BOLD}check: ${NAME}${RESET}"

  /bin/bash "${SCRIPT}" --check
  CODE="${?}"

  if [[ "${CODE}" = "0" ]]; then

    continue
  fi

  if [[ "${CODE}" != "1" ]]; then

    echo "${RED}${0} error: ${NAME} --check failed, exit code CODE=>${CODE}<${RESET}" >&2

    EXIT_CODE="1"

    continue
  fi

  echo "apply fix?"

  # menu (bash/prompt/radio.sh): "no" is first = default, esc = nothing returned = no
  ANSWER="$(/bin/bash "${_ROOT}/bash/prompt/radio.sh" --list <(printf '%s\n' "no: leave it as it is" "yes: run ${NAME}"))"

  if [[ "${ANSWER}" = "yes" ]]; then

    if /bin/bash "${SCRIPT}"; then

      echo "${GREEN}${NAME}: fixed${RESET}"
    else

      echo "${RED}${0} error: ${NAME} failed to apply the fix${RESET}" >&2

      EXIT_CODE="1"
    fi
  else

    echo "${GRAY}${NAME}: fix skipped${RESET}"
  fi

done 3<<< "${LIST}"

while IFS= read -r SCRIPT <&3; do

  NAME="$(basename "${SCRIPT}")"

  cat <<EEE

${BOLD}status: ${NAME}${RESET}
EEE

  if ! /bin/bash "${SCRIPT}" --status; then

    echo "${RED}${0} error: ${NAME} --status failed${RESET}" >&2

    EXIT_CODE="1"
  fi

done 3<<< "${LIST}"

exit "${EXIT_CODE}"
