#
# Makes sure directory __linked (repositories linked by "ai linkrepo") is ignored by git in CURRENT DIRECTORY.
# Shared step of all scripts patching IDE (*.patch.sh next to this file), called at their beginning.
# Separate file because it is not about any IDE: every patch needs the same. Design: ../linkrepo.md
#
# Only directory __linked is ignored. __linked.json is not touched on purpose - it can be committed.
#
# Steps:
#   1. no .git in current directory (not a repository, or not its root) -> gray line, exit 0
#   2. git says it is ignored already (git check-ignore: whatever the place and spelling of the rule -
#      .gitignore, .git/info/exclude, global excludes file, "__linked", "/__linked/" ...) -> gray line, exit 0
#   3. not ignored -> question [y/N], y = line "/__linked/" is appended to ./.gitignore (file is created if missing)
#
# Exit code:
#   0 - ignored (was already or just added) or nothing to do (no .git)
#   1 - rejected by the user or can't write .gitignore
#
# Usage:
#   cd /any/project/directory
#   /bin/bash /path/to/pages/ai/xx/linkrepo/linkrepo_ide_patch/add_to_gitignore.sh
#
#   from other patch script (in the same directory):
#   /bin/bash "${_DIR}/add_to_gitignore.sh"
#
GRAY=$'\033[38;5;244m'
RED=$'\033[31m'
GREEN=$'\033[32m'
YELLOW=$'\033[33m'
RESET=$'\033[0m'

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

# needed only to reach the menu: bash/prompt/radio.sh
_ROOT="$(cd "${_DIR}/../../../../.." && pwd)"

_PWD="$(pwd)"

NAME="__linked"

RULE="/${NAME}/"

GITIGNORE="${_PWD}/.gitignore"

if [[ ! -e "${_PWD}/.git" ]]; then

  echo "${GRAY}gitignore: no .git in ${_PWD} - skipping${RESET}"

  exit 0
fi

# path inside of the directory is tested: rule with trailing slash ("__linked/") matches only directories
# and the directory might not exist yet (first run, before anything was linked)
if git -C "${_PWD}" check-ignore -q "${NAME}/x" 2>/dev/null; then

  echo "${GRAY}gitignore: ${NAME} is ignored already${RESET}"

  exit 0
fi

cat <<EEE
${YELLOW}
directory ${NAME} is not ignored by git in ${_PWD}
to add to ${GITIGNORE}:

  ${RULE}
${RESET}
EEE

echo "apply?"

# menu (bash/prompt/radio.sh): "no" is first = default, esc = nothing returned = no
ANSWER="$(/bin/bash "${_ROOT}/bash/prompt/radio.sh" --list <(printf '%s\n' "no: ${GITIGNORE} will not be modified" "yes: add ${RULE} to it"))"

if [[ "${ANSWER}" != "yes" ]]; then

  echo "${0} error: rejected - ${GITIGNORE} is not modified"

  exit 1
fi

# last line of existing file might have no new line at the end: our rule can't be glued to it
if [[ -s "${GITIGNORE}" && -n "$(tail -c 1 "${GITIGNORE}")" ]]; then

  RULE=$'\n'"${RULE}"
fi

if printf '%s\n' "${RULE}" >> "${GITIGNORE}"; then

  echo "${GREEN}gitignore: added to ${GITIGNORE}${RESET}"
else

  echo "${RED}${0} error: can't write GITIGNORE=>${GITIGNORE}<${RESET}"

  exit 1
fi
