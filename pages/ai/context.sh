#
# Companion script of the CONTEXT skill (conversation memory kept in the context directory).
#
# AI creates memory files under random names (conversation_874hf.md) and registers them in
# [context]/names.yaml together with suggested human readable filename.
# This script "settles" these files: renames each file to its suggested filename
# and updates the key in names.yaml, so key and field 'filename' hold the same value.
#
# Works in the directory it was called from (pwd), takes no arguments.
# No dependencies (no yaml parser): names.yaml is processed line by line, only lines with keys are replaced
# and whole settled entries are removed.
#
# Every change is confirmed first (yes / no menu from bash/prompt/radio.sh). Refusing rename skips that file,
# refusing removal of settled entries leaves them in names.yaml, refusing anything else ends the script.
#
# Steps:
#   1. ./ai.md missing -> ask to create it, ask for name of the context directory (Enter = "context"),
#        create ai.md with section "# context directory"
#      ./ai.md exists but without that section (ai.md is shared with other skills, e.g. stopsopa_icons)
#        -> ask to add it, the same question about the name, append the section at the end of ai.md
#   2. find section "# context directory" in ./ai.md and the path under it (error when missing or ambiguous)
#   3. context directory missing -> ask and create it
#      [context]/names.yaml missing -> ask, create it and exit
#   4. for each main key in names.yaml:
#        key == filename             -> "settled"
#        file [context]/key missing  -> "skipped"
#        otherwise                   -> ask, rename file to 'filename', replace the key with it
#                                       and add front matter at the top of the renamed file
#   5. ask once about removing all settled entries (renamed now or in the past) from names.yaml,
#      front matter of their files is added / refreshed first if it differs from names.yaml.
#      Settled entry without a file is left in place.
#
# Front matter added to the renamed file ('filename' and 'description' as they are in names.yaml,
# 'date' = moment of the rename or of the later refresh). Renaming the same file again replaces that block, doesn't stack another one:
#   ---
#   filename: 2026-12-16_19:45:08_conversation_about_ui_popover_element.md
#   description: >
#     Discussion about UI popover components.
#   date: "2026-12-05 18:40:55"
#   ---
#
# Usage:
#   cd /any/project/directory
#   /bin/bash /path/to/pages/ai/context.sh
#   ai context                          # through pages/ai/xx.ts
#
# Example of names.yaml before:
#   conversation_874hf.md:
#     filename: 2026-12-16_19:45:08_conversation_about_ui_popover_element.md
#     description: >
#       Discussion about UI popover components.
#
# and after (file conversation_874hf.md renamed to 2026-12-16_19:45:08_conversation_about_ui_popover_element.md) when removing
# of settled entries was refused:
#   2026-12-16_19:45:08_conversation_about_ui_popover_element.md:
#     filename: 2026-12-16_19:45:08_conversation_about_ui_popover_element.md
#     description: >
#       Discussion about UI popover components.
#
# Next run reports that entry as "settled" and asks about removing it again.
# When removing was accepted the entry is gone, names.yaml lists only files still waiting for rename.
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

# commit note, see pages/ai/PROMPT.md "Commit notes". Optional: never changes the result of this script
COMMITS_MANAGER="${_DIR}/xx/status/scripts/git_auto_commit/commits_manager.sh"

# interactive single choice menu used for all yes / no questions
RADIO="${_ROOT}/bash/prompt/radio.sh"

AI_PATH="${_PWD}/${AI_FILE}"

# regular expressions kept in variables - required for [[ =~ ]] to work the same way in all versions of bash
HEADING_RE='^#+[[:space:]]'
SECTION_RE="^#+[[:space:]]*${SECTION}[[:space:]]*\$"
ITEM_RE='^[[:space:]]*[-*][[:space:]]+(.*[^[:space:]])[[:space:]]*$'
LINK_RE='^\[.*\]\((.+)\)$'
# the key itself can have colons: 2026-12-16_19:45:08_subject.md:
KEY_RE='^([^[:space:]#].*):[[:space:]]*$'
FILENAME_RE='^[[:space:]]+filename[[:space:]]*:[[:space:]]*(.*[^[:space:]])[[:space:]]*$'
QUOTED_RE='^"(.*)"$|^'"'"'(.*)'"'"'$'

