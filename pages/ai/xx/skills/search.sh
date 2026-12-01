
# Search as you type through installed skills (local = current directory, global = home).
#
# Steps:
#   1. list local skills:  npx skills ls --json      (way described in skills/CRUD.md)
#   2. list global skills: npx skills ls -g --json
#   3. hand both jsons (in memory, through env vars, no temporary files) to search.ts living next to this script
#   4. search.ts reads name + description of every skill and shows interactive list:
#        - type to filter (case insensitive fuzzy search in name and description), matching letters are in REVERSE
#        - arrows up / down to move, Enter prints path of selected SKILL.md to stdout, Esc / Ctrl+C exits
#        - paths: global as ~/..., local relative to the current directory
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
#   1 - node or npx not found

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

for _BIN in node npx; do
  if ! command -v "${_BIN}" >/dev/null 2>&1; then
    echo "${0} error: binary _BIN=>${_BIN}< not found (called in _PWD=>${_PWD}<)"
    exit 1
  fi
done

echo "listing skills (local and global) ..." >&2

# NODE_OPTIONS= : don't let node options of the current project (like --inspect) pollute the output
# on failure fall back to empty list - directory without skills is not an error
SKILLS_LOCAL_JSON="$(NODE_OPTIONS= npx skills ls --json 2>/dev/null)" || SKILLS_LOCAL_JSON="[]"
SKILLS_GLOBAL_JSON="$(NODE_OPTIONS= npx skills ls -g --json 2>/dev/null)" || SKILLS_GLOBAL_JSON="[]"

export SKILLS_LOCAL_JSON
export SKILLS_GLOBAL_JSON

NODE_OPTIONS= node "${_DIR}/search.ts" "${@}"
