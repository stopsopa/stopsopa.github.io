#
# Shared helpers for interactive git scripts from this directory (reword.sh, fixup.sh, reset.sh, who.sh, squash.sh).
# Created to not repeat the arrow picker, confirmation page and similar in every script.
#
# Not to be executed directly, source it from a script living in the same directory:
#
#   source "${_DIR}/lib.sh"
#
# Provides:
#   colors          GRAY RED GREEN YELLOW BOLD RESET
#   fail            print error in standard format and exit 1
#   require_repo    fail when not inside git repository
#                   (check for clean working tree is a separate script: lib/require_clean.sh)
#   no_merges       fail when there are merge commits in <commit>..HEAD
#   load_commits    fill COMMIT_HASHES + PICK_LABELS from `git log`
#   pick            arrow picker over PICK_LABELS, result (index) in PICKED
#   print_commits   print commits in given color (for the plan graph)
#   edit_message    open git editor on a file, result in MSG
#   recommit        create new commit object (git commit-tree) preserving author of the source commit
#   confirm         MANDATORY for every script which changes something:
#                   prints exact command(s) and asks if proceed, exits when the answer is not y
#
# bash only (arrays, read -n), compatible with bash 3.2 (macOS /bin/bash).
#

GRAY=$'\033[38;5;244m'
RED=$'\033[31m'
GREEN=$'\033[32m'
YELLOW=$'\033[33m'
BOLD=$'\033[1m'
RESET=$'\033[0m'

# prints error in the standard format and stops the script
function fail {
  echo "${0} error: ${1}"
  exit 1
}

function require_repo {
  if ! git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
    fail "not inside git repository, pwd >$(pwd)<"
  fi
}

# no_merges <commit> - rebase would flatten merge commits, so scripts refuse to replay them
function no_merges {
  if [[ "$(git rev-list --min-parents=2 --count "${1}..HEAD")" != "0" ]]; then
    fail "merge commits found between >${1}< and HEAD - not supported"
  fi
}

# format of the label of one commit in the picker (git log placeholders), script can override it before load_commits
COMMIT_FORMAT='%h %s'

#
# load_commits <git log args...>
# Fills COMMIT_HASHES (full hashes) and PICK_LABELS (the same order, newest first).
#
#   load_commits -n 50
#   load_commits --follow -- path/to/file
#
function load_commits {
  COMMIT_HASHES=()
  PICK_LABELS=()
  local H
  local REST
  while read -r H REST; do
    if [[ -n "${H}" ]]; then
      COMMIT_HASHES+=("${H}")
      PICK_LABELS+=("${REST}")
    fi
  done <<<"$(git log --format="%H ${COMMIT_FORMAT}" "${@}")"
}

#
# Reads size of the terminal: PICK_ROWS, PICK_COLS and PICK_WIN (how many elements of the list fit on the screen).
# Called by pick at the beginning and every time the size of the terminal might have changed.
#
function _pick_size {
  local COUNT="${#PICK_LABELS[@]}"
  PICK_COLS="$(tput cols 2>/dev/null)"
  if [[ -z "${PICK_COLS}" ]]; then
    PICK_COLS="80"
  fi
  PICK_ROWS="$(tput lines 2>/dev/null)"
  if [[ -z "${PICK_ROWS}" ]]; then
    PICK_ROWS="24"
  fi
  PICK_WIN="$((PICK_ROWS - 6))"
  if [[ "${PICK_WIN}" -gt "${COUNT}" ]]; then
    PICK_WIN="${COUNT}"
  fi
  if [[ "${PICK_WIN}" -lt 1 ]]; then
    PICK_WIN="1"
  fi
}

