#
# Lists all SKILL.md files found in the current directory (recursively).
# Works on the directory where it was called ($(pwd)), not on the location of this script.
#
# Not descending into directories named:
#   node_modules, .git, __linked
#
# Output: one path per line, relative to current directory (./path/to/SKILL.md), sorted.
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

if [[ -n "${LIST}" ]]; then
  echo "${LIST}"
else
  echo "${0}: no SKILL.md files found (called in _PWD=>${_PWD}<)" >&2
fi
