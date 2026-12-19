#
# Which "personal" gitignore file this repository uses (git setting core.excludesFile):
#   - without parameters: prints path of that file (for other scripts)
#   - with --select: interactive switch between the files below
#   - with --select --no-status: the same without step 4, for status/scripts/add_gitignore.sh which is called by status.sh
#   - with --state: one line for other scripts, separated with tabs: current (global, local, keep), declared, path of the file
#
# Created because sometimes one repository needs private ignore rules, which shouldn't land in its
# committed .gitignore nor in the global gitignore shared by all repositories.
#
#   local  - .git/.gitignore_local : private file of this repository, never committed.
#            It REPLACES the global gitignore (git reads only one core.excludesFile),
#            that is why a new file starts as a copy of the global one.
#   global - no core.excludesFile in config of the repository, so git falls back to the global gitignore
#
# Committed .gitignore files and .git/info/exclude work the same way in both cases.
#
# Declaration in ai.md (root of the repository, created if missing): what this repository should use. .git/config doesn't come
# with a clone, ai.md does, so "ai status" can report that the local one is needed but not set:
#
#   # gitignore_source.sh
#
#   local
#
# Steps (2 - 4 only with --select):
#   1. detect global gitignore file and what the repository uses now
#   2. menu (bash/prompt/radio.sh) with the current state preselected, esc = nothing changed.
#      "local" declared in ai.md = local is preselected
#   3. local:  create .git/.gitignore_local as a copy of the global gitignore (existing file is reused as is),
#              git config --local core.excludesFile .git/.gitignore_local
#      global: git config --local --unset-all core.excludesFile
#              (.git/.gitignore_local is NOT removed, it is reused after switching back)
#      both:   section "# gitignore_source.sh" of ai.md is created or updated with the selected value.
#              The rest of ai.md is not touched (it is shared with other tools). "keep" doesn't write anything there
#   4. only when "local" was selected (also when it was in use already): pages/ai/xx/status/status.sh,
#      the menu of checks of the repository ("ai status"). Its exit code is ignored
#
# When core.excludesFile of the repository points to some other file, the menu has a third, preselected option "keep".
#
# There is no confirm (lib.sh) after the menu on purpose: selecting the option is the confirmation
# and it can be reverted by running the script again.
#
# Usage (run from inside of the git repository, any subdirectory):
#
#   FILE="$(/bin/bash pages/ai/xx/git/gitignore_source.sh)"
#       only prints absolute path of the file used now, without new line at the end, nothing is changed.
#       NOTICE: it is the path git is configured to use, the file itself might not exist.
#       Errors go to stderr (exit code 1), so stdout is the path or nothing
#
#   /bin/bash pages/ai/xx/git/gitignore_source.sh --select
#       menu, then reconfigures the repository. Enter straight away = keeps the current setting
#
#   /bin/bash pages/ai/xx/git/gitignore_source.sh --select < /dev/null
#       nobody to ask: current setting is kept
#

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

source "${_DIR}/lib.sh"

# overrides the one from lib.sh: stdout is reserved for the path, error can't be taken for it
function fail {
  echo "${0} error: ${1}" >&2
  exit 1
}

if [[ "${*}" != "" && "${*}" != "--select" && "${*}" != "--select --no-status" && "${*}" != "--state" ]]; then
  fail "unexpected arguments >${*}<, allowed: none (print path), --state or --select [--no-status] (menu)"
fi

# needed only to reach the menu: bash/prompt/radio.sh and pages/ai/xx/status/status.sh
_ROOT="$(cd "${_DIR}/../../../.." && pwd)"

# commit note, see pages/ai/PROMPT.md "Commit notes". Optional: never changes the result of this script
COMMITS_MANAGER="${_DIR}/../status/scripts/git_auto_commit/commits_manager.sh"

require_repo

TOPLEVEL="$(git rev-parse --show-toplevel 2>/dev/null)"

if [[ -z "${TOPLEVEL}" ]]; then
  fail "no working tree here (inside of .git directory?), pwd >${_PWD}<"
fi

# git resolves relative core.excludesFile from the top level directory, the same do we
cd "${TOPLEVEL}" || fail "can't enter TOPLEVEL=>${TOPLEVEL}<"

