#
# Commit messages collected while working: AI (or a human) adds them to the queue in .git/__commits/<branch> (commits_manager.sh) and hooks use them
# as the message of the next commit: plain "git commit" = prefilled in the editor, message "." (any GUI) = replaced
# with notes. After the commit the file is deleted. How it works exactly: comments in git_auto_commit/*
#
#   CHECK: 1. core.hooksPath is not set, otherwise git ignores .git/hooks
#          2. both hooks (HOOKS below) from git_auto_commit/ are in .git/hooks: the same content, regular file, readable and executable
#          3. directory .git/__commits exists and is writable
#          4. commit.template is not set: with it notes are not prefilled, and when it points to a missing file
#             plain "git commit" fails
#   FIX:   1. removes it from .git/config (the same fix as in git_0_hooks_path.sh) and prints which hooks stop working with it,
#             e.g. the ones of gitz: pick "gitz" then. Value from global config is never changed, only reported
#          2. copies missing / different hooks, chmod 755
#          3. mkdir, chmod u+rwx
#          4. removes the setting from every scope which has it, also global (affects all repositories).
#             The template file itself is not touched, command restoring the setting is printed
#
# - different hook which is not ours (no "__commits" inside) is not lost: moved to <hook>.before_git_auto_commit,
#   but it is not executed anymore. When such backup already exists: error, nothing is overwritten
#
# Called by ../status.sh, contract of scripts: ../DESING_STATUS.md
#   cd /any/git/repository
#   /bin/bash /path/to/git_auto_commit.sh --label   # prints "ERROR ..." or "CORRECT ...", changes nothing
#   /bin/bash /path/to/git_auto_commit.sh           # fix, safe to repeat. Exit code 0 = done, 1 = error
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
    ;;
  sh)
    _DIR="$( cd "$( dirname "${0}" )" && pwd -P )"
    ;;
  *)
    _DIR="$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd -P )"
    ;;
esac

SOURCE="${_DIR}/git_auto_commit"

HOOKS=("prepare-commit-msg" "post-commit" "commits_manager.sh")

SUBJECT="git auto commit message"

# prints state of one hook: ok, missing, different, not executable
function hook_state {

  local FILE="${HOOKS_DIR}/${1}"

  # -L first: -e is false for a broken symlink
  if [[ -L "${FILE}" ]]; then

    echo "different"
  elif [[ ! -e "${FILE}" ]]; then

    echo "missing"
  elif [[ ! -f "${FILE}" ]]; then

    echo "different"
  elif [[ ! -r "${FILE}" ]]; then

    # content can't be compared, fix of privileges goes first
    echo "not readable"
  elif ! cmp -s "${SOURCE}/${1}" "${FILE}"; then

    echo "different"
  elif [[ ! -x "${FILE}" ]]; then

    echo "not executable"
  else

    echo "ok"
  fi
}

