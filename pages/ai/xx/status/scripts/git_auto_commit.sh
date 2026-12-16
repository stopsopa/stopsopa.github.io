#
# Commit message collected while working: AI (or a human) writes notes to __commits/<branch> and hooks use them
# as the message of the next commit: plain "git commit" = prefilled in the editor, message "." (any GUI) = replaced
# with notes. After the commit the file is deleted. How it works exactly: comments in git_auto_commit/*
#
#   CHECK: 1. core.hooksPath is not set, otherwise git ignores .git/hooks. Not fixed here, hooks_path.sh does it
#          2. both hooks (HOOKS below) from git_auto_commit/ are in .git/hooks: the same content, regular file, readable and executable
#          3. directory __commits in the root of the project exists, is writable and ignored by git
#          4. commit.template is not set: with it notes are not prefilled, and when it points to a missing file
#             plain "git commit" fails
#   FIX:   2. copies missing / different hooks, chmod 755
#          3. mkdir, chmod u+rwx, adds /__commits/ to .git/info/exclude (private, .gitignore of the project is not touched)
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

HOOKS=("prepare-commit-msg" "post-commit")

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

# sets REASON, HOOKS_DIR, NOTES_DIR and EXCLUDE, returns 0 = as expected, 1 = fix is needed, 2 = can't be checked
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

  # fails also inside of .git and in a bare repository
  if ! NOTES_DIR="$(git rev-parse --show-toplevel 2> /dev/null)"; then

    REASON="not a git repository"

    return 2
  fi

  NOTES_DIR="${NOTES_DIR}/__commits"

  # common dir: in linked worktree hooks are in .git of the main one, notes are in the worktree
  HOOKS_DIR="$(git rev-parse --git-common-dir)"
  EXCLUDE="${HOOKS_DIR}/info/exclude"
  HOOKS_DIR="${HOOKS_DIR}/hooks"

  # any scope, also global: exit code decides, the value might be empty
  if VALUE="$(git config --get core.hooksPath)"; then

    REASON="core.hooksPath is set to >${VALUE}<, remove it first"

    return 2
  fi

  for HOOK in "${HOOKS[@]}"; do

    STATE="$(hook_state "${HOOK}")"

    if [[ "${STATE}" != "ok" ]]; then

      PROBLEMS="${PROBLEMS}, ${HOOK} ${STATE}"
    fi
  done

  if [[ ! -d "${NOTES_DIR}" ]]; then

    PROBLEMS="${PROBLEMS}, no __commits directory"
  elif [[ ! -r "${NOTES_DIR}" || ! -w "${NOTES_DIR}" || ! -x "${NOTES_DIR}" ]]; then

    PROBLEMS="${PROBLEMS}, __commits not writable"
  fi

  # without it "git add ." would commit the notes
  if ! git check-ignore -q "${NOTES_DIR}/.used"; then

    PROBLEMS="${PROBLEMS}, __commits not ignored by git"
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

function ignore_notes {

  if git check-ignore -q "${NOTES_DIR}/.used"; then

    return 0
  fi

  mkdir -p "$(dirname "${EXCLUDE}")" || fail "can't create directory of EXCLUDE=>${EXCLUDE}<"

  # last line of existing file might have no new line at the end: our line can't be glued to it
  if [[ -s "${EXCLUDE}" && -n "$(tail -c 1 "${EXCLUDE}")" ]]; then

    echo "" >> "${EXCLUDE}" || fail "can't write EXCLUDE=>${EXCLUDE}<"
  fi

  echo "/__commits/" >> "${EXCLUDE}" || fail "can't write EXCLUDE=>${EXCLUDE}<"

  echo "${GREEN}/__commits/: added to ${EXCLUDE}${RESET}"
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

      mkdir -p "${HOOKS_DIR}" "${NOTES_DIR}" || fail "can't create HOOKS_DIR=>${HOOKS_DIR}< or NOTES_DIR=>${NOTES_DIR}<"

      chmod u+rwx "${NOTES_DIR}" || fail "can't change privileges of NOTES_DIR=>${NOTES_DIR}<"

      ignore_notes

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
