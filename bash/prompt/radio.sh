#
# Interactive single choice menu for shell scripts.
# Selected value is printed to stdout. List of options is provided with (required):
#
#   --list <file>  - usually with process substitution: --list <(printf 'yes: one\nno: two\n')
#                    (bash replaces <(...) with path like /dev/fd/63, so normal file works too).
#                    No limit of size - the list is streamed.
#                    NOTICE: <(...) is syntax of bash / zsh, will not work in script executed by plain sh.
#
# The list is NOT accepted through stdin on purpose: stdin has to stay free,
# because it is used to detect if there is somebody to ask (is it a terminal).
#
# Format of the list - one option per line:
#
#   value:comment
#
#   - everything before the FIRST colon is the value - printed to stdout "as is" (no trimming) when selected
#   - everything after the first colon is a comment - only shown in the menu, never returned
#   - value or comment (or both) might be empty
#   - blank lines are ignored
#   - line without colon: whole line is the value (shown as is, returned as is), there is no comment
#   - colon is the default delimiter, other one can be set with env var PROMPT_DELIMITER
#     (any string, also longer than 1 character), then only that one splits and colons are just part of the text
#   - PROMPT_DELIMITER="" (defined but empty) switches splitting off: every line is a value as a whole, no comments
#   - the same value in more than 1 line -> error (exit code 1), message lists duplicated values
#   - no options at all                  -> error (exit code 1)
#
# Behaviour:
#   - first option is the default one, unless --preselected <file> is given:
#     first line of that file (as is, usually --preselected <(echo "no")) is the value of the option
#     which becomes the default: menu opens with it selected and it is returned when there is nobody to ask.
#     Has to match one of the values exactly, otherwise error (exit code 1).
#   - arrows up/down (or k/j) move selection, current option is shown in reverse colors
#     no wrapping around: up on the first and down on the last option does nothing
#   - arrow left jumps to the first option, arrow right to the last one (mac keyboards have no home / end keys).
#     The same do: home / end, g / G, and where the terminal passes it: option (or shift) + arrow up / down
#   - values are rendered in bold as a column: padded to the longest value + 4 spaces, comments start after it
#     (colon is not rendered)
#   - comment longer than available width is wrapped (on spaces) and continues under the comment column,
#     never under the column of values
#   - when the list is higher than the terminal only part of it is shown and it scrolls with the selection,
#     "↑ more" / "↓ more" in the line above / under the list tells there is something hidden
#   - line with controls (move, first/last, select, exit) is always visible under the list
#   - adapts to the size of the terminal, also when it is resized while menu is open (within 1 sec)
#   - enter (or space) confirms current option - so just enter straight away returns the default
#   - esc cancels: nothing printed to stdout, exit code 1 (reacts after 0.2 sec, time needed to tell esc from arrows)
#   - menu is drawn on /dev/tty and keys are read from /dev/tty, because stdout is usually captured by $(...)
#   - when there is nobody to ask nothing is shown and the default value is returned immediately.
#     That is when stdin is not a terminal (CI, cron, something piped in, or forced by caller with < /dev/null)
#   - error messages go to stderr
#   - --help or -h prints this comment to stdout (exit code 0)
#   - called without --list prints this comment to stderr and exits with code 1
#
# Examples (can be called from any directory, just adjust path to the script):
#
#   # --list with heredoc - RESULT will be "yes", "no" or "more"
#   RESULT="$(/bin/bash bash/prompt/radio.sh --list <(cat <<EEE
#   yes: add this or that....
#   no: other comment
#   more: stuff
#   EEE
#   ))"
#
#   # --list with printf
#   RESULT="$(/bin/bash bash/prompt/radio.sh --list <(printf 'yes: add this or that....\nno: other comment\n'))"
#
#   # --list with output of any command and custom delimiter
#   RESULT="$(PROMPT_DELIMITER=";" /bin/bash bash/prompt/radio.sh --list <(git branch --format='%(refname:short);%(subject)'))"
#
#   # --list with long generated list (100 options) - to see scrolling: arrows up/down, home / end (or g / G)
#   RESULT="$(/bin/bash bash/prompt/radio.sh --list <(for I in {1..100}; do echo "option${I}: description ${I}"; done))"
#
#   # --preselected - menu opens with "no" selected, just enter returns "no"
#   RESULT="$(/bin/bash bash/prompt/radio.sh --list <(printf 'yes: one\nno: two\nmore: three\n') --preselected <(echo "no"))"
#
#   # --preselected from variable (printf '%s' is safe for any content)
#   RESULT="$(/bin/bash bash/prompt/radio.sh --list <(printf 'yes: one\nno: two\n') --preselected <(printf '%s' "${LAST_CHOICE}"))"
#
#   # --preselected and nobody to ask - RESULT will be "no" immediately
#   RESULT="$(/bin/bash bash/prompt/radio.sh --list <(printf 'yes: one\nno: two\n') --preselected <(echo "no") < /dev/null)"
#
#   # error: "maybe" is not on the list, exit code 1
#   /bin/bash bash/prompt/radio.sh --list <(printf 'yes: one\nno: two\n') --preselected <(echo "maybe")
#
#   # --list with normal file
#   RESULT="$(/bin/bash bash/prompt/radio.sh --list options.txt)"
#
#   # --list and stdin not a terminal - no menu, RESULT will be "yes" (default) immediately.
#   # This is how caller can skip asking on purpose.
#   RESULT="$(/bin/bash bash/prompt/radio.sh --list <(printf 'yes: one\nno: two\n') < /dev/null)"
#
#   # using the result
#   if [[ "${RESULT}" == "yes" ]]; then
#     echo "confirmed"
#   fi
#
#   # one liner with echo and \n - in bash echo needs -e to turn \n into new line
#   RESULT="$(/bin/bash bash/prompt/radio.sh --list <(echo -e "yes: add this or that....\nno: other comment\nmore: stuff"))"
#
#   # one liner with printf - more portable than echo -e (works the same in bash, sh, zsh)
#   RESULT="$(/bin/bash bash/prompt/radio.sh --list <(printf 'yes: add this or that....\nno: other comment\nmore: stuff\n'))"
#
#   # printf with one option per argument - format '%s\n' is repeated for every argument,
#   # safe when options come from variables (no interpretation of \ or % inside them)
#   RESULT="$(/bin/bash bash/prompt/radio.sh --list <(printf '%s\n' "yes: add this or that...." "no: other comment" "more: ${SOME_VAR}"))"
#
#   # very long comments - to see wrapping: comment continues in next lines, but never under column of values
#   # (make terminal narrower / wider while menu is open to see how it adapts)
#   RESULT="$(/bin/bash bash/prompt/radio.sh --list <(cat <<EEE
#   yes: Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor incididunt ut labore et dolore magna aliqua. Ut enim ad minim veniam, quis nostrud exercitation ullamco laboris nisi ut aliquip ex ea commodo consequat.
#   no: short comment
#   longer-value: Duis aute irure dolor in reprehenderit in voluptate velit esse cillum dolore eu fugiat nulla pariatur. Excepteur sint occaecat cupidatat non proident, sunt in culpa qui officia deserunt mollit anim id est laborum.
#   EEE
#   ))"
#
#   # long list AND long comments together (50 options, each wrapped to few lines) - scrolling of wrapped options
#   RESULT="$(/bin/bash bash/prompt/radio.sh --list <(for I in {1..50}; do echo "option${I}: number ${I} - Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor incididunt ut labore et dolore magna aliqua. Ut enim ad minim veniam, quis nostrud exercitation ullamco laboris."; done))"
#
#   # check exit code: non zero on esc or invalid list of options
#   if ! RESULT="$(/bin/bash bash/prompt/radio.sh --list <(printf 'a:first\nb:second\n'))"; then
#     echo "${0} error: menu failed"
#     exit 1
#   fi
#
#   # empty value and empty comment are allowed, RESULT will be "" or "skip"
#   RESULT="$(/bin/bash bash/prompt/radio.sh --list <(printf ':just continue (default)\nskip:\n'))"
#
#   # only first colon splits, RESULT will be "url"
#   RESULT="$(/bin/bash bash/prompt/radio.sh --list <(printf 'url:http://example.com:8080\nnone:nothing\n'))"
#
#   # error: duplicated value "yes", exit code 1
#   /bin/bash bash/prompt/radio.sh --list <(printf 'yes:one\nno:two\nyes:three\n')
#
#   # error: list piped through stdin is not supported, exit code 1
#   printf 'yes:one\nno:two\n' | /bin/bash bash/prompt/radio.sh
#
#   # lines without colon - just list of values, RESULT will be "apple", "banana" or "cherry"
#   RESULT="$(/bin/bash bash/prompt/radio.sh --list <(printf 'apple\nbanana\ncherry\n'))"
#
#   # mixed - with and without comment
#   RESULT="$(/bin/bash bash/prompt/radio.sh --list <(printf 'yes: with comment\nno\n'))"
#
#   # custom delimiter - RESULT will be "http://a.com" or "http://b.com" (colons are not special anymore)
#   RESULT="$(PROMPT_DELIMITER=";" /bin/bash bash/prompt/radio.sh --list <(printf 'http://a.com;first server\nhttp://b.com;second server\n'))"
#
#   # delimiter switched off - whole lines are values, RESULT will be "http://a.com:8080" or "12:30: lunch"
#   RESULT="$(PROMPT_DELIMITER="" /bin/bash bash/prompt/radio.sh --list <(printf 'http://a.com:8080\n12:30: lunch\n'))"
#
#   # delimiter longer than 1 character
#   RESULT="$(PROMPT_DELIMITER=" => " /bin/bash bash/prompt/radio.sh --list <(printf 'a:b => first\nc:d => second\n'))"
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

