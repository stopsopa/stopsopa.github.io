#
# ./__linked (whole other repositories linked by "ai linkrepo") is ignored by prettier: otherwise
# "prettier --write ." / "--check ." of this project formats (changes!) and checks files of other repositories.
# .gitignore doesn't always save it: prettier reads only .gitignore of current directory, not the global one,
# and the rule for __linked is often in the global one (see vscode_settings.sh).
#
#   CHECK: directory ./__linked doesn't exist (nothing to ignore),
#          or prettier is not used here (nothing from the list below is found),
#          or .prettierignore has a rule for __linked
#   FIX:   adds "/__linked/" at the end of .prettierignore, creates the file if needed
#
# Prettier is "used here" when in current directory there is any of:
#   .prettierignore, .prettierrc*, prettier.config.*, or package.json mentioning "prettier" (key with config or dependency)
#
# - only current directory is checked (root of the project), not subdirectories
# - accepted spellings of the rule: __linked, /__linked, __linked/, /__linked/, **/__linked, /__linked/** ...
#   Read from the file, prettier is not executed (it might be not installed, and --label has to be fast)
# - only adds, existing lines of .prettierignore are never changed
#
# Called by ../status.sh, contract of scripts: ../DESING_STATUS.md
#   cd /any/project (its root)
#   /bin/bash /path/to/prettier_ignore.sh --label   # prints "ERROR ..." or "CORRECT ...", changes nothing
#   /bin/bash /path/to/prettier_ignore.sh           # fix, safe to repeat. Exit code 0 = done, 1 = error
#

GRAY=$'\033[38;5;244m'
RED=$'\033[31m'
GREEN=$'\033[32m'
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

# commit note, see pages/ai/PROMPT.md "Commit notes". Optional: never changes the result of this script
COMMITS_MANAGER="${_DIR}/git_auto_commit/commits_manager.sh"

_PWD="$(pwd)"

SUBJECT=".prettierignore"

IGNORE="${_PWD}/.prettierignore"

NAME="__linked"

RULE="/${NAME}/"

# optional "/" or "**/" in front, optional "/", "/*" or "/**" behind, spaces around
RULE_REGEX="^[[:space:]]*(\*\*/|/)?${NAME}(/(\*\*?)?)?[[:space:]]*$"

# prints what tells that prettier is used in current directory, one in each line. Nothing = not used
function detect {

  local FILE

  for FILE in "${_PWD}"/.prettierignore "${_PWD}"/.prettierrc* "${_PWD}"/prettier.config.*; do

    # pattern which matched nothing stays as it is
    if [[ -f "${FILE}" ]]; then

      basename "${FILE}"
    fi
  done

  if [[ -f "${_PWD}/package.json" ]] && grep -q '"prettier"' "${_PWD}/package.json"; then

    echo 'package.json ("prettier")'
  fi
}

# sets REASON and FOUND (output of detect), returns 0 = as expected, 1 = fix is needed
function check {

  FOUND=""

  if [[ ! -d "${_PWD}/${NAME}" ]]; then

    REASON="nothing to do, no directory ./${NAME} here to hide from prettier"

    return 0
  fi

  FOUND="$(detect)"

  if [[ -z "${FOUND}" ]]; then

    REASON="nothing to do, prettier is not used here (no .prettierignore, .prettierrc*, prettier.config.*, \"prettier\" in package.json)"

    return 0
  fi

  if [[ -f "${IGNORE}" ]]; then

    if grep -qE -- "${RULE_REGEX}" "${IGNORE}"; then

      REASON="directory ./${NAME} is ignored by prettier"

      return 0
    fi

    REASON="directory ./${NAME} is not ignored by prettier, pick to add ${RULE}"

    return 1
  fi

  REASON="doesn't exist but prettier is used here (${FOUND//$'\n'/, }), pick to create it with ${RULE}"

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

      echo "CORRECT ${SUBJECT}: ${REASON}"
    else

      echo "ERROR   ${SUBJECT}: ${REASON}"
    fi
    ;;
  "")

    if check; then

      echo "${GREEN}${SUBJECT}: ${REASON}${RESET}"
    else

      # no new line at the end of the file: the rule would be glued to its last line
      if [[ -s "${IGNORE}" && -n "$(tail -c 1 "${IGNORE}")" ]]; then

        echo "" >> "${IGNORE}" || fail "can't write IGNORE=>${IGNORE}<"
      fi

      echo "${RULE}" >> "${IGNORE}" || fail "can't write IGNORE=>${IGNORE}<"

      echo "${GREEN}${SUBJECT}: rule ${RULE} added to ${IGNORE}${RESET}"

      echo "chore(prettier): ignore __linked in .prettierignore" | /bin/bash "${COMMITS_MANAGER}" add --if-changed "${IGNORE}" || true
    fi

    if [[ -n "${FOUND}" ]]; then

      cat <<EEE
${GRAY}
prettier detected in ${_PWD} by:
${FOUND}
${RESET}
EEE
    fi

    pause
    ;;
  *)

    echo "${RED}${0} error: unknown argument \${1}=>${1}<, expected --label or nothing${RESET}" >&2

    exit 1
    ;;
esac
