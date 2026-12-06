
# Search as you type through installed skills (local = current directory, global = home).
#
# Steps:
#   1. local skills:  every SKILL.md under $(pwd), found by find-skill-md.sh living next to this script
#                     (recursive, skips node_modules, .git, __linked)
#   2. global skills: <dir>/*/SKILL.md for every dir registered in pages/ai/config.yaml
#                     under key "ai_skills_search__global_skills_dirs" (see comment there)
#   3. hand both lists of paths (in memory, through env vars, no temporary files) to search.ts living next to this script
#   4. search.ts reads name + description of every skill (deduplicated by name) and shows interactive list:
#        - type to filter (case insensitive fuzzy search in name and description), matching letters are in REVERSE
#        - arrows up / down to move, Enter prints path of selected SKILL.md to stdout, Esc / Ctrl+C exits
#        - paths: global as ~/..., local relative to the current directory
#
# Why not "npx skills ls --json" (used before): ~3s on every call, npx alone spends ~1-1.7s resolving the package.
# find + glob over the registered dirs takes ~30ms.
#
# Works on the directory it is called in (local skills of $(pwd)).
#
# Usage:
#   /bin/bash /abs/path/to/pages/ai/xx/skills/search.sh            # interactive, empty phrase = all skills
#   /bin/bash /abs/path/to/pages/ai/xx/skills/search.sh tabs       # interactive, starts with phrase "tabs"
#   /bin/bash /abs/path/to/pages/ai/xx/skills/search.sh tabs | cat # stdout is not a terminal: no UI,
#                                                                  # just prints sorted paths of found SKILL.md files
#   ai skills search
#   ai skills search tabs
#
# Exit codes:
#   0 - path printed (Enter) or list printed (non interactive mode) or left with Esc
#   1 - node not found or config.yaml not found

_SHELL="$(ps -p $$ -o comm=)"; # bash || sh || zsh
_SHELL="$(basename ${_SHELL//-/})"
case ${_SHELL} in
  zsh)
    _DIR="$( cd "$( dirname "${(%):-%x}" )" && pwd -P )"
    _0="$( basename "${(%):-%N}" )"
    _SCRIPT="${(%):-%N}"
    _BINARY="/bin/zsh"
    ;;
  sh)
    # be carefull this will not work when sourcing this file in sh shell
    # will though work when called /bin/sh my_script.sh from any shell
    _DIR="$( cd "$( dirname "${0}" )" && pwd -P )"
    _0="$( basename "${0}" )"
    _SCRIPT="${0}"
    _BINARY="/bin/sh"
    ;;
  *)
    _DIR="$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd -P )"
    _0="$( basename "${BASH_SOURCE[0]}" )"
    _SCRIPT="${BASH_SOURCE[0]}"
    _BINARY="/bin/bash"
    ;;
esac
_PWD="$(pwd)"

# config shared by tools of the "ai" alias (pages/ai/config.yaml)
_CONFIG="$(cd "${_DIR}/../.." && pwd)/config.yaml"

if ! command -v node >/dev/null 2>&1; then
  echo "${0} error: binary node not found (called in _PWD=>${_PWD}<)"
  exit 1
fi

if [[ ! -f "${_CONFIG}" ]]; then
  echo "${0} error: config not found _CONFIG=>${_CONFIG}< (called in _PWD=>${_PWD}<)"
  exit 1
fi

# 1. local: on failure (or nothing found) empty list - directory without skills is not an error
SKILLS_LOCAL="$(/bin/bash "${_DIR}/find-skill-md.sh" 2>/dev/null)" || SKILLS_LOCAL=""

#
# 2. global: items of the yaml list under the key, e.g.
#      ai_skills_search__global_skills_dirs:
#        - ~/.agents/skills     # comment
#        - "~/.claude/skills"
#    -> one dir per line, quotes and trailing comments removed, leading ~ expanded to ${HOME}
#    list ends on the first line which is not an item, comment or empty line
#
GLOBAL_DIRS="$(awk '
  /^ai_skills_search__global_skills_dirs:/ { on = 1; next }
  on && /^[[:space:]]*(#.*)?$/ { next }
  on && /^[[:space:]]+-[[:space:]]/ {
    sub(/^[[:space:]]+-[[:space:]]+/, "")
    sub(/[[:space:]]+#.*$/, "")
    gsub(/^["\047]|["\047]$/, "")
    print
    next
  }
  on { exit }
' "${_CONFIG}")"

SKILLS_GLOBAL=""

while IFS= read -r _GDIR; do
  if [[ "${_GDIR}" == "" ]]; then
    continue
  fi

  # literal ~ from config.yaml is compared on purpose (shellcheck thinks expansion was expected)
  # shellcheck disable=SC2088
  if [[ "${_GDIR}" == "~" || "${_GDIR}" == "~/"* ]]; then
    _GDIR="${HOME}${_GDIR:1}"
  fi

  # one level deep: <dir>/<skill>/SKILL.md (glob follows symlinked skill dirs, e.g. ~/.claude/skills/x -> ~/.agents/skills/x)
  for _FILE in "${_GDIR}"/*/SKILL.md; do
    if [[ -f "${_FILE}" ]]; then
      SKILLS_GLOBAL="${SKILLS_GLOBAL}${_FILE}"$'\n'
    fi
  done
done <<< "${GLOBAL_DIRS}"

export SKILLS_LOCAL
export SKILLS_GLOBAL

# NODE_OPTIONS= : don't let node options of the current project (like --inspect) pollute the output
NODE_OPTIONS="" node "${_DIR}/search.ts" "${@}"
