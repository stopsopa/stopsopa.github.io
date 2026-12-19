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
#   4. print report: one line per skill with what was done, summary with counters
#      and result of 'ls -la .claude/skills'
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
COMMITS_MANAGER="${_DIR}/../status/scripts/git_auto_commit/commits_manager.sh"

GRAY=$'\033[38;5;244m'
RED=$'\033[31m'
GREEN=$'\033[32m'
YELLOW=$'\033[33m'
BOLD=$'\033[1m'
RESET=$'\033[0m'

# relative to current directory - used in messages and in final 'ls -la'
SOURCE_REL=".agents/skills"
TARGET_REL=".claude/skills"
SOURCE="${_PWD}/${SOURCE_REL}"
TARGET="${_PWD}/${TARGET_REL}"
# target of each link, relative to .claude/skills
LINK_PREFIX="../../.agents/skills"

if [[ ! -d "${SOURCE}" ]]; then
  echo "${0} error: directory with skills SOURCE=>${SOURCE}< doesn't exist (called in _PWD=>${_PWD}<)"
  exit 1
fi

cat <<EEE

${BOLD}fix claude links${RESET}

  directory:      ${_PWD}
  skills live in: ${SOURCE_REL}/<name>
  links go to:    ${TARGET_REL}/<name> -> ${LINK_PREFIX}/<name>

EEE

# step 1
mkdir -p "${TARGET}"

# counters for the summary
COUNT_OK="0"
COUNT_CREATED="0"
COUNT_RECREATED="0"
COUNT_REMOVED="0"
COUNT_CONFLICT="0"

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
      COUNT_OK="$((COUNT_OK + 1))"
      echo "  ${GRAY}already ok  ${NAME}${RESET}"
    else
      rm "${LINK}"
      ln -s "${EXPECTED}" "${LINK}"
      COUNT_RECREATED="$((COUNT_RECREATED + 1))"
      echo "  ${YELLOW}recreated   ${NAME}${RESET}  (was pointing to ${CURRENT})"
    fi
  elif [[ -e "${LINK}" ]]; then
    # real file or directory - might be the only copy of something, never remove it
    COUNT_CONFLICT="$((COUNT_CONFLICT + 1))"
    echo "  ${RED}CONFLICT    ${NAME}${RESET}  (${TARGET_REL}/${NAME} is a real file/directory, not a link - left untouched, remove or move it manually)"
  else
    ln -s "${EXPECTED}" "${LINK}"
    COUNT_CREATED="$((COUNT_CREATED + 1))"
    echo "  ${GREEN}created     ${NAME}${RESET}"
  fi
done

# step 3: dead links to skills which are no longer in .agents/skills
for LINK in "${TARGET}"/*; do
  if [[ -L "${LINK}" && ! -e "${LINK}" ]]; then
    CURRENT="$(readlink "${LINK}")"
    if [[ "${CURRENT}" == "${LINK_PREFIX}/"* ]]; then
      rm "${LINK}"
      COUNT_REMOVED="$((COUNT_REMOVED + 1))"
      echo "  ${YELLOW}removed     $(basename "${LINK}")${RESET}  (dead link, skill no longer in ${SOURCE_REL})"
    fi
  fi
done

# step 4: report
COUNT_CHANGED="$((COUNT_CREATED + COUNT_RECREATED + COUNT_REMOVED))"

if [[ "${COUNT_CONFLICT}" != "0" ]]; then
  RESULT="${RED}${BOLD}NOT in sync - ${COUNT_CONFLICT} conflict(s) need manual fix, see CONFLICT lines above${RESET}"
elif [[ "${COUNT_CHANGED}" == "0" ]]; then
  RESULT="${GREEN}${BOLD}nothing to do - all links were already in place${RESET}"
else
  RESULT="${GREEN}${BOLD}fixed - links are in sync now${RESET}"
fi

cat <<EEE

  ${RESULT}

  already ok: ${COUNT_OK}
  created:    ${COUNT_CREATED}
  recreated:  ${COUNT_RECREATED}
  removed:    ${COUNT_REMOVED}
  conflicts:  ${COUNT_CONFLICT}

${BOLD}ls -la ${TARGET_REL}${RESET}

EEE

ls -la "${TARGET_REL}"

echo ""

if [[ "${COUNT_CHANGED}" != "0" ]]; then
  echo "chore(skills): recreate links in .claude/skills" | /bin/bash "${COMMITS_MANAGER}" add --if-changed "${TARGET_REL}" || true
fi

if [[ "${COUNT_CONFLICT}" != "0" ]]; then
  echo "${0} error: ${COUNT_CONFLICT} link(s) were not created because real files/directories are in the way in TARGET=>${TARGET}<"
  exit 1
fi