# draws visible window of the picker list, selected line highlighted
# PICK_LENS: number of characters of each drawn line, needed to remove the list after resize of the terminal
function _pick_draw {
  local I
  local LABEL
  PICK_LENS=()
  for ((I = PICK_OFFSET; I < PICK_OFFSET + PICK_WIN; I++)); do
    # labels are cut to the terminal width, wrapped line would break redrawing of the list
    LABEL="${PICK_LABELS[${I}]}"
    LABEL="${LABEL:0:$((PICK_COLS - 5))}"
    PICK_LENS+=("$((${#LABEL} + 4))")
    if [[ "${I}" == "${PICKED}" ]]; then
      printf '\033[K%s\n' "${GREEN}${BOLD}> * ${LABEL}${RESET}"
    else
      printf '\033[K%s\n' "${GRAY}  * ${LABEL}${RESET}"
    fi
  done
}

#
# pick <title> [initial index]
# Interactive list over PICK_LABELS: up/down arrows or k/j, enter confirms, q exits the whole script.
# List longer than the terminal is scrolled. Index of the selected element lands in PICKED.
# Resize of the terminal: the list is drawn again for the new size (number of elements = what fits on the screen).
# Size is checked every second while waiting for a key, so it might take up to a second.
#
#   PICK_LABELS=("first" "second")
#   pick "Pick one"
#   echo "${PICK_LABELS[${PICKED}]}"
#
function pick {
  local COUNT="${#PICK_LABELS[@]}"
  local KEY
  local RESIZED
  local BEFORE
  local OLD_SIZE
  local UP
  local LEN
  if [[ "${COUNT}" == "0" ]]; then
    fail "nothing to pick from"
  fi
  PICKED="${2:-0}"
  PICK_OFFSET="0"
  _pick_size

  cat <<EEE

${BOLD}${1}${RESET} (up/down or k/j, enter - confirm, q - quit):

EEE

  while true; do
    # keep selected line inside of the visible window
    if [[ "${PICKED}" -lt "${PICK_OFFSET}" ]]; then
      PICK_OFFSET="${PICKED}"
    fi
    if [[ "${PICKED}" -ge "$((PICK_OFFSET + PICK_WIN))" ]]; then
      PICK_OFFSET="$((PICKED - PICK_WIN + 1))"
    fi
    # terminal got bigger: no empty space under the last element when there are elements above to show
    if [[ "$((PICK_OFFSET + PICK_WIN))" -gt "${COUNT}" ]]; then
      PICK_OFFSET="$((COUNT - PICK_WIN))"
    fi
    _pick_draw

    # Waiting for a key. After every second of silence size of the terminal is checked,
    # when it changed the list is drawn again for the new size.
    RESIZED="0"
    while true; do
      BEFORE="${SECONDS}"
      if IFS= read -rsn1 -t 1 KEY; then
        break
      fi
      # failed straight away: it is not the timeout but end of stdin, handled like enter (as before)
      if [[ "${SECONDS}" == "${BEFORE}" ]]; then
        KEY=""
        break
      fi
      OLD_SIZE="${PICK_ROWS} ${PICK_COLS}"
      _pick_size
      if [[ "${PICK_ROWS} ${PICK_COLS}" != "${OLD_SIZE}" ]]; then
        RESIZED="1"
        break
      fi
    done

    if [[ "${RESIZED}" == "1" ]]; then
      # Remove the old list. Narrower terminal rewraps lines which are on the screen already,
      # so the list might take more rows than it had lines - counted again from lengths of the lines.
      # Never more than height of the screen: the rest is in the scrollback, out of reach.
      UP="0"
      for LEN in "${PICK_LENS[@]}"; do
        LEN="$(((LEN + PICK_COLS - 1) / PICK_COLS))"
        if [[ "${LEN}" -lt 1 ]]; then
          LEN="1"
        fi
        UP="$((UP + LEN))"
      done
      if [[ "${UP}" -gt "$((PICK_ROWS - 1))" ]]; then
        UP="$((PICK_ROWS - 1))"
      fi
      if [[ "${UP}" -gt 0 ]]; then
        printf '\033[%sA' "${UP}"
      fi
      printf '\r\033[J'
      continue
    fi

    # arrows come as escape sequence: ESC [ A (up), ESC [ B (down)
    if [[ "${KEY}" == $'\033' ]]; then
      IFS= read -rsn2 KEY
    fi
    case "${KEY}" in
      "[A" | k)
        if [[ "${PICKED}" -gt 0 ]]; then
          PICKED="$((PICKED - 1))"
        fi
        ;;
      "[B" | j)
        if [[ "${PICKED}" -lt "$((COUNT - 1))" ]]; then
          PICKED="$((PICKED + 1))"
        fi
        ;;
      q)
        echo ""
        exit 0
        ;;
      "")
        break
        ;;
    esac
    # move cursor back to the first line of the list, next iteration redraws it
    printf '\033[%sA' "${PICK_WIN}"
  done
}