# ---- step 1: detect

if [[ -d ".git" ]]; then
  # relative on purpose: survives moving the repository and "xx --lock" expects exactly this value
  LOCAL_FILE=".git/.gitignore_local"
else
  # linked worktree or submodule: .git is a file there, so only absolute path works
  LOCAL_FILE="$(cd "$(git rev-parse --git-common-dir)" && pwd -P)/.gitignore_local"
fi

# the file git uses when the repository has no own setting: global config, system config, built in default
GLOBAL_FILE="$(git config --global --includes --type=path --get core.excludesFile 2>/dev/null)"
if [[ -z "${GLOBAL_FILE}" ]]; then
  GLOBAL_FILE="$(git config --system --includes --type=path --get core.excludesFile 2>/dev/null)"
fi
if [[ -z "${GLOBAL_FILE}" ]]; then
  GLOBAL_FILE="${XDG_CONFIG_HOME:-${HOME}/.config}/git/ignore"
fi

AI_FILE="ai.md"
SECTION="gitignore_source.sh"

# prints value from the section of ai.md: first not empty line under the heading, nothing when there is none
function declared {
  if [[ -f "${AI_FILE}" ]]; then
    awk -v section="${SECTION}" '
      { line = $0; gsub(/^[ \t]+|[ \t\r]+$/, "", line) }
      line ~ /^#+[ \t]/ { heading = line; sub(/^#+[ \t]+/, "", heading); inside = (heading == section); next }
      inside && line != "" { print line; exit }
    ' "${AI_FILE}"
  fi
}

# $1 - local or global. Creates ai.md, adds the section or replaces the value in it
function declare_in_ai_md {
  local CONTENT

  if [[ "$(declared)" == "${1}" ]]; then
    return 0
  fi

  if [[ -f "${AI_FILE}" ]] && grep -qE "^[[:space:]]*#+[[:space:]]+${SECTION//./\\.}[[:space:]]*\$" "${AI_FILE}"; then
    # value is replaced, or added when the section is empty
    CONTENT="$(awk -v section="${SECTION}" -v value="${1}" '
      { line = $0; gsub(/^[ \t]+|[ \t\r]+$/, "", line) }
      line ~ /^#+[ \t]/ {
        if (inside && !done) { print value; print ""; done = 1 }
        heading = line; sub(/^#+[ \t]+/, "", heading); inside = (heading == section)
        print
        if (inside && !done) { print ""; }
        next
      }
      inside && !done && line == "" { next }
      inside && !done { print value; done = 1; next }
      { print }
      END { if (inside && !done) { print value } }
    ' "${AI_FILE}")" || fail "can't read AI_FILE=>${AI_FILE}<"
    printf '%s\n' "${CONTENT}" > "${AI_FILE}" || fail "can't write AI_FILE=>${AI_FILE}<"
    echo "${GRAY}section '# ${SECTION}' of ${AI_FILE} updated: ${1}${RESET}"
    return 0
  fi

  if [[ -s "${AI_FILE}" ]]; then
    # last line of existing file might have no new line at the end
    if [[ -n "$(tail -c 1 "${AI_FILE}")" ]]; then
      echo "" >> "${AI_FILE}"
    fi
    echo "" >> "${AI_FILE}"
  fi

  cat <<EEE >> "${AI_FILE}" || fail "can't write AI_FILE=>${AI_FILE}<"
# ${SECTION}

${1}
EEE
  echo "${GRAY}section '# ${SECTION}' added to ${AI_FILE}: ${1}${RESET}"
}