# Prints help: the comment block from the top of this file (up to first line not starting with #)
# without leading "# ". So help and examples are maintained in one place only - in that comment.
function usage {
  local LINE
  local EXAMPLES="0"

  while IFS= read -r LINE; do
    if [[ "${LINE}" != "#"* ]]; then
      break
    fi
    LINE="${LINE#"#"}"
    LINE="${LINE# }"

    # Lines after "Examples..." are printed without their 2 spaces of indentation,
    # because indented heredoc (closing EEE not at the beginning of the line) doesn't work
    # when copied and pasted to the terminal.
    if [[ "${EXAMPLES}" == "1" ]]; then
      LINE="${LINE#"  "}"
    elif [[ "${LINE}" == "Examples"* ]]; then
      EXAMPLES="1"
    fi

    printf '%s\n' "${LINE}"
  done < "${_DIR}/${_0}"
}

# file with list of options given with --list, usually /dev/fd/63 produced by <(...)
LIST_FILE=""
# value (first line of file given with --preselected) of the option which should be the default one
PRESELECTED=""
# separate flag because empty PRESELECTED is valid - empty value is allowed
HAS_PRESELECTED="0"

while [[ "${#}" -gt 0 ]]; do
  case "${1}" in
    -h | --help)
      usage
      exit 0
      ;;
    --list)
      if [[ -z "${2}" ]]; then
        echo "${0} error: --list requires a file, usually: --list <(printf 'yes: one\nno: two\n')" >&2
        exit 1
      fi
      LIST_FILE="${2}"
      shift 2
      ;;
    --preselected)
      if [[ -z "${2}" ]]; then
        echo "${0} error: --preselected requires a file, usually: --preselected <(echo \"no\")" >&2
        exit 1
      fi
      if ! [[ -r "${2}" ]]; then
        echo "${0} error: file given with --preselected doesn't exist or is not readable, file=>${2}<" >&2
        exit 1
      fi
      # first line of the file, as is (file without new line at the end is fine too)
      IFS= read -r PRESELECTED < "${2}" || true
      HAS_PRESELECTED="1"
      shift 2
      ;;
    *)
      echo "${0} error: unknown argument >${1}<, see --help" >&2
      exit 1
      ;;
  esac