# colors only when printing to the terminal (no escape codes in pipes and files)
GRAY=""
RED=""
GREEN=""
YELLOW=""
CYAN=""
RESET=""

if [[ -t 1 ]]; then
  GRAY=$'\033[38;5;244m'
  RED=$'\033[31m'
  GREEN=$'\033[32m'
  YELLOW=$'\033[33m'
  CYAN=$'\033[36m'
  RESET=$'\033[0m'
fi

# stop the script with clear message what is missing
function fail {
  echo "${RED}${0} error: ${1}${RESET}"
  exit 1
}

#
# Prints one line of the report: name of the state in color (padded to the same width) and the message.
#   state "renamed" "a.md -> b.md"      # renamed  : a.md -> b.md
#
# green  : something was changed  (renamed, described, created, removed)
# gray   : nothing to do          (settled, found)
# yellow : not done               (skipped, stopped)
# cyan   : choice of the user     (answer)
#
function state {
  local COLOR="${RESET}"

  case "${1}" in
    renamed|described|created|removed)
      COLOR="${GREEN}"
      CHANGED="1"
      ;;
    settled|found)
      COLOR="${GRAY}"
      ;;
    skipped|stopped)
      COLOR="${YELLOW}"
      ;;
    answer)
      COLOR="${CYAN}"
      ;;
  esac

  printf '%s%-9s%s: %s\n' "${COLOR}" "${1}" "${RESET}" "${2}"
}

# the script ends in many places, so the commit note is added on exit. Exit code stays
CHANGED="0"

function commit_note {
  if [[ "${CHANGED}" == "1" ]]; then
    echo "chore(context): settle names of context files" | /bin/bash "${COMMITS_MANAGER}" add --if-changed "${AI_PATH}" "${CONTEXT_DIR:-${AI_PATH}}" || true
  fi
}

trap commit_note EXIT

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

  state "answer" "${ANSWER}"

  [[ "${ANSWER}" == "yes" ]]
}

# end of the script when user refused change without which there is no point to continue
function stopped {
  state "stopped" "${1}"
  exit 0
}

#
# Asks for name of the context directory and sets CONTEXT_LINK (path to put in ai.md).
# Enter accepts default "context", anything typed replaces it.
# Name of existing file is rejected, existing directory has to be confirmed.
#
function ask_context_link {
  local CONTEXT_NAME=""
  local CONTEXT_CHECK=""

  while [[ -z "${CONTEXT_NAME}" ]]; do
    if ! read -r -p "Name of the context directory [${DEFAULT_CONTEXT}]: " CONTEXT_NAME; then
      fail "no name of the context directory given, ${AI_PATH} not changed"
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
}

#
# step 1: create ai.md if missing, or add section "# context directory" to existing ai.md which doesn't have it
# first question: create ai.md / add the section at all?
# then name of the context directory (see ask_context_link)
#
if [[ -f "${AI_PATH}" ]]; then
  state "found" "${AI_PATH}"

  if ! grep -qiE "${SECTION_RE}" "${AI_PATH}"; then
    if ! confirm "Section '# ${SECTION}' not found in ${AI_PATH}. Add it?"; then
      stopped "section '# ${SECTION}' not added to ${AI_PATH}"
    fi

    ask_context_link

    # existing content stays untouched, $(tail) is empty when the file already ends with new line
    if ! {
      if [[ -s "${AI_PATH}" ]]; then
        if [[ -n "$(tail -c 1 "${AI_PATH}")" ]]; then
          echo ""
        fi
        echo ""
      fi

      cat <<EEE
# ${SECTION}

- [${CONTEXT_LINK}](${CONTEXT_LINK})
EEE
    } >> "${AI_PATH}"; then
      fail "can't add section '# ${SECTION}' to >${AI_PATH}<"
    fi

    state "created" "section '# ${SECTION}' in ${AI_PATH} with context directory '${CONTEXT_LINK}'"
  fi
