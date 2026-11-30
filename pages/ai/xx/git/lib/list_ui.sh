
#
# Interactive list for the terminal: one function list_ui, to be sourced (not executed) by other scripts
# of this directory (select_commits_from_list.sh, select_commits_checkboxes.sh).
# Pure bash (works in /bin/bash 3.2 of macOS), no node, no other files needed.
#
# Features:
#   - rows are numbered
#   - nothing wraps: rows longer than the terminal are cut, moving above the first / below the last row
#     stops there (no jump to the other end)
#   - list longer than the terminal is scrolled
#   - whole interface is drawn on /dev/tty and keys are read from /dev/tty, so the caller can be
#     executed in "$( ... )" and keep stdout for its result. List is removed from the screen at the end.
#
# Keys:
#   up / k, down / j     one row
#   page up, page down   one screen
#   home / g, end / G    first / last row
#   space                (multi mode) check / uncheck the row
#   a                    (multi mode) check all / uncheck all
#   enter                confirm
#   esc / q              abort
#
# Input (global variables):
#   UI_LABELS   array with rows to show
#   UI_TITLE    line shown above the list
#   UI_MODE     "single" (default) - pick one row, "multi" - checkboxes
#   UI_CURSOR   index of the row selected at the beginning (default 0)
#   UI_ANCHOR   (single mode, optional) index of a row: all rows between it and the selected one are marked,
#               to show a range when the second end of it is being picked
#
# Output (global variables):
#   UI_CURSOR   index of the row selected when enter was pressed
#   UI_CHECKED  (multi mode) array of the same size as UI_LABELS: "1" checked, "0" not checked
#   return code: 0 confirmed, 1 aborted or no terminal
#
# Usage:
#
#   source "${_DIR}/list_ui.sh"
#
#   UI_LABELS=("first" "second" "third")
#   UI_TITLE="Pick one"
#   UI_MODE="single"
#   UI_CURSOR="0"
#   UI_ANCHOR=""
#   if list_ui; then
#     echo "picked >${UI_LABELS[${UI_CURSOR}]}<"
#   fi
#
#   UI_MODE="multi"
#   if list_ui; then
#     for I in "${!UI_LABELS[@]}"; do
#       if [[ "${UI_CHECKED[${I}]}" == "1" ]]; then
#         echo "checked >${UI_LABELS[${I}]}<"
#       fi
#     done
#   fi
#