done

# The list is not read from stdin on purpose - stdin is reserved for detecting if there is somebody to ask
if [[ -z "${LIST_FILE}" ]]; then
  usage >&2
  echo "${0} error: no list of options, --list is required (list piped through stdin is not supported), usually: --list <(printf 'yes: one\nno: two\n'), see help above" >&2
  exit 1
fi

if ! [[ -r "${LIST_FILE}" ]]; then
  echo "${0} error: file given with --list doesn't exist or is not readable, LIST_FILE=>${LIST_FILE}<" >&2
  exit 1
fi

# fd 4 - source of the list of options
exec 4< "${LIST_FILE}"

BOLD=$'\033[1m'
# switches off only bold, leaves reverse colors on
BOLD_OFF=$'\033[22m'
REVERSE=$'\033[7m'
GRAY=$'\033[38;5;244m'
RESET=$'\033[0m'

# Separator between value and comment, any string (also longer than 1 character) is fine.
# Colon only when PROMPT_DELIMITER is not defined at all ("-" not ":-" on purpose):
# PROMPT_DELIMITER="" defined but empty switches splitting off - every line is just a value.
DELIMITER="${PROMPT_DELIMITER-:}"

VALUES=()
COMMENTS=()
COUNT=0
# length of the longest value
MAXLEN=0
LINE_NUMBER=0

