#
# Recreates symlinks .claude/skills/<name> -> ../../.agents/skills/<name> for every skill directory
# found in .agents/skills
# Designed to be executed from any directory - it works on the current working directory
# (.agents/skills and .claude/skills of the directory it was called in), not on the directory of this script.
#
# Registered in pages/ai/xx/skills/xx.ts as command "fix claude links" (menu behind alias "ai" -> skills),
# alias ai='xx --config ".../pages/ai/xx.ts"' - executed in the directory where "ai" was called.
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
# Usage:
#   cd /any/project/directory
#   /bin/bash /path/to/pages/ai/xx/skills/fix-claude-links.sh
#
#   ai skills "fix claude links"
#
# Exit code:
#   0 - all links in sync
#   1 - .agents/skills doesn't exist in current directory or some real file/directory is in the way of a link
#

set -e
set -o pipefail

_PWD="$(pwd)"

GRAY=$'\033[38;5;244m'
RED=$'\033[31m'
GREEN=$'\033[32m'
YELLOW=$'\033[33m'
RESET=$'\033[0m'

SOURCE="${_PWD}/.agents/skills"
TARGET="${_PWD}/.claude/skills"
# target of each link, relative to .claude/skills
LINK_PREFIX="../../.agents/skills"

if [[ ! -d "${SOURCE}" ]]; then
  echo "${0} error: directory with skills SOURCE=>${SOURCE}< doesn't exist (called in _PWD=>${_PWD}<)"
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
