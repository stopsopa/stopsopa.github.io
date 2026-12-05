#
# Companion script of the CONTEXT skill (conversation memory kept in the context directory).
#
# AI creates memory files under random names (conversation_874hf.md) and registers them in
# [context]/names.yaml together with suggested human readable filename.
# This script "settles" these files: renames each file to its suggested filename
# and updates the key in names.yaml, so key and field 'filename' hold the same value.
#
# Works in the directory it was called from (pwd), takes no arguments.
# No dependencies (no yaml parser): names.yaml is processed line by line and only lines with keys are replaced.
#
# Every change is confirmed first (yes / no menu from bash/prompt/radio.sh). Refusing rename skips that file, refusing anything else ends the script.
#
# Steps:
#   1. ./ai.md missing -> ask to create it, ask for name of the context directory (Enter = "context"),
#        create ai.md with section "# context directory"
#   2. find section "# context directory" in ./ai.md and the path under it (error when missing or ambiguous)
#   3. context directory missing -> ask and create it
#      [context]/names.yaml missing -> ask, create it and exit
#   4. for each main key in names.yaml:
#        key == filename             -> "settled"
#        file [context]/key missing  -> "skipped"
#        otherwise                   -> ask, rename file to 'filename' and replace the key with it
#
# Usage:
#   cd /any/project/directory
#   /bin/bash /path/to/pages/ai/context.sh
#   ai context                          # through pages/ai/xx.ts
#
# Example of names.yaml before:
#   conversation_874hf.md:
#     filename: conversation_about_ui_popover_element.md
#     description: >
#       Discussion about UI popover components.
#
# and after (file conversation_874hf.md renamed to conversation_about_ui_popover_element.md):
#   conversation_about_ui_popover_element.md:
#     filename: conversation_about_ui_popover_element.md
#     description: >
#       Discussion about UI popover components.
#
# Next run reports that entry as "settled".
#

AI_FILE="ai.md"
SECTION="context directory"
DEFAULT_CONTEXT="context"
NAMES_FILE="names.yaml"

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

_ROOT="$(cd "${_DIR}/../.." && pwd)"

# interactive single choice menu used for all yes / no questions
RADIO="${_ROOT}/bash/prompt/radio.sh"

AI_PATH="${_PWD}/${AI_FILE}"

# regular expressions kept in variables - required for [[ =~ ]] to work the same way in all versions of bash
HEADING_RE='^#+[[:space:]]'
SECTION_RE="^#+[[:space:]]*${SECTION}[[:space:]]*\$"
ITEM_RE='^[[:space:]]*[-*][[:space:]]+(.*[^[:space:]])[[:space:]]*$'
LINK_RE='^\[.*\]\((.+)\)$'
KEY_RE='^([^[:space:]#][^:]*):[[:space:]]*$'
FILENAME_RE='^[[:space:]]+filename[[:space:]]*:[[:space:]]*(.*[^[:space:]])[[:space:]]*$'
QUOTED_RE='^"(.*)"$|^'"'"'(.*)'"'"'$'

# stop the script with clear message what is missing
function fail {
  echo "${0} error: ${1}"
  exit 1
}

# prints given value without surrounding quotes: "abc" -> abc, 'abc' -> abc
function strip_quotes {
  if [[ "${1}" =~ ${QUOTED_RE} ]]; then
    echo "${BASH_REMATCH[1]}${BASH_REMATCH[2]}"
  else
    echo "${1}"
  fi
}

#
# Ask yes/no question with menu from bash/prompt/radio.sh (arrows + enter, "yes" is the default).
# Every change this script does (creating file / directory, renaming) is confirmed through it.
#   if confirm "Create file?"; then ... fi
#
# esc in the menu ends the whole script.
# NOTICE: when there is nobody to ask (stdin is not a terminal) radio.sh returns "yes" without asking.
#
function confirm {
  local ANSWER=""

  echo ""
  echo "${1}"

  if ! ANSWER="$(/bin/bash "${RADIO}" --list <(printf 'yes\nno\n'))"; then
    fail "question not answered: ${1}"
  fi

  echo "answer   : ${ANSWER}"

  [[ "${ANSWER}" == "yes" ]]
}

# end of the script when user refused change without which there is no point to continue
function stopped {
  echo "stopped  : ${1}"
  exit 0
}

#
# step 1: create ai.md if missing
# first question: create ai.md at all?
# then name of the context directory: Enter accepts default "context", anything typed replaces it.
# Name of existing file is rejected, existing directory has to be confirmed.
#
if [[ -f "${AI_PATH}" ]]; then
  echo "found    : ${AI_PATH}"