# read and validate options from fd 4 (--list file)
# NOTICE: IFS= (not IFS="\n") on purpose - IFS="\n" would strip trailing "n" or "\" from the line
while IFS= read -r LINE <&4 || [[ -n "${LINE}" ]]; do
  LINE_NUMBER="$((LINE_NUMBER + 1))"

  if [[ -z "${LINE//[[:space:]]/}" ]]; then
    continue
  fi

  if [[ -n "${DELIMITER}" && "${LINE}" == *"${DELIMITER}"* ]]; then
    VALUE="${LINE%%"${DELIMITER}"*}"
    COMMENTS+=("${LINE#*"${DELIMITER}"}")
  else
    # no delimiter - whole line is the value, no comment
    VALUE="${LINE}"
    COMMENTS+=("")
  fi

  VALUES+=("${VALUE}")
  COUNT="$((COUNT + 1))"

  if [[ "${#VALUE}" -gt "${MAXLEN}" ]]; then
    MAXLEN="${#VALUE}"
  fi
done

exec 4<&-

if [[ "${COUNT}" == "0" ]]; then
  echo "${0} error: no options provided with --list, expected at least one line in format 'value${DELIMITER}comment'" >&2
  exit 1
fi

# detect duplicated values (nested loop because /bin/bash on mac is 3.2 - no associative arrays)
DUPLICATES=""
for ((I = 0; I < COUNT; I++)); do
  for ((J = 0; J < I; J++)); do
    if [[ "${VALUES[I]}" == "${VALUES[J]}" ]]; then
      if [[ "${DUPLICATES}" != *"  >${VALUES[I]}<"$'\n'* ]]; then
        DUPLICATES="${DUPLICATES}  >${VALUES[I]}<"$'\n'
      fi
      break
    fi
  done
done

if [[ -n "${DUPLICATES}" ]]; then
  cat <<EEE >&2
${0} error: duplicated values (part before first delimiter >${DELIMITER}<) found in the list:
${DUPLICATES}
EEE
  exit 1
fi

SEL=0

# --preselected: default is the option with that value instead of the first one
if [[ "${HAS_PRESELECTED}" == "1" ]]; then
  FOUND="0"
  for ((I = 0; I < COUNT; I++)); do
    if [[ "${VALUES[I]}" == "${PRESELECTED}" ]]; then
      SEL="${I}"
      FOUND="1"
      break
    fi
  done

  if [[ "${FOUND}" == "0" ]]; then
    echo "${0} error: value given with --preselected is not on the list of options, PRESELECTED=>${PRESELECTED}<" >&2
    exit 1
  fi
fi

# Is there a human to ask? stdin has to be a terminal.
# Also /dev/tty has to be available because the menu is drawn there.
INTERACTIVE="0"
if [[ -t 0 ]] && (: <>/dev/tty) 2>/dev/null; then
  INTERACTIVE="1"
fi

# nobody to ask - return default without asking
if [[ "${INTERACTIVE}" == "0" ]]; then
  printf '%s\n' "${VALUES[SEL]}"
  exit 0
fi

exec 3<>/dev/tty

# bring back cursor and line wrapping no matter how we leave the script
function cleanup {
  # interrupted while terminal settings were changed for reading escape sequence
  if [[ -n "${SAVED_STTY}" ]]; then
    stty "${SAVED_STTY}" <&3
  fi
  printf '\033[?7h\033[?25h' >&3
}
trap cleanup EXIT
trap 'exit 130' INT TERM

# source of padding: "${SPACES:0:5}" gives 5 spaces
# (not printf '%-10s' because bash 3.2 pads by bytes, which breaks alignment of utf8 text)
SPACES="$(printf '%*s' 1000 '')"

# current size of the terminal
ROWS=24
COLS=80

# The menu is rendered from "display lines": one option takes 1 or more of them (wrapped comment).
# All are ready to print and padded with spaces to the same width.
#   DLINES - display lines
#   DOPT   - index of the option given display line belongs to
#   OSTART - index of the first display line of given option
#   OEND   - index of the last display line of given option
DLINES=()
DOPT=()
OSTART=()
OEND=()
# number of display lines
TOTAL=0
# COLS for which display lines were built
LAYOUT_COLS=0
# index of the first visible display line (scroll position)
TOP=0
# number of terminal lines taken by the last render
DRAWN=0
# terminal size used by the last render
LAST_ROWS=0
LAST_COLS=0

