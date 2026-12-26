#
# gitz (https://github.com/stopsopa/gitz, files encrypted in git) is set up in this clone. The setup doesn't come
# with a clone and without it "git add" silently stores files listed in gitz.sh as plain text.
#
#   CHECK: exit code of "gitz status", only when gitz.sh is in the root of the repository
#   FIX:   1. "gitz init"
#          2. listed file is stored plain (it was added to git before gitz was used, "gitz init" doesn't change that):
#             menu (bash/prompt/radio.sh): no (default, also esc and without terminal) / only stage / stage and commit.
#             Git encrypts the file when it is staged. The commit has only gitz.sh and these files,
#             anything else what is staged stays staged. Never pushes
#          3. prints "gitz status" and what is left to do by hand: push, change the secrets
#
# - current content of the file is staged, so its not committed edits too (the menu tells about them)
# - only new commits are encrypted, plain versions stay in the history: secrets from them have to be changed
# - repository without gitz.sh in its root = CORRECT (gitz is optional, not every repository needs it),
#   picking it still runs "gitz init" which creates that file
# - not everything is fixed here (key not in ssh-agent, encrypted file not pushed yet): stays ERROR
# - fix git_0_hooks_path.sh first: removing core.hooksPath changes the directory where hooks of gitz have to be
# - not to be confused with gitz.sh in root of repositories, that one is the list of files
#
# Called by ../status.sh, contract of scripts: ../DESING_STATUS.md
#   cd /any/git/repository
#   /bin/bash /path/to/gitz.sh --label   # prints "ERROR ..." or "CORRECT ...", changes nothing
#   /bin/bash /path/to/gitz.sh           # fix, safe to repeat. Exit code 0 = done (also: only push is left), 1 = error
#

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

# needed only to reach the menu: bash/prompt/radio.sh
_ROOT="$(cd "${_DIR}/../../../../.." && pwd)"

RADIO="${_ROOT}/bash/prompt/radio.sh"

# commit note, see pages/ai/PROMPT.md "Commit notes". Optional: never changes the result of this script
COMMITS_MANAGER="${_DIR}/git_auto_commit/commits_manager.sh"

COMMIT_MESSAGE="chore(gitz): encrypt files listed in gitz.sh"

RED=$'\033[31m'
GREEN=$'\033[32m'
YELLOW=$'\033[33m'
RESET=$'\033[0m'

# files with the given state of the given version, one in each line
#   stdin: output of "gitz status", ${1}: beginning of the name of the version (staged, last commit, remote), ${2}: state
function files_with {

  sed $'s/\033\\[[0-9;]*m//g' | WHERE="    ${1}" STATE="${2}" awk '
    /^[^ ]/ { file = $0; next }
    index($0, ENVIRON["WHERE"]) == 1 && $NF == ENVIRON["STATE"] { print file }
  '
}

# list of files (one in each line) -> one line for the label
function short_list {

  local COUNT

  COUNT="$(wc -l <<< "${1}" | tr -d ' ')"

  if [[ "${COUNT}" -gt "3" ]]; then

    echo "${COUNT} files"
  else

    echo "${1//$'\n'/, }"
  fi
}

