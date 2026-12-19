#
# Memory files of the "context-logger" skill have names starting with a date: 2026-12-16_19:45:08_subject.md,
# so they sort chronologically. Files created before that rule (or by an old copy of the skill) don't have it.
#
#   CHECK: every *.md directly in the context directory has the date segment.
#          No directory or no files = CORRECT
#   FIX:   subject.md -> [date]_subject.md, the old name is also replaced inside of memory files and names.yaml
#
# - date comes from, first found: field "date" of front matter (added by ../../../context.sh), commit which added the file,
#   modification time of the file
# - conversation_[random].md listed in names.yaml is skipped: it waits for its final name from "ai context"
# - context directory: section "# context directory" of ./ai.md, default ./context
#
# Called by ../status.sh, contract of scripts: ../DESING_STATUS.md
#   cd /any/project (its root)
#   /bin/bash /path/to/fix_context_logger.sh --label   # prints "ERROR ..." or "CORRECT ...", changes nothing
#   /bin/bash /path/to/fix_context_logger.sh           # fix, safe to repeat. Exit code 0 = done, 1 = error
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

# commit note, see pages/ai/PROMPT.md "Commit notes". Optional: never changes the result of this script
COMMITS_MANAGER="${_DIR}/git_auto_commit/commits_manager.sh"

SUBJECT="context files"

DATE_FORMAT="%Y-%m-%d_%H:%M:%S"

DATE_RE='[0-9]{4}-[0-9]{2}-[0-9]{2}_[0-9]{2}:[0-9]{2}:[0-9]{2}'

# the first list item of the section, "- [./context](./context)" or "- ./context"
CONTEXT_DIR="$(awk '
  /^#/ { IN = (tolower($0) ~ /^#+[ \t]*context directory[ \t]*$/); next }
  IN && /^[ \t]*[-*][ \t]/ { sub(/^[ \t]*[-*][ \t]+/, ""); sub(/^.*\]\(/, ""); sub(/\)?[ \t]*$/, ""); print; exit }
' ai.md 2> /dev/null)"

CONTEXT_DIR="${CONTEXT_DIR:-./context}"

NAMES="${CONTEXT_DIR}/names.yaml"

# sets REASON and WRONG (names of files without the date), returns 0 = as expected, 1 = fix is needed
function check {

  local FILE
  local NAME

  WRONG=()

  for FILE in "${CONTEXT_DIR}"/*.md; do

    NAME="$(basename "${FILE}")"

    # not a file: also the pattern itself, when nothing matches or there is no directory
    if [[ ! -f "${FILE}" || "${NAME}" =~ ^${DATE_RE}_.+ ]]; then

      continue
    fi

    if [[ "${NAME}" = conversation_* ]] && grep -qxF "${NAME}:" "${NAMES}" 2> /dev/null; then

      continue
    fi

    WRONG+=("${NAME}")
  done

  if [[ "${#WRONG[@]}" = "0" ]]; then

    REASON="all have date in the name"

    return 0
  fi

  REASON="${#WRONG[@]} without date in the name, pick to rename"

  return 1
}

# prints the date segment for the file
function file_date {

  local DATE

  # front matter is at the top: date: "2026-12-16 00:57:09"
  DATE="$(head -n 30 "${1}" | sed -nE '1{/^---$/!q;}; s/^date: "?([0-9-]+) ([0-9:]+)"?$/\1_\2/p' | head -n 1)"

  if [[ ! "${DATE}" =~ ^${DATE_RE}$ ]]; then

    DATE="$(git log --diff-filter=A --format=%ad --date=format:"${DATE_FORMAT}" -- "${1}" 2> /dev/null | tail -n 1)"
  fi

  echo "${DATE:-$(date -r "${1}" "+${DATE_FORMAT}")}"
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

      echo "${GREEN}${SUBJECT}: nothing to do, ${REASON}${RESET}"
    else

      RENAMED=()

      # all dates first: replacing names below changes modification time of files
      for OLD in "${WRONG[@]}"; do

        RENAMED+=("$(file_date "${CONTEXT_DIR}/${OLD}")_${OLD}")
      done

      for I in "${!WRONG[@]}"; do

        OLD="${WRONG[I]}"
        NEW="${RENAMED[I]}"

        if [[ -e "${CONTEXT_DIR}/${NEW}" ]]; then

          fail "can't rename OLD=>${OLD}<, NEW=>${NEW}< already exists"
        fi

        mv "${CONTEXT_DIR}/${OLD}" "${CONTEXT_DIR}/${NEW}" || fail "can't rename OLD=>${OLD}< to NEW=>${NEW}<"

        # front matter, links between files and names.yaml. Not a part of a longer name: "url.md" in "my_url.md"
        grep -rlF "${OLD}" "${CONTEXT_DIR}" | while IFS= read -r FILE; do

          OLD="${OLD}" NEW="${NEW}" perl -pi -e 's/(?<![\w-])\Q$ENV{OLD}\E/$ENV{NEW}/g' "${FILE}"
        done

        echo "${OLD} -> ${NEW}"
      done

      echo "${GREEN}${SUBJECT}: done${RESET}"

      echo "chore(context): add date to names of context files" | /bin/bash "${COMMITS_MANAGER}" add --if-changed "${CONTEXT_DIR}" || true
    fi

    pause
    ;;
  *)

    echo "${RED}${0} error: unknown argument \${1}=>${1}<, expected --label or nothing${RESET}" >&2

    exit 1
    ;;
esac