#
# print_commits <color> <prefix> <git log args...>
# One line per commit: "<prefix>* <short hash> <subject>". Used to build the plan graph.
#
#   print_commits "${RED}" "- " "${TARGET}..HEAD"
#   print_commits "${GRAY}" "  " -1 "${PARENT}"
#
function print_commits {
  local COLOR="${1}"
  local PREFIX="${2}"
  local LINE
  shift 2
  while read -r LINE; do
    if [[ -n "${LINE}" ]]; then
      echo "${COLOR}${PREFIX}* ${LINE}${RESET}"
    fi
  done <<<"$(git log --format='%h %s' "${@}")"
}

#
# edit_message <file>
# Opens default git editor (git var GIT_EDITOR, usually vi/vim) on the file.
# Normalised message is written back to the file and to MSG. Empty message stops the script.
#
function edit_message {
  local EDITOR_CMD
  EDITOR_CMD="$(git var GIT_EDITOR)"
  # the same way git itself launches the editor (editor command might contain arguments)
  if ! /bin/sh -c "${EDITOR_CMD} \"\$@\"" "${EDITOR_CMD}" "${1}"; then
    fail "editor >${EDITOR_CMD}< exited with error"
  fi
  MSG="$(git stripspace <"${1}")"
  if [[ -z "${MSG}" ]]; then
    fail "empty commit message - aborting"
  fi
  echo "${MSG}" >"${1}"
}

#
# recommit <source commit> <tree> <message file> [parent...]
# Creates new commit object (dangling, changes nothing in the repository) and prints its hash.
# Author and author date are taken from the source commit.
#
#   NEW="$(recommit "${TARGET}" "${TARGET}^{tree}" "${MSG_FILE}" "${PARENT}")"
#
function recommit {
  local SRC="${1}"
  local TREE="${2}"
  local FILE="${3}"
  local ARGS=()
  local P
  shift 3
  for P in "${@}"; do
    ARGS+=(-p "${P}")
  done
  GIT_AUTHOR_NAME="$(git log -1 --format=%an "${SRC}")" \
    GIT_AUTHOR_EMAIL="$(git log -1 --format=%ae "${SRC}")" \
    GIT_AUTHOR_DATE="$(git log -1 --format=%aD "${SRC}")" \
    git commit-tree "${TREE}" "${ARGS[@]}" -F "${FILE}"
}

#
# confirm <command> [command...]
# Prints command(s) exactly the way they will be executed and asks if proceed.
# Anything else than y stops the script (exit 0, nothing changed).
#
#   confirm "${CMD[*]}"
#   confirm "${CMD1[*]}" "${CMD2[*]}"
#
function confirm {
  local LIST=""
  local LINE
  local ANSWER
  for LINE in "${@}"; do
    LIST="${LIST}  ${LINE}"$'\n'
  done
  cat <<EEE

${BOLD}Command to execute:${RESET}

${YELLOW}${LIST}${RESET}
EEE
  read -r -p "Proceed? [y/N]: " ANSWER
  if [[ "${ANSWER}" != "y" && "${ANSWER}" != "Y" ]]; then
    echo "aborted, nothing changed"
    exit 0
  fi
}