# sets REASON, FAILED (problems of the setup), PLAIN_STAGED, PLAIN_COMMIT, PLAIN_REMOTE (files stored plain there, one in
# each line) and USED (not empty = gitz.sh is present), returns 0 = as expected, 1 = fix is needed, 2 = can't be checked
function check {

  local OUTPUT
  local CODE

  USED=""
  FAILED=""
  PLAIN_STAGED=""
  PLAIN_COMMIT=""
  PLAIN_REMOTE=""

  TOPLEVEL="$(git rev-parse --show-toplevel 2> /dev/null)"

  if [[ -z "${TOPLEVEL}" ]]; then

    REASON="not a git repository"

    return 2
  fi

  # before the test of PATH: repository which doesn't use gitz is fine also on a machine without gitz
  if [[ ! -f "${TOPLEVEL}/gitz.sh" ]]; then

    REASON="not used here (no gitz.sh), pick to run 'gitz init' which creates it"

    return 0
  fi

  USED="1"

  if ! command -v gitz > /dev/null 2>&1; then

    REASON="gitz.sh is present but gitz is not installed (not in PATH)"

    return 2
  fi

  # GITZ_CHECK_RESTART=false: skips slow test of the Keychain, it never changes the exit code
  OUTPUT="$(GITZ_CHECK_RESTART=false gitz status 2>&1 < /dev/null)"
  CODE="${?}"

  if [[ "${CODE}" = "0" ]]; then

    REASON="set up"

    return 0
  fi

  # "FAIL filters: not set up ..." -> "filters", joined with ", "
  FAILED="$(sed -n 's/^FAIL \([^:]*\):.*$/\1/p' <<< "${OUTPUT}")"
  FAILED="${FAILED//$'\n'/, }"

  PLAIN_STAGED="$(files_with "staged " "PLAIN" <<< "${OUTPUT}")"
  PLAIN_COMMIT="$(files_with "last commit " "PLAIN" <<< "${OUTPUT}")"
  PLAIN_REMOTE="$(files_with "remote (" "PLAIN" <<< "${OUTPUT}")"

  # setup first: without it nothing can be encrypted
  if [[ -n "${FAILED}" ]]; then

    REASON="gitz.sh is present but 'gitz status' exit ${CODE} (fails: ${FAILED}), pick to run 'gitz init'"
  elif [[ -n "${PLAIN_STAGED}" ]]; then

    REASON="$(short_list "${PLAIN_STAGED}") stored plain in git, pick to encrypt"
  elif [[ -n "${PLAIN_COMMIT}" ]]; then

    REASON="$(short_list "${PLAIN_COMMIT}") staged encrypted but plain in the last commit, pick to commit"
  elif [[ -n "${PLAIN_REMOTE}" ]]; then

    REASON="$(short_list "${PLAIN_REMOTE}") committed encrypted but still plain on the remote, git push is needed"
  else

    REASON="gitz.sh is present but 'gitz status' exit ${CODE} (fails: listed files), pick to run 'gitz init'"
  fi

  return 1
}

# the menu of status.sh covers the output, so it has to wait until the output is read
function pause {

  if [[ -t 0 ]]; then

    printf '\n%s' "${GREEN}Press any key to continue...${RESET}"

    IFS= read -r -s -n 1

    echo ""
  fi
}

# encrypts listed files which are stored plain: asks, stages them and (when picked) commits. Uses variables set by check
# sets COMMITTED (not empty = commit was created), returns 0 = done, skipped or nothing to do, 1 = git refused
function encrypt {

  local LINE
  local ANSWER
  local OPTIONS
  local EDITED
  local FILES=()

  COMMITTED=""

  while IFS= read -r LINE; do

    # not on the disk: staging would remove it from git
    if [[ -n "${LINE}" && -f "${TOPLEVEL}/${LINE}" ]]; then

      FILES+=("${LINE}")
    fi
  done <<< "$(printf '%s\n' "${PLAIN_STAGED}" "${PLAIN_COMMIT}" | sort -u)"

  if [[ "${#FILES[@]}" = "0" ]]; then

    return 0
  fi

  # names are paths, not patterns. Compared with the index, so only edits which are not staged
  EDITED="$(git --literal-pathspecs -C "${TOPLEVEL}" diff --name-only -- "${FILES[@]}" 2> /dev/null)"

  cat <<EEE
${YELLOW}
listed in gitz.sh but stored PLAIN in git (staged or in the last commit):

$(printf '  %s\n' "${FILES[@]}")

Git encrypts them when they are staged again. Files on the disk stay plain.
${EDITED:+
these have edits which are not staged, they will be included:

${EDITED}
}${RESET}
encrypt? (esc = no)

EEE

  OPTIONS="no: change nothing"

  if [[ -n "${PLAIN_STAGED}" ]]; then

    OPTIONS="${OPTIONS}"$'\n'"stage: stage gitz.sh and these files, commit it yourself"
  fi

  OPTIONS="${OPTIONS}"$'\n'"commit: stage and commit gitz.sh and these files (no push)"

  # not zero exit code = esc
  if ! ANSWER="$(/bin/bash "${RADIO}" --list <(echo "${OPTIONS}"))"; then

    ANSWER="no"
  fi

  if [[ "${ANSWER}" != "stage" && "${ANSWER}" != "commit" ]]; then

    echo "gitz: skipped, files are still stored plain"

    return 0
  fi

  # --renormalize: without it git skips files which look unchanged. It doesn't add new files, so gitz.sh is separate
  if ! git -C "${TOPLEVEL}" add -- gitz.sh || ! git --literal-pathspecs -C "${TOPLEVEL}" add --renormalize -- "${FILES[@]}"; then

    echo "${RED}${0} error: can't stage files, TOPLEVEL=>${TOPLEVEL}<, git message is above${RESET}" >&2

    return 1
  fi

  # never commit something what is still plain
  check

  if [[ -n "${FAILED}" || -n "${PLAIN_STAGED}" ]]; then

    echo "${RED}${0} error: files are staged but not encrypted, nothing is committed: ${REASON}${RESET}" >&2

    return 1
  fi

  echo "${GREEN}gitz: staged encrypted${RESET}"

  if [[ "${ANSWER}" = "commit" ]]; then

    if ! git --literal-pathspecs -C "${TOPLEVEL}" commit -m "${COMMIT_MESSAGE}" -- gitz.sh "${FILES[@]}"; then

      echo "${RED}${0} error: commit failed, files stay staged encrypted, TOPLEVEL=>${TOPLEVEL}<, git message is above${RESET}" >&2

      return 1
    fi

    COMMITTED="1"

    echo "${GREEN}gitz: committed${RESET}"
  fi

  cat <<EEE
${YELLOW}
plain versions of these files stay in older commits. If they were pushed: change the secrets which are in them.
${RESET}
EEE
}

function fail {

  echo "${RED}${0} error: ${1}${RESET}" >&2

  pause

  exit 1
}

case "${1}" in
  --label)

    if check; then

      echo "CORRECT gitz: ${REASON}"
    else

      echo "ERROR   gitz: ${REASON}"
    fi
    ;;
  "")

    check
    CODE="${?}"

    if [[ "${CODE}" = "2" ]]; then

      fail "${REASON}, pwd=>$(pwd)<"
    fi

    # no gitz.sh is CORRECT (code 0), but picking it means: start to use gitz here
    if [[ "${CODE}" = "1" || -z "${USED}" ]]; then

      command -v gitz > /dev/null 2>&1 || fail "gitz is not installed (not in PATH)"

      gitz init || fail "'gitz init' failed, pwd=>$(pwd)<"

      # what is left after init: files stored plain. Not asked when the setup is broken, git can't encrypt then
      check

      ENCRYPT_FAILED=""
      COMMITTED=""

      if [[ -z "${FAILED}" ]]; then

        encrypt || ENCRYPT_FAILED="1"
      fi

      # committed already = nothing to report
      if [[ -z "${COMMITTED}" ]]; then

        echo "chore(gitz): set up gitz.sh" | /bin/bash "${COMMITS_MANAGER}" add --if-changed "${TOPLEVEL}/gitz.sh" || true

        # index is different than the last commit and nothing is plain in it = encrypted and waiting for a commit
        if [[ -z "${PLAIN_STAGED}" && -n "${PLAIN_COMMIT}" ]]; then

          echo "${COMMIT_MESSAGE}" | /bin/bash "${COMMITS_MANAGER}" add || true
        fi
      fi

      echo ""

      if [[ -n "${ENCRYPT_FAILED}" ]]; then

        fail "files are not encrypted, see above"
      fi
    fi

    if ! gitz status; then

      check

      if [[ -n "${FAILED}" || -n "${PLAIN_STAGED}" || -n "${PLAIN_COMMIT}" || -z "${PLAIN_REMOTE}" ]]; then

        fail "'gitz status' still reports problems, see above"
      fi

      cat <<EEE
${YELLOW}
everything is encrypted here, only the remote has plain files. Left to do by hand:

  git push
${RESET}
EEE
    fi

    pause
    ;;
  *)

    echo "${RED}${0} error: unknown argument \${1}=>${1}<, expected --label or nothing${RESET}" >&2

    exit 1
    ;;
esac