# Sets ROWS and COLS to current size of the terminal (24x80 when can't be determined)
function read_size {
  local SIZE

  SIZE="$(stty size <&3 2>/dev/null)"
  ROWS="${SIZE% *}"
  COLS="${SIZE#* }"

  if ! [[ "${ROWS}" =~ ^[1-9][0-9]*$ && "${COLS}" =~ ^[1-9][0-9]*$ ]]; then
    ROWS=24
    COLS=80
  fi
}

# Splits text ${1} to lines not longer than ${2} characters, result in array CHUNKS (at least one element).
# Breaks on whitespaces (sequence of whitespaces is rendered as one space, leading ones are removed),
# word longer than the line is cut.
function wrap {
  local TEXT="${1}"
  local W="${2}"
  local WORDS=()
  local WORD
  local CUR=""

  CHUNKS=()

  read -ra WORDS <<< "${TEXT}"

  for WORD in "${WORDS[@]}"; do
    while [[ "${#WORD}" -gt "${W}" ]]; do
      if [[ -n "${CUR}" ]]; then
        CHUNKS+=("${CUR}")
        CUR=""
      fi
      CHUNKS+=("${WORD:0:W}")
      WORD="${WORD:W}"
    done

    if [[ -z "${CUR}" ]]; then
      CUR="${WORD}"
    elif [[ "$((${#CUR} + 1 + ${#WORD}))" -le "${W}" ]]; then
      CUR="${CUR} ${WORD}"
    else
      CHUNKS+=("${CUR}")
      CUR="${WORD}"
    fi
  done

  if [[ -n "${CUR}" || "${#CHUNKS[@]}" == "0" ]]; then
    CHUNKS+=("${CUR}")
  fi
}