function list_ui {
  local GRAY=$'\033[38;5;244m'
  local GREEN=$'\033[32m'
  local YELLOW=$'\033[33m'
  local BOLD=$'\033[1m'
  local RESET=$'\033[0m'

  local COUNT="${#UI_LABELS[@]}"
  local MODE="${UI_MODE:-single}"
  local CURSOR="${UI_CURSOR:-0}"
  local WIDTH="${#COUNT}"
  local ROWS=""
  local COLS=""
  local VISIBLE=""
  local TOP="0"
  local FIRST="1"
  local CHECKED_COUNT="0"
  local I KEY SEQ BUF ROW NUM MARK POINTER COLOR LO HI HELP TARGET

  if [[ "${COUNT}" == "0" ]]; then
    return 1
  fi

  # keys are read from the terminal directly - stdin of the caller might be something else
  if ! exec 3</dev/tty; then
    return 1
  fi

  read -r ROWS COLS <<< "$(stty size <&3 2>/dev/null)"
  if [[ ! "${ROWS}" =~ ^[0-9]+$ || "${ROWS}" == "0" ]]; then
    ROWS="24"
  fi
  if [[ ! "${COLS}" =~ ^[0-9]+$ || "${COLS}" == "0" ]]; then
    COLS="80"
  fi

  # title + rows + help line have to fit on one screen, otherwise redrawing breaks
  VISIBLE="$((ROWS - 4))"
  if [[ "${VISIBLE}" -lt 3 ]]; then
    VISIBLE="3"
  fi
  if [[ "${VISIBLE}" -gt "${COUNT}" ]]; then
    VISIBLE="${COUNT}"
  fi

  UI_CHECKED=()
  for I in "${!UI_LABELS[@]}"; do
    UI_CHECKED+=("0")
  done

  if [[ "${MODE}" == "multi" ]]; then
    HELP="up/down, pgup/pgdn, home/end, space check, a all, enter confirm, esc abort"
  else
    HELP="up/down, pgup/pgdn, home/end, enter pick, esc abort"
  fi

  # autowrap off: safety net for characters wider than one column (rows are cut by number of characters)
  printf '\033[?7l' > /dev/tty

  while true; do
    if [[ "${CURSOR}" -lt 0 ]]; then
      CURSOR="0"
    fi
    if [[ "${CURSOR}" -gt "$((COUNT - 1))" ]]; then
      CURSOR="$((COUNT - 1))"
    fi

    # keep selected row inside of the visible window
    if [[ "${CURSOR}" -lt "${TOP}" ]]; then
      TOP="${CURSOR}"
    elif [[ "${CURSOR}" -ge "$((TOP + VISIBLE))" ]]; then
      TOP="$((CURSOR - VISIBLE + 1))"
    fi

    LO="-1"
    HI="-1"
    if [[ "${MODE}" == "single" && -n "${UI_ANCHOR}" ]]; then
      LO="${UI_ANCHOR}"
      HI="${CURSOR}"
      if [[ "${LO}" -gt "${HI}" ]]; then
        LO="${CURSOR}"
        HI="${UI_ANCHOR}"
      fi
    fi

    # whole frame is collected and printed at once (no flickering)
    BUF=""
    if [[ "${FIRST}" == "0" ]]; then
      # back to the first line of the previous frame
      BUF=$'\033['"$((VISIBLE + 2))"'A'
    fi
    FIRST="0"

    BUF+=$'\r\033[K'"${BOLD}${UI_TITLE:0:$((COLS - 1))}${RESET}"$'\n'

    for ((I = TOP; I < TOP + VISIBLE; I++)); do
      printf -v NUM '%*d' "${WIDTH}" "$((I + 1))"
      COLOR=""
      if [[ "${MODE}" == "multi" ]]; then
        MARK="[ ]"
        if [[ "${UI_CHECKED[${I}]}" == "1" ]]; then
          MARK="[x]"
          COLOR="${GREEN}"
        fi
      else
        MARK=" "
        if [[ "${I}" -ge "${LO}" && "${I}" -le "${HI}" ]]; then
          MARK="*"
          COLOR="${GREEN}"
        fi
      fi
      POINTER="  "
      if [[ "${I}" == "${CURSOR}" ]]; then
        POINTER="> "
        COLOR="${BOLD}${YELLOW}"
      fi
      ROW="${POINTER}${NUM} ${MARK} ${UI_LABELS[${I}]}"
      BUF+=$'\r\033[K'"${COLOR}${ROW:0:$((COLS - 1))}${RESET}"$'\n'
    done

    ROW="($((CURSOR + 1))/${COUNT}) ${HELP}"
    if [[ "${MODE}" == "multi" ]]; then
      ROW="checked: ${CHECKED_COUNT} ${ROW}"
    fi
    BUF+=$'\r\033[K'"${GRAY}${ROW:0:$((COLS - 1))}${RESET}"$'\n'

    printf '%s' "${BUF}" > /dev/tty

    if ! IFS= read -rsn1 -u 3 KEY; then
      KEY=$'\033'
      SEQ="EOF"
    else
      SEQ=""
    fi

    # Special keys come as escape sequences: ESC [ A, ESC O H, ESC [ 5 ~ ...
    # Rest of the sequence arrives immediately, so after 1 second of silence it was the Esc key itself.
    if [[ "${KEY}" == $'\033' && "${SEQ}" != "EOF" ]]; then
      IFS= read -rsn1 -t 1 -u 3 SEQ
      if [[ "${SEQ}" == "[" || "${SEQ}" == "O" ]]; then
        IFS= read -rsn1 -t 1 -u 3 KEY
        SEQ+="${KEY}"
        while [[ "${KEY}" == [0-9\;] ]]; do
          IFS= read -rsn1 -t 1 -u 3 KEY
          SEQ+="${KEY}"
        done
      fi
      KEY="ESC${SEQ}"
    elif [[ "${SEQ}" == "EOF" ]]; then
      KEY="ESC"
    fi

    case "${KEY}" in
      "ESC[A" | "ESCOA" | k)
        CURSOR="$((CURSOR - 1))"
        ;;
      "ESC[B" | "ESCOB" | j)
        CURSOR="$((CURSOR + 1))"
        ;;
      "ESC[H" | "ESCOH" | "ESC[1~" | "ESC[7~" | g)
        CURSOR="0"
        ;;
      "ESC[F" | "ESCOF" | "ESC[4~" | "ESC[8~" | G)
        CURSOR="$((COUNT - 1))"
        ;;
      "ESC[5~")
        CURSOR="$((CURSOR - VISIBLE))"
        ;;
      "ESC[6~")
        CURSOR="$((CURSOR + VISIBLE))"
        ;;
      " ")
        if [[ "${MODE}" == "multi" ]]; then
          if [[ "${UI_CHECKED[${CURSOR}]}" == "1" ]]; then
            UI_CHECKED[${CURSOR}]="0"
            CHECKED_COUNT="$((CHECKED_COUNT - 1))"
          else
            UI_CHECKED[${CURSOR}]="1"
            CHECKED_COUNT="$((CHECKED_COUNT + 1))"
          fi
        fi
        ;;
      a)
        if [[ "${MODE}" == "multi" ]]; then
          # all checked -> uncheck all, otherwise check all
          TARGET="1"
          if [[ "${CHECKED_COUNT}" == "${COUNT}" ]]; then
            TARGET="0"
          fi
          for I in "${!UI_LABELS[@]}"; do
            UI_CHECKED[${I}]="${TARGET}"
          done
          CHECKED_COUNT="$((TARGET * COUNT))"
        fi
        ;;
      "")
        KEY="ENTER"
        break
        ;;
      "ESC" | q)
        break
        ;;
    esac
  done

  # remove the list from the screen, autowrap back on
  printf '\033[%sA\r\033[J\033[?7h' "$((VISIBLE + 2))" > /dev/tty
  exec 3<&-

  UI_CURSOR="${CURSOR}"

  if [[ "${KEY}" == "ENTER" ]]; then
    return 0
  fi
  return 1
}
