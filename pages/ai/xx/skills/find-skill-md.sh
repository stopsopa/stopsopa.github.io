#
# Lists all SKILL.md files found in the current directory (recursively).
# Works on the directory where it was called ($(pwd)), not on the location of this script.
#
# Not descending into directories named:
#   node_modules, .git, __linked
#
# Output: one path per line, relative to current directory (./path/to/SKILL.md), sorted.
#
# Two output modes, picked by checking if stdout is a terminal:
#   - stdout is NOT a terminal (piped / captured, e.g. by search.sh): plain list described above
#   - stdout is a terminal (human calling it from the "ai" menu): colored report - header with count
#     and searched directory, then numbered list "skill name + path". When nothing found: clear warning block.
#
# Used in two places (keep the output format stable - one path per line, nothing else on stdout):
#   1. directly as a leaf of the "ai" menu: ai skills "find SKILL.md" (see pages/ai/PROMPT.md)
#   2. by search.sh (next to this script) as the source of LOCAL skills for "ai skills search"
#
# Usage:
#   cd /any/project/directory
#   /bin/bash /abs/path/to/pages/ai/xx/skills/find-skill-md.sh
#   ai skills "find SKILL.md"
#
# Exit codes:
#   0 - always when find worked (also when nothing was found - then message goes to stderr, stdout stays empty)
#   1 - find failed
#

_PWD="$(pwd)"

LIST="$(cd "${_PWD}" && find . -type d \( -name node_modules -o -name .git -o -name __linked \) -prune -o -type f -name SKILL.md -print | sort)"

if [[ "${?}" != "0" ]]; then

  echo "${0} error: find failed (called in _PWD=>${_PWD}<)"

  exit 1
fi

if [[ ! -t 1 ]]; then

  # machine mode (search.sh): plain list, nothing else on stdout

  if [[ -n "${LIST}" ]]; then
    echo "${LIST}"
  else
    echo "${0}: no SKILL.md files found (called in _PWD=>${_PWD}<)" >&2
  fi

  exit 0
fi

GRAY=$'\033[38;5;244m'
GREEN=$'\033[32m'
YELLOW=$'\033[33m'
BOLD=$'\033[1m'
RESET=$'\033[0m'

if [[ -z "${LIST}" ]]; then

  cat <<EEE >&2
${YELLOW}
  ⚠  No SKILL.md files found
${RESET}
  searched in : ${BOLD}${_PWD}${RESET}
  ${GRAY}skipped     : node_modules, .git, __linked${RESET}

EEE

  exit 0
fi

COUNT="$(echo "${LIST}" | wc -l | tr -d ' ')"

# width of the longest skill name (name of the directory holding SKILL.md) - to align the paths column
WIDTH="0"

while IFS="\n" read -r LINE; do
  NAME="$(basename "$(dirname "${LINE}")")"
  if [[ "${#NAME}" -gt "${WIDTH}" ]]; then
    WIDTH="${#NAME}"
  fi
done <<< "${LIST}"

cat <<EEE

  ${GREEN}✔  Found ${BOLD}${COUNT}${RESET}${GREEN} SKILL.md file(s)${RESET}
  searched in : ${BOLD}${_PWD}${RESET}

EEE

I="0"

while IFS="\n" read -r LINE; do
  I="$((I + 1))"
  NAME="$(basename "$(dirname "${LINE}")")"
  printf "  ${GRAY}%${#COUNT}s.${RESET} ${BOLD}%-${WIDTH}s${RESET}  ${GRAY}%s${RESET}\n" "${I}" "${NAME}" "${LINE}"
done <<< "${LIST}"

echo ""
