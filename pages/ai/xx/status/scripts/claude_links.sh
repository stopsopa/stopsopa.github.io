#
# Claude Code looks for skills only in .claude/skills, they live in .agents/skills: links have to be in sync.
#
#   CHECK: every .agents/skills/<name> has link .claude/skills/<name>, no dead links. No .agents/skills = CORRECT
#   FIX:   pages/ai/xx/skills/fix-claude-links.sh
#
# - real file / directory in place of a link stays ERROR: real data is never removed, move it manually
# - rules of the check are the same as in fix-claude-links.sh, change them together
#
# Called by ../status.sh, contract of scripts: ../DESING_STATUS.md
#   cd /any/project (its root)
#   /bin/bash /path/to/claude_links.sh --label   # prints "ERROR ..." or "CORRECT ...", changes nothing
#   /bin/bash /path/to/claude_links.sh           # fix, safe to repeat. Exit code 0 = done, 1 = error
#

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

# needed only to reach the fix: pages/ai/xx/skills/fix-claude-links.sh
_ROOT="$(cd "${_DIR}/../../../../.." && pwd)"

SUBJECT="claude skills links"

SOURCE=".agents/skills"
TARGET=".claude/skills"
LINK_PREFIX="../../.agents/skills"

# sets REASON, returns 0 = as expected, 1 = fix is needed, 2 = can't be fixed by the script
function check {

  local SKILL_PATH
  local NAME
  local LINK
  local ALL="0"
  local WRONG="0"
  local CONFLICT="0"
  local DEAD="0"

  for SKILL_PATH in "${SOURCE}"/*/; do

    # no directories at all: glob stays not expanded
    if [[ ! -d "${SKILL_PATH}" ]]; then

      continue
    fi

    NAME="$(basename "${SKILL_PATH}")"
    LINK="${TARGET}/${NAME}"

    ALL="$((ALL + 1))"

    if [[ -L "${LINK}" ]]; then

      if [[ "$(readlink "${LINK}")" != "${LINK_PREFIX}/${NAME}" ]]; then

        WRONG="$((WRONG + 1))"
      fi
    elif [[ -e "${LINK}" ]]; then

      CONFLICT="$((CONFLICT + 1))"
    else

      WRONG="$((WRONG + 1))"
    fi
  done

  # links to skills which are no longer in .agents/skills
  for LINK in "${TARGET}"/*; do

    if [[ -L "${LINK}" && ! -e "${LINK}" && "$(readlink "${LINK}")" == "${LINK_PREFIX}/"* ]]; then

      # wrong link of existing skill is counted above already
      if [[ ! -d "${SOURCE}/$(basename "${LINK}")" ]]; then

        DEAD="$((DEAD + 1))"
      fi
    fi
  done

  if [[ ! -d "${SOURCE}" ]]; then

    if [[ "${DEAD}" != "0" ]]; then

      REASON="${DEAD} dead in ${TARGET}, there is no ${SOURCE}: remove them manually"

      return 2
    fi

    REASON="nothing to link, no ${SOURCE} here"

    return 0
  fi

  if [[ "${WRONG}" != "0" || "${DEAD}" != "0" ]]; then

    REASON="${WRONG} of ${ALL} missing or wrong, ${DEAD} dead, ${CONFLICT} conflicts, pick to fix"

    return 1
  fi

  if [[ "${CONFLICT}" != "0" ]]; then

    REASON="${CONFLICT} of ${ALL} blocked by real file/directory in ${TARGET}: move it manually"

    # not 2: the fix changes nothing, but its report lists the conflicts
    return 1
  fi

  REASON="in sync (${ALL})"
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

      fail "${SUBJECT}: ${REASON}, pwd=>$(pwd)<"
    fi

    if [[ "${CODE}" = "1" ]]; then

      /bin/bash "${_ROOT}/pages/ai/xx/skills/fix-claude-links.sh" || fail "links are not fixed, see above"
    else

      echo "${GREEN}${SUBJECT}: nothing to do, ${REASON}${RESET}"
    fi

    pause
    ;;
  *)

    echo "${RED}${0} error: unknown argument \${1}=>${1}<, expected --label or nothing${RESET}" >&2

    exit 1
    ;;
esac
