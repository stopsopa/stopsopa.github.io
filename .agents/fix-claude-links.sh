#
# Recreates symlinks .claude/skills/<name> -> ../../.agents/skills/<name> for every skill directory
# found in .agents/skills
#
# Purpose: skills are kept in .agents/skills (location shared by many AI agents), but Claude Code looks for
# them only in .claude/skills. Tools like 'npx skills add' create those links only for skills they install,
# so after adding/removing/moving skills by hand the links get out of sync. This script brings them
# back to the proper state no matter what the current situation is. Safe to call many times.
#
# Steps:
#   1. create .claude/skills if missing
#   2. for every directory .agents/skills/<name>:
#        - link is there and correct         -> leave it
#        - link is there but points elsewhere -> recreate it
#        - nothing there                     -> create link
#        - real file/directory is there      -> leave it untouched and report (never deletes real data),
#                                               script ends with exit code 1 then
#   3. remove dead links from .claude/skills which point to not existing .agents/skills/<name>
#      (skill was removed from .agents/skills)
#
# Links are relative (../../.agents/skills/<name>) so they work after moving/cloning the project.
#
# Usage (can be called from any directory):
#
#   /bin/bash .agents/fix-claude-links.sh
#

set -e
set -o pipefail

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

_ROOT="$(cd "${_DIR}/.." && pwd)"

GRAY=$'\033[38;5;244m'
RED=$'\033[31m'
GREEN=$'\033[32m'
YELLOW=$'\033[33m'
RESET=$'\033[0m'

SOURCE="${_ROOT}/.agents/skills"
TARGET="${_ROOT}/.claude/skills"
# target of each link, relative to .claude/skills
LINK_PREFIX="../../.agents/skills"

if [[ ! -d "${SOURCE}" ]]; then
  echo "${0} error: directory with skills SOURCE=>${SOURCE}< doesn't exist"
  exit 1
fi

# step 1
mkdir -p "${TARGET}"

CONFLICTS="0"

# step 2: one link for each directory in .agents/skills
for SKILL_PATH in "${SOURCE}"/*/; do
  # no directories at all: glob stays not expanded
  if [[ ! -d "${SKILL_PATH}" ]]; then
    continue
  fi

  NAME="$(basename "${SKILL_PATH}")"
  LINK="${TARGET}/${NAME}"
  EXPECTED="${LINK_PREFIX}/${NAME}"

  if [[ -L "${LINK}" ]]; then
    CURRENT="$(readlink "${LINK}")"
    if [[ "${CURRENT}" == "${EXPECTED}" ]]; then
      echo "${GRAY}ok        ${NAME}${RESET}"
    else
      rm "${LINK}"
      ln -s "${EXPECTED}" "${LINK}"
      echo "${YELLOW}recreated ${NAME} (was -> ${CURRENT})${RESET}"
    fi
  elif [[ -e "${LINK}" ]]; then
    # real file or directory - might be the only copy of something, never remove it
    CONFLICTS="1"
    echo "${RED}conflict  ${NAME} - LINK=>${LINK}< is not a symlink, left untouched, remove or move it manually${RESET}"
  else
    ln -s "${EXPECTED}" "${LINK}"
    echo "${GREEN}created   ${NAME}${RESET}"
  fi
done

# step 3: dead links to skills which are no longer in .agents/skills
for LINK in "${TARGET}"/*; do
  if [[ -L "${LINK}" && ! -e "${LINK}" ]]; then
    CURRENT="$(readlink "${LINK}")"
    if [[ "${CURRENT}" == "${LINK_PREFIX}/"* ]]; then
      rm "${LINK}"
      echo "${YELLOW}removed   $(basename "${LINK}") (dead link -> ${CURRENT})${RESET}"
    fi
  fi
done

if [[ "${CONFLICTS}" == "1" ]]; then
  echo "${0} error: some links were not created because real files/directories are in the way in TARGET=>${TARGET}<, see 'conflict' lines above"
  exit 1
fi

echo "${0}: links in ${TARGET} are in sync with ${SOURCE}"