else
  if ! confirm "${AI_PATH} not found. Create it?"; then
    stopped "${AI_PATH} not created"
  fi

  ask_context_link

  cat <<EEE > "${AI_PATH}"
# ${SECTION}

- [${CONTEXT_LINK}](${CONTEXT_LINK})
EEE

  state "created" "${AI_PATH} with context directory '${CONTEXT_LINK}'"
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

    state "created" "${CONTEXT_DIR}"
  else
    stopped "directory ${CONTEXT_DIR} not created"
  fi
fi

if [[ ! -f "${NAMES_PATH}" ]]; then
  if confirm "Create ${NAMES_PATH}?"; then
    if ! touch "${NAMES_PATH}"; then
      fail "can't create file >${NAMES_PATH}<"
    fi

    state "created" "${NAMES_PATH}, nothing to process"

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
# RENAMED[i] is "1" when the file was renamed in this run
RENAMED=()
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
    state "skipped" "${KEY} - field 'filename' is missing"
    continue
  fi

  if [[ "${KEY}" == "${FILENAME}" ]]; then
    state "settled" "${KEY}"
    continue
  fi

  if [[ "${FILENAME}" == */* ]]; then
    state "skipped" "${KEY} - filename '${FILENAME}' must not contain directory"
    continue
  fi

  if [[ ! -e "${CONTEXT_DIR}/${KEY}" ]]; then
    state "skipped" "${KEY} - file doesn't exist"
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
    state "skipped" "${KEY} - target '${FILENAME}' already exists"
    continue
  fi

  if ! confirm "Rename ${KEY} -> ${FILENAME}?"; then
    state "skipped" "${KEY} - refused by user"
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
  RENAMED[I]="1"

  state "renamed" "${KEY} -> ${FILENAME}"
done

#
# step 4c: ask about removing settled entries (renamed now or in the past, with existing file) from names.yaml,
# then make sure front matter of these files is up to date, because after removal it is the only place
# with the description. Refused = only files renamed in this run get front matter.
#
SETTLED="0"
CLEANUP="0"

for ((I = 0; I < COUNT; I++)); do
  if [[ "${KEYS[I]}" == "${FILENAMES[I]}" && -f "${CONTEXT_DIR}/${KEYS[I]}" ]]; then
    SETTLED="$((SETTLED + 1))"
  fi
done

if [[ "${SETTLED}" != "0" ]]; then
  if confirm "Remove settled entries (${SETTLED}) from ${NAMES_PATH}? Filename and description stay in front matter of the files."; then
    CLEANUP="1"
  else
    state "skipped" "settled entries left in ${NAMES_PATH}"
  fi
fi

for ((I = 0; I < COUNT; I++)); do
  FILENAME="${FILENAMES[I]}"

  if [[ "${KEYS[I]}" != "${FILENAME}" || ! -f "${CONTEXT_DIR}/${FILENAME}" ]]; then
    continue
  fi

  if [[ "${CLEANUP}" != "1" && "${RENAMED[I]}" != "1" ]]; then
    continue
  fi

  TARGET="${CONTEXT_DIR}/${FILENAME}"

  #
  # field 'description' of this entry copied from names.yaml as it is (single line or block like "description: >"
  # with its indented lines), only indentation of the field is removed. Empty when the entry has no description.
  # Line numbers in names.yaml are still valid - above only content of the line with the key was replaced.
  #
  DESCRIPTION="$(awk -v N="${KEY_LINES[I]}" '
    NR <= N { next }
    # next main key = end of this entry
    /^[^[:space:]#]/ { exit }
    FOUND != 1 {
      if ($0 ~ /^[[:space:]]+description[[:space:]]*:/) {
        match($0, /^[[:space:]]+/)
        INDENT = RLENGTH
        print substr($0, INDENT + 1)
        FOUND = 1
      }
      next
    }
    # empty lines are printed only when more lines of the description follow
    /^[[:space:]]*$/ { BLANK = BLANK "\n"; next }
    {
      match($0, /^[[:space:]]*/)
      # line indented the same or less than "description:" = next field
      if (RLENGTH <= INDENT) { exit }
      printf "%s%s\n", BLANK, substr($0, INDENT + 1)
      BLANK = ""
    }
  ' "${NAMES_PATH}")"

  # front matter already holds the same filename and description = keep the file (and its date) untouched
  EXPECTED="---"$'\n'"filename: ${FILENAME}"$'\n'

  if [[ -n "${DESCRIPTION}" ]]; then
    EXPECTED="${EXPECTED}${DESCRIPTION}"$'\n'
  fi

  if [[ "$(cat "${TARGET}")" == "${EXPECTED}date: "* ]]; then
    continue
  fi

  NOW="$(date "+%Y-%m-%d %H:%M:%S")"

  #
  # add front matter (filename, description, date) at the very top of the renamed file.
  # awk prints the content of the file without front matter added by previous rename
  # (leading "---" block with field 'filename'), any other leading "---" block is left in place.
  #
  if ! {
    cat <<EEE
---
filename: ${FILENAME}
EEE

    if [[ -n "${DESCRIPTION}" ]]; then
      echo "${DESCRIPTION}"
    fi

    cat <<EEE
date: "${NOW}"
---

EEE

    awk '
      NR == 1 && $0 == "---" { HEAD = 1; BUF = $0; next }
      HEAD == 1 {
        BUF = BUF "\n" $0
        if ($0 ~ /^filename:/) { OURS = 1 }
        if ($0 == "---") {
          HEAD = 0
          if (OURS == 1) { SKIP_BLANK = 1 } else { print BUF }
        }
        next
      }
      SKIP_BLANK == 1 { SKIP_BLANK = 0; if ($0 == "") { next } }
      { print }
      # "---" block never closed = not a front matter, keep it
      END { if (HEAD == 1) { print BUF } }
    ' "${TARGET}"
  } > "${TARGET}.tmp"; then
    fail "can't generate >${TARGET}.tmp<"
  fi

  if ! mv "${TARGET}.tmp" "${TARGET}"; then
    fail "can't add front matter to >${TARGET}<"
  fi

  state "described" "${FILENAME} - front matter added (date ${NOW})"
done

#
# step 4d: remove settled entries from names.yaml
# At this point front matter of each of these files holds the same filename and description, so nothing is lost.
# From the last entry to the first, so line numbers of entries still to be removed stay valid.
#
if [[ "${CLEANUP}" == "1" ]]; then
  for ((I = COUNT - 1; I >= 0; I--)); do
    KEY="${KEYS[I]}"

    if [[ "${KEY}" != "${FILENAMES[I]}" || ! -f "${CONTEXT_DIR}/${KEY}" ]]; then
      continue
    fi

    # entry = line with the key and everything below it up to the next not indented line
    if ! awk -v N="${KEY_LINES[I]}" '
      NR == N { DROP = 1; next }
      DROP == 1 && /^[^[:space:]]/ { DROP = 0 }
      DROP != 1 { print }
    ' "${NAMES_PATH}" > "${NAMES_PATH}.tmp"; then
      fail "can't generate >${NAMES_PATH}.tmp<"
    fi

    if ! mv "${NAMES_PATH}.tmp" "${NAMES_PATH}"; then
      fail "can't update >${NAMES_PATH}<"
    fi

    state "removed" "${KEY} - entry removed from ${NAMES_FILE}"
  done
fi