# sets REASON, HOOKS_DIR and NOTES_DIR, returns 0 = as expected, 1 = fix is needed, 2 = can't be checked
function check {

  local HOOK
  local STATE
  local VALUE
  local FILE
  local PROBLEMS=""

  for HOOK in "${HOOKS[@]}"; do

    if [[ ! -f "${SOURCE}/${HOOK}" ]]; then

      REASON="there is no source of the hook =>${SOURCE}/${HOOK}<"

      return 2
    fi
  done

  # common dir: in linked worktree hooks and notes are in .git of the main one
  if ! NOTES_DIR="$(git rev-parse --git-common-dir 2> /dev/null)"; then

    REASON="not a git repository"

    return 2
  fi

  HOOKS_DIR="${NOTES_DIR}/hooks"
  NOTES_DIR="${NOTES_DIR}/__commits"

  # exit code decides, the value might be empty
  if VALUE="$(git config --local --get-all core.hooksPath)"; then

    # more than one value is possible, label has to be one line
    PROBLEMS="${PROBLEMS}, core.hooksPath is set to >${VALUE//$'\n'/, }<"
  elif VALUE="$(git config --get core.hooksPath)"; then

    REASON="core.hooksPath is set to >${VALUE}< outside of .git/config, remove it by hand"

    return 2
  fi

  for HOOK in "${HOOKS[@]}"; do

    STATE="$(hook_state "${HOOK}")"

    if [[ "${STATE}" != "ok" ]]; then

      PROBLEMS="${PROBLEMS}, ${HOOK} ${STATE}"
    fi
  done

  if [[ ! -d "${NOTES_DIR}" ]]; then

    PROBLEMS="${PROBLEMS}, no .git/__commits"
  elif [[ ! -r "${NOTES_DIR}" || ! -w "${NOTES_DIR}" || ! -x "${NOTES_DIR}" ]]; then

    PROBLEMS="${PROBLEMS}, .git/__commits not writable"
  fi

  if VALUE="$(git config --show-scope --get commit.template)"; then

    # --type=path expands ~/, relative path is resolved by git from the root of the repository
    FILE="$(git config --type=path --get commit.template)"

    if [[ -n "${FILE}" && "${FILE}" != /* ]]; then

      FILE="$(git rev-parse --show-toplevel)/${FILE}"
    fi

    # "global<tab>/path" -> "global"
    if [[ -f "${FILE}" ]]; then

      PROBLEMS="${PROBLEMS}, commit.template is set (${VALUE%%$'\t'*} config)"
    else

      PROBLEMS="${PROBLEMS}, commit.template points to missing file (${VALUE%%$'\t'*} config)"
    fi
  fi

  if [[ -n "${PROBLEMS}" ]]; then

    REASON="${PROBLEMS#, }, pick to fix"

    return 1
  fi

  REASON="hooks installed"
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

function install_hook {

  local FILE="${HOOKS_DIR}/${1}"
  local BACKUP="${FILE}.before_git_auto_commit"
  local STATE

  STATE="$(hook_state "${1}")"

  if [[ "${STATE}" = "not readable" ]]; then

    chmod 755 "${FILE}" || fail "can't change privileges of FILE=>${FILE}<"

    echo "${GREEN}${1}: privileges fixed${RESET}"

    STATE="$(hook_state "${1}")"
  fi

  case "${STATE}" in
    ok)

      return 0
      ;;
    "not executable")

      chmod 755 "${FILE}" || fail "can't change privileges of FILE=>${FILE}<"

      echo "${GREEN}${1}: privileges fixed${RESET}"

      return 0
      ;;
    different)

      if [[ -f "${FILE}" && ! -L "${FILE}" ]] && grep -qF "__commits" "${FILE}"; then

        # other version of our hook
        rm -f "${FILE}" || fail "can't remove FILE=>${FILE}<"
      else

        if [[ -e "${BACKUP}" || -L "${BACKUP}" ]]; then

          fail "FILE=>${FILE}< is not our hook and its backup already exists, BACKUP=>${BACKUP}<, resolve it by hand"
        fi

        mv "${FILE}" "${BACKUP}" || fail "can't move FILE=>${FILE}< to BACKUP=>${BACKUP}<"

        echo "${YELLOW}${1}: existing hook is not ours, it is switched off and kept as ${BACKUP}${RESET}"
      fi
      ;;
  esac

  cp "${SOURCE}/${1}" "${FILE}" || fail "can't copy to FILE=>${FILE}<"

  chmod 755 "${FILE}" || fail "can't change privileges of FILE=>${FILE}<"

  echo "${GREEN}${1}: installed${RESET}"
}

function remove_hooks_path {

  local OLD
  local FILE
  local LIST=""

  if ! git config --local --get-all core.hooksPath > /dev/null; then

    return 0
  fi

  # has to be taken before the setting is removed
  OLD="$(git rev-parse --git-path hooks)"

  git config --local --unset-all core.hooksPath || fail "can't remove core.hooksPath from .git/config"

  echo "${GREEN}core.hooksPath: removed from .git/config${RESET}"

  for FILE in "${OLD}"/*; do

    if [[ -f "${FILE}" && -x "${FILE}" && "${FILE}" != *.sample && ! "${OLD}" -ef "${HOOKS_DIR}" ]]; then

      LIST="${LIST}  ${FILE}"$'\n'
    fi
  done

  if [[ -n "${LIST}" ]]; then

    cat <<EEE
${YELLOW}
warning: these hooks are not executed anymore, install them again:
${LIST}
EEE

    if grep -qF "gitz-hook" "${OLD}"/* 2> /dev/null; then

      echo "some of them belong to gitz: pick 'gitz' in this menu before the next commit"
    fi

    printf '%s' "${RESET}"
  fi
}

# the same setting might be in more than one scope: removing one uncovers the next.
# Every pass removes one or fails, so the loop always ends
function remove_template {

  local VALUE
  local SCOPE

  while VALUE="$(git config --show-scope --get commit.template)"; do

    SCOPE="${VALUE%%$'\t'*}"
    VALUE="${VALUE#*$'\t'}"

    git config "--${SCOPE}" --unset-all commit.template \
      || fail "can't remove commit.template, SCOPE=>${SCOPE}< VALUE=>${VALUE}<, defined in: $(git config --show-origin --get commit.template)"

    cat <<EEE
${GREEN}commit.template: removed from ${SCOPE} config${RESET}
${GRAY}to restore: git config --${SCOPE} commit.template "${VALUE}"${RESET}
EEE
  done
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

    check
    CODE="${?}"

    if [[ "${CODE}" = "2" ]]; then

      fail "${REASON}, pwd=>$(pwd)<"
    fi

    if [[ "${CODE}" = "1" ]]; then

      remove_hooks_path

      mkdir -p "${HOOKS_DIR}" "${NOTES_DIR}" || fail "can't create HOOKS_DIR=>${HOOKS_DIR}< or NOTES_DIR=>${NOTES_DIR}<"

      chmod u+rwx "${NOTES_DIR}" || fail "can't change privileges of NOTES_DIR=>${NOTES_DIR}<"

      for HOOK in "${HOOKS[@]}"; do

        install_hook "${HOOK}"
      done

      remove_template

      check || fail "still not in order after the fix: ${REASON}"
    else

      echo "${GREEN}${SUBJECT}: nothing to do, ${REASON}${RESET}"
    fi

    cat <<EEE
${GRAY}
source of hooks: ${SOURCE}
$(ls -ld "${HOOKS[@]/#/${HOOKS_DIR}/}" "${NOTES_DIR}")
notes of current branch: ${NOTES_DIR}/$(git branch --show-current)
${RESET}
EEE

    pause
    ;;
  *)

    echo "${RED}${0} error: unknown argument \${1}=>${1}<, expected --label or nothing${RESET}" >&2

    exit 1
    ;;
esac
