#
# Menu of checks of the repository in the current directory: every position says ERROR or CORRECT,
# picking one runs its fix. Created to have one command which shows and repairs the setup of any repository
# (e.g. git config changed by other tools). Every single thing to check is separate script in ./scripts.
#
# Registered in pages/ai/xx.ts as command "status" (menu behind alias "ai").
# Design and contract of scripts: DESING_STATUS.md
#
# Steps:
#   1. find all pages/ai/xx/status/scripts/*.sh, sorted alphabetically
#   2. call each with --label, it prints one line: "ERROR ..." or "CORRECT ..."
#   3. show these lines as menu (bash/prompt/radio.sh), esc = end.
#      First position of the menu is always "reload": it runs nothing, just goes to 5
#   4. run picked script without arguments (it applies the fix, prints the result and waits for a key)
#   5. back to 2: all labels are calculated again
#
# Usage:
#   cd /any/project/directory
#   ai status
#   /bin/bash /path/to/pages/ai/xx/status/status.sh
#   /bin/bash /path/to/pages/ai/xx/status/status.sh --check       # only prints labels, also in a terminal. For other scripts
#   /bin/bash /path/to/pages/ai/xx/status/status.sh < /dev/null   # no terminal = only prints labels, nothing is executed
#
# Exit code:
#   0 - menu closed with esc. Without terminal or with --check: all labels are CORRECT
#   1 - no scripts found, or menu can't be shown, or unknown argument.
#       Without terminal or with --check: at least one label is not CORRECT
#

RED=$'\033[31m'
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

CHECK=""

if [[ "${1}" = "--check" ]]; then

  CHECK="1"
elif [[ -n "${1}" ]]; then

  echo "${RED}${0} error: unknown argument \${1}=>${1}<, expected --check or nothing${RESET}" >&2

  exit 1
fi

SCRIPTS_DIR="${_DIR}/scripts"

LIST="$(find "${SCRIPTS_DIR}" -maxdepth 1 -type f -name '*.sh' | LC_ALL=C sort)"

if [[ -z "${LIST}" ]]; then

  echo "${RED}${0} error: no *.sh scripts found in SCRIPTS_DIR=>${SCRIPTS_DIR}<${RESET}" >&2

  exit 1
fi

# first position of the menu, not a script: picking it only calculates all labels again
# (state of the repository might be changed outside of this menu, no need to restart it then)
RELOAD="reload"

# position (from 1) selected when the menu opens, after a fix: the one picked before
POSITION="1"

while true; do

  LABELS=""

  while IFS= read -r SCRIPT; do

    NAME="$(basename "${SCRIPT}")"

    # broken script has to be visible in the menu, not disappear from it
    if ! LABEL="$(/bin/bash "${SCRIPT}" --label < /dev/null)" || [[ -z "${LABEL}" ]]; then

      LABEL="ERROR   ${NAME}: --label failed"
    fi

    # one script = one line, the picked script is found by the number of the line
    LABELS="${LABELS}$(head -n 1 <<< "${LABEL}")"$'\n'

  done <<< "${LIST}"

  LABELS="${LABELS%$'\n'}"

  # without terminal radio.sh returns default option immediately: it would run the first script forever
  if [[ -n "${CHECK}" || ! -t 0 ]]; then

    echo "${LABELS}"

    if grep -qv '^CORRECT' <<< "${LABELS}"; then

      exit 1
    fi

    exit 0
  fi

  # radio.sh ends with the same exit code for esc and for duplicates, so they are detected here
  DUPLICATES="$(sort <<< "${LABELS}" | uniq -d)"

  if [[ -n "${DUPLICATES}" ]]; then

    echo "${RED}${0} error: labels have to be unique, DUPLICATES=>${DUPLICATES}<${RESET}" >&2

    exit 1
  fi

  # PROMPT_DELIMITER="": labels are shown as they are, not split on colon. Not zero exit code = esc
  MENU="${RELOAD}"$'\n'"${LABELS}"

  if ! PICKED="$(PROMPT_DELIMITER="" /bin/bash "${_ROOT}/bash/prompt/radio.sh" --list <(echo "${MENU}") --preselected <(sed -n "${POSITION}p" <<< "${MENU}"))"; then

    exit 0
  fi

  POSITION="$(grep -nxF -- "${PICKED}" <<< "${MENU}" | cut -d: -f1)"

  if [[ "${POSITION}" = "1" ]]; then

    continue
  fi

  # exit code is ignored: the script prints its errors itself, the new label shows the result.
  # -1: the menu has "reload" before the scripts
  /bin/bash "$(sed -n "$((POSITION - 1))p" <<< "${LIST}")"

done