if [[ "${#}" == "0" ]]; then
  # value from any level of config, the same as git does it
  USED="$(git config --type=path --get core.excludesFile 2>/dev/null)"
  USED="${USED:-${GLOBAL_FILE}}"
  if [[ "${USED}" != /* ]]; then
    USED="${TOPLEVEL}/${USED}"
  fi
  printf '%s' "${USED}"
  exit 0
fi

CONFIGURED="$(git config --local --type=path --get core.excludesFile 2>/dev/null)"

if [[ -z "${CONFIGURED}" ]]; then
  CURRENT="global"
elif [[ "${CONFIGURED}" == "${LOCAL_FILE}" || "${CONFIGURED}" == "${TOPLEVEL}/${LOCAL_FILE}" ]]; then
  CURRENT="local"
else
  CURRENT="keep"
fi

if [[ "${1}" == "--state" ]]; then
  USED="${CONFIGURED:-${GLOBAL_FILE}}"
  if [[ "${USED}" != /* ]]; then
    USED="${TOPLEVEL}/${USED}"
  fi
  printf '%s\t%s\t%s\n' "${CURRENT}" "$(declared)" "${USED}"
  exit 0
fi

# ---- step 2: menu

if [[ -f "${LOCAL_FILE}" ]]; then
  LOCAL_COMMENT="${LOCAL_FILE} (exists, will be reused)"
elif [[ -f "${GLOBAL_FILE}" ]]; then
  LOCAL_COMMENT="${LOCAL_FILE} (doesn't exist, will be created as a copy of ${GLOBAL_FILE})"
else
  LOCAL_COMMENT="${LOCAL_FILE} (doesn't exist, will be created empty: there is no ${GLOBAL_FILE} to copy)"
fi

OPTIONS=("local: ${LOCAL_COMMENT}" "global: ${GLOBAL_FILE}")
if [[ "${CURRENT}" == "keep" ]]; then
  OPTIONS+=("keep: leave custom file set in this repository: ${CONFIGURED}")
fi

PRESELECTED="${CURRENT}"
if [[ "$(declared)" == "local" ]]; then
  PRESELECTED="local"
fi

cat <<EEE

repository: ${BOLD}${TOPLEVEL}${RESET}
in use now: ${BOLD}${CURRENT}${RESET} ${GRAY}(${CONFIGURED:-${GLOBAL_FILE}})${RESET}

Which gitignore should this repository use?
EEE

if ! ANSWER="$(/bin/bash "${_ROOT}/bash/prompt/radio.sh" --list <(printf '%s\n' "${OPTIONS[@]}") --preselected <(echo "${PRESELECTED}"))"; then
  fail "nothing selected - nothing changed"
fi

# ---- step 3: reconfigure

case "${ANSWER}" in
  local)
    # also when "local" was in use already: the file might be missing
    if [[ -f "${LOCAL_FILE}" ]]; then
      echo "${GRAY}reusing existing ${LOCAL_FILE}${RESET}"
    elif [[ -f "${GLOBAL_FILE}" ]]; then
      cp "${GLOBAL_FILE}" "${LOCAL_FILE}" || fail "can't copy >${GLOBAL_FILE}< to >${LOCAL_FILE}< - configuration not changed"
      echo "${GRAY}created ${LOCAL_FILE} as a copy of ${GLOBAL_FILE}${RESET}"
    else
      touch "${LOCAL_FILE}" || fail "can't create >${LOCAL_FILE}< - configuration not changed"
      echo "${GRAY}created empty ${LOCAL_FILE}${RESET}"
    fi
    git config --local --replace-all core.excludesFile "${LOCAL_FILE}" || fail "can't set core.excludesFile"
    ;;
  global)
    # unset of not existing setting is an error for git
    if [[ "${CURRENT}" != "global" ]]; then
      git config --local --unset-all core.excludesFile || fail "can't unset core.excludesFile"
    fi
    ;;
  keep)
    ;;
  *)
    fail "unexpected answer >${ANSWER}< - nothing changed"
    ;;
esac

if [[ "${ANSWER}" != "keep" ]]; then
  DECLARED_BEFORE="$(declared)"
  declare_in_ai_md "${ANSWER}"
  if [[ "${DECLARED_BEFORE}" != "${ANSWER}" ]]; then
    echo "chore: declare source of personal gitignore in ai.md" | /bin/bash "${COMMITS_MANAGER}" add --if-changed "${AI_FILE}" || true
  fi
fi

NOW="$(git config --type=path --get core.excludesFile)"

echo "${GREEN}this repository uses: ${ANSWER} (${NOW:-${GLOBAL_FILE}})${RESET}"

# ---- step 4: check the rest of the setup

if [[ "${ANSWER}" == "local" && "${2}" != "--no-status" ]]; then
  echo ""
  # gitignore is switched already, so errors found there are not a failure of this script
  /bin/bash "${_ROOT}/pages/ai/xx/status/status.sh" || true
fi