# Builds display lines (see DLINES above) for current COLS:
#   " ○ " + bold value padded to the longest value + 4 spaces + comment
# next lines of wrapped comment are indented to the comment column.
function layout {
  local I
  local C
  local CHUNK
  local PADDED
  # width of column with values
  local VALW="$((MAXLEN + 4))"
  # width of column with comments: terminal - " ○ " - values - space at the end - 1 spare column
  local TEXTW="$((COLS - 3 - VALW - 2))"
  local INDENT

  # terminal too narrow - lines will be just cut on the right (line wrapping of terminal is off)
  if [[ "${TEXTW}" -lt 10 ]]; then
    TEXTW=10
  fi

  INDENT="${SPACES:0:$((3 + VALW))}"

  DLINES=()
  DOPT=()
  OSTART=()
  OEND=()

  for ((I = 0; I < COUNT; I++)); do
    wrap "${COMMENTS[I]}" "${TEXTW}"

    OSTART[I]="${#DLINES[@]}"

    for ((C = 0; C < ${#CHUNKS[@]}; C++)); do
      CHUNK="${CHUNKS[C]}"
      PADDED="${CHUNK}${SPACES:0:$((TEXTW - ${#CHUNK}))} "

      if [[ "${C}" == "0" ]]; then
        DLINES+=(" ○ ${BOLD}${VALUES[I]}${BOLD_OFF}${SPACES:0:$((VALW - ${#VALUES[I]}))}${PADDED}")
      else
        DLINES+=("${INDENT}${PADDED}")
      fi
      DOPT+=("${I}")
    done

    OEND[I]="$((${#DLINES[@]} - 1))"
  done

  TOTAL="${#DLINES[@]}"
  LAYOUT_COLS="${COLS}"
}

# Renders the menu for current ROWS, COLS and SEL, painting over the previous render:
#   line above (empty or "↑ more"), visible part of the list (current option in reverse colors),
#   line under (empty or "↓ more").
# Everything is sent to the terminal in one go to avoid flickering.
function draw {
  local L
  local H
  local OUT=""
  local ABOVE=""
  local UNDER=""

  if [[ "${COLS}" != "${LAYOUT_COLS}" ]]; then
    layout
  fi

  # height of visible part of the list: terminal - line above - line under - line with controls - line for cursor
  H="$((ROWS - 4))"
  if [[ "${H}" -lt 1 ]]; then
    H=1
  fi
  if [[ "${H}" -gt "${TOTAL}" ]]; then
    H="${TOTAL}"
  fi

  # scroll to keep current option visible (its first line wins when the option is higher than the list)
  if [[ "${OEND[SEL]}" -ge "$((TOP + H))" ]]; then
    TOP="$((OEND[SEL] - H + 1))"
  fi
  if [[ "${OSTART[SEL]}" -lt "${TOP}" ]]; then
    TOP="${OSTART[SEL]}"
  fi
  if [[ "${TOP}" -gt "$((TOTAL - H))" ]]; then
    TOP="$((TOTAL - H))"
  fi

  if [[ "${TOP}" -gt 0 ]]; then
    ABOVE="${GRAY}   ↑ more${RESET}"
  fi
  if [[ "$((TOP + H))" -lt "${TOTAL}" ]]; then
    UNDER="${GRAY}   ↓ more${RESET}"
  fi

  # go back to the first line of previous render
  if [[ "${DRAWN}" -gt 0 ]]; then
    OUT+=$'\033['"${DRAWN}A"
  fi

  # clear everything from here to the end of the screen
  OUT+=$'\r\033[J'"${ABOVE}"$'\n'

  for ((L = TOP; L < TOP + H; L++)); do
    if [[ "${DOPT[L]}" == "${SEL}" ]]; then
      # the same ○ as in other rows on purpose - reverse colors invert it, so it looks filled (checked)
      OUT+="${REVERSE}${DLINES[L]}${RESET}"$'\n'
    else
      OUT+="${DLINES[L]}"$'\n'
    fi
  done

  OUT+="${UNDER}"$'\n'

  # controls - always visible, no matter how the list is scrolled
  OUT+="${GRAY} ↑/↓ move   ←/→ first/last   space or enter select   esc exit${RESET}"$'\n'

  printf '%s' "${OUT}" >&3

  DRAWN="$((H + 3))"
  LAST_ROWS="${ROWS}"
  LAST_COLS="${COLS}"
}

# hide cursor, disable line wrapping (wrapped lines would break redraw)
printf '\033[?25l\033[?7l' >&3

read_size
draw

while true; do
  KEY=""

  # 1 sec timeout only to have a chance to notice that the terminal was resized
  if ! IFS= read -rsn1 -t 1 KEY <&3; then
    read_size
    if [[ "${ROWS}" != "${LAST_ROWS}" || "${COLS}" != "${LAST_COLS}" ]]; then
      draw
    fi
    continue
  fi

  case "${KEY}" in
    "" | " ")
      # enter or space - confirm current option
      break
      ;;
    $'\033')
      # arrows come as ESC [ A / ESC [ B (or ESC O A / ESC O B)
      # home / end as ESC [ H / ESC [ F (or ESC O H / ESC O F, or ESC [ 1 ~ / ESC [ 4 ~, or ESC [ 7 ~ / ESC [ 8 ~)
      #
      # The rest of the sequence is read with dd and timeout of the terminal itself (min 0 time 2 = 0.2 sec),
      # not with read -t, because bash 3.2 (/bin/bash on mac) accepts only whole seconds there
      # and plain esc would react after 1 sec.
      SAVED_STTY="$(stty -g <&3)"
      stty -icanon -echo min 0 time 2 <&3
      REST="$(dd bs=8 count=1 <&3 2>/dev/null)"
      stty "${SAVED_STTY}" <&3
      SAVED_STTY=""
      case "${REST}" in
        "")
          # nothing followed ESC within 0.2 sec - it is plain esc key, cancel
          echo "${0} error: cancelled with esc" >&2
          exit 1
          ;;
        "[A" | "OA") KEY="up" ;;
        "[B" | "OB") KEY="down" ;;
        "[H" | "OH" | "[1~" | "[7~") KEY="home" ;;
        "[F" | "OF" | "[4~" | "[8~") KEY="end" ;;
        # mac keyboards have no home / end keys (and Terminal.app keeps fn + arrows for itself):
        # arrow left = first, arrow right = last
        "[D" | "OD") KEY="home" ;;
        "[C" | "OC") KEY="end" ;;
        # arrow up / down with modifier (option, shift, ctrl - ESC [ 1 ; 3 A and so on) = first / last
        "[1;"[0-9]"A") KEY="home" ;;
        "[1;"[0-9]"B") KEY="end" ;;
      esac
      ;;
    k) KEY="up" ;;
    j) KEY="down" ;;
    g) KEY="home" ;;
    G) KEY="end" ;;
  esac

  # no wrapping around: up on the first and down on the last option does nothing
  case "${KEY}" in
    up)
      if [[ "${SEL}" -gt 0 ]]; then
        SEL="$((SEL - 1))"
      fi
      ;;
    down)
      if [[ "${SEL}" -lt "$((COUNT - 1))" ]]; then
        SEL="$((SEL + 1))"
      fi
      ;;
    home) SEL=0 ;;
    end) SEL="$((COUNT - 1))" ;;
  esac

  draw
done

printf '%s\n' "${VALUES[SEL]}"