else
  if confirm "${AI_PATH} not found. Create it?"; then
    CONTEXT_NAME=""
  else
    stopped "${AI_PATH} not created"
  fi

  while [[ -z "${CONTEXT_NAME}" ]]; do
    if ! read -r -p "Name of the context directory [${DEFAULT_CONTEXT}]: " CONTEXT_NAME; then
      fail "no name of the context directory given, ${AI_PATH} not created"
    fi

    # Enter (or only spaces) = default name
    if [[ -z "${CONTEXT_NAME// /}" ]]; then
      CONTEXT_NAME="${DEFAULT_CONTEXT}"
    fi

    if [[ "${CONTEXT_NAME}" == /* ]]; then
      CONTEXT_CHECK="${CONTEXT_NAME}"
    else
      CONTEXT_CHECK="${_PWD}/${CONTEXT_NAME#./}"
    fi

    if [[ -d "${CONTEXT_CHECK}" ]]; then
      if ! confirm "Directory ${CONTEXT_CHECK} already exists. Use it as context directory?"; then
        CONTEXT_NAME=""
      fi
    elif [[ -e "${CONTEXT_CHECK}" ]]; then
      echo "${CONTEXT_CHECK} exists and it is not a directory, choose another name"
      CONTEXT_NAME=""
    fi
  done

  if [[ "${CONTEXT_NAME}" == /* ]]; then
    CONTEXT_LINK="${CONTEXT_NAME}"
  else
    CONTEXT_LINK="./${CONTEXT_NAME#./}"
  fi

  cat <<EEE > "${AI_PATH}"
# ${SECTION}

- [${CONTEXT_LINK}](${CONTEXT_LINK})
EEE

  echo "created  : ${AI_PATH} with context directory '${CONTEXT_LINK}'"
fi

#
# step 2: find section "# context directory" and the path listed under it
# accepted forms of the list item:
#   - [./context](./context)
#   - ./context
#
AI_CONTENT="$(cat "${AI_PATH}")"

SECTION_FOUND="0"
IN_SECTION="0"
FOUND_COUNT="0"
FOUND_LIST=""
CONTEXT_PATH=""

# IFS= (not "\n") to get every line exactly as it is in the file
while IFS= read -r LINE; do
  if [[ "${IN_SECTION}" == "1" ]]; then
    # next heading = end of the section
    if [[ "${LINE}" =~ ${HEADING_RE} ]]; then
      break
    fi

    if [[ "${LINE}" =~ ${ITEM_RE} ]]; then
      ITEM="${BASH_REMATCH[1]}"

      if [[ "${ITEM}" =~ ${LINK_RE} ]]; then
        ITEM="${BASH_REMATCH[1]}"
      fi

      CONTEXT_PATH="${ITEM}"
      FOUND_COUNT="$((FOUND_COUNT + 1))"
      FOUND_LIST="${FOUND_LIST} >${ITEM}<"
    fi
  else
    LOWER="$(echo "${LINE}" | tr '[:upper:]' '[:lower:]')"

    if [[ "${LOWER}" =~ ${SECTION_RE} ]]; then
      SECTION_FOUND="1"
      IN_SECTION="1"
    fi
  fi
done <<< "${AI_CONTENT}"

if [[ "${SECTION_FOUND}" == "0" ]]; then
  fail "section '# ${SECTION}' not found in >${AI_PATH}<"
fi

if [[ "${FOUND_COUNT}" == "0" ]]; then
  fail "no path under section '# ${SECTION}' in >${AI_PATH}<, expected e.g.: - [./context](./context)"
fi

if [[ "${FOUND_COUNT}" != "1" ]]; then
  fail "more than one path under section '# ${SECTION}' in >${AI_PATH}<:${FOUND_LIST}"
fi

# relative path is resolved against directory of ai.md
if [[ "${CONTEXT_PATH}" == /* ]]; then
  CONTEXT_DIR="${CONTEXT_PATH}"
else
  CONTEXT_DIR="${_PWD}/${CONTEXT_PATH#./}"
fi

if [[ -e "${CONTEXT_DIR}" && ! -d "${CONTEXT_DIR}" ]]; then
  fail "context path >${CONTEXT_DIR}< exists but it is not a directory"
fi

#
# step 3: create context directory if missing, then names.yaml if missing (and end) - each after confirmation
#
NAMES_PATH="${CONTEXT_DIR}/${NAMES_FILE}"

if [[ ! -d "${CONTEXT_DIR}" ]]; then
  if confirm "Create context directory ${CONTEXT_DIR}?"; then
    if ! mkdir -p "${CONTEXT_DIR}"; then
      fail "can't create directory >${CONTEXT_DIR}<"
    fi

    echo "created  : ${CONTEXT_DIR}"
  else
    stopped "directory ${CONTEXT_DIR} not created"
  fi
fi

if [[ ! -f "${NAMES_PATH}" ]]; then
  if confirm "Create ${NAMES_PATH}?"; then
    if ! touch "${NAMES_PATH}"; then
      fail "can't create file >${NAMES_PATH}<"
    fi

    echo "created  : ${NAMES_PATH}, nothing to process"

    exit 0
  else
    stopped "${NAMES_PATH} not created"
  fi
fi

#
# step 4a: collect main keys with their 'filename' field
# KEYS[i], FILENAMES[i] and KEY_LINES[i] (number of the line with the key) describe one entry
#
KEYS=()
FILENAMES=()
KEY_LINES=()
COUNT="0"
LINE_NO="0"

NAMES_CONTENT="$(cat "${NAMES_PATH}")"

while IFS= read -r LINE; do
  LINE_NO="$((LINE_NO + 1))"

  # main key: not indented line ending with colon
  if [[ "${LINE}" =~ ${KEY_RE} ]]; then
    KEYS[COUNT]="$(strip_quotes "${BASH_REMATCH[1]}")"
    FILENAMES[COUNT]=""
    KEY_LINES[COUNT]="${LINE_NO}"
    COUNT="$((COUNT + 1))"
    continue
  fi

  # first 'filename' field after the key
  if [[ "${COUNT}" != "0" && -z "${FILENAMES[COUNT - 1]}" && "${LINE}" =~ ${FILENAME_RE} ]]; then
    FILENAMES[COUNT - 1]="$(strip_quotes "${BASH_REMATCH[1]}")"
  fi
done <<< "${NAMES_CONTENT}"

if [[ "${COUNT}" == "0" ]]; then
  echo "no entries in ${NAMES_PATH}"
fi

#
# step 4b: rename files and update keys
#
for ((I = 0; I < COUNT; I++)); do
  KEY="${KEYS[I]}"
  FILENAME="${FILENAMES[I]}"

  if [[ -z "${FILENAME}" ]]; then
    echo "skipped  : ${KEY} - field 'filename' is missing"
    continue
  fi

  if [[ "${KEY}" == "${FILENAME}" ]]; then
    echo "settled  : ${KEY}"
    continue
  fi

  if [[ "${FILENAME}" == */* ]]; then
    echo "skipped  : ${KEY} - filename '${FILENAME}' must not contain directory"
    continue
  fi

  if [[ ! -e "${CONTEXT_DIR}/${KEY}" ]]; then
    echo "skipped  : ${KEY} - file doesn't exist"
    continue
  fi

  # never overwrite other memory file and never produce duplicated key
  TAKEN="0"

  if [[ -e "${CONTEXT_DIR}/${FILENAME}" ]]; then
    TAKEN="1"
  fi

  for ((J = 0; J < COUNT; J++)); do
    if [[ "${KEYS[J]}" == "${FILENAME}" ]]; then
      TAKEN="1"
    fi
  done

  if [[ "${TAKEN}" == "1" ]]; then
    echo "skipped  : ${KEY} - target '${FILENAME}' already exists"
    continue
  fi

  if ! confirm "Rename ${KEY} -> ${FILENAME}?"; then
    echo "skipped  : ${KEY} - refused by user"
    continue
  fi

  if ! mv "${CONTEXT_DIR}/${KEY}" "${CONTEXT_DIR}/${FILENAME}"; then
    fail "can't rename >${CONTEXT_DIR}/${KEY}< to >${CONTEXT_DIR}/${FILENAME}<"
  fi

  # replace only the line with the key, the rest of names.yaml stays untouched.
  # saved after each rename to keep names.yaml in sync with the directory even if next rename fails
  if ! awk -v N="${KEY_LINES[I]}" -v K="${FILENAME}:" 'NR == N { print K; next } { print }' "${NAMES_PATH}" > "${NAMES_PATH}.tmp"; then
    fail "can't generate >${NAMES_PATH}.tmp<"
  fi

  if ! mv "${NAMES_PATH}.tmp" "${NAMES_PATH}"; then
    fail "can't update >${NAMES_PATH}<"
  fi

  KEYS[I]="${FILENAME}"

  echo "renamed  : ${KEY} -> ${FILENAME}"
done
