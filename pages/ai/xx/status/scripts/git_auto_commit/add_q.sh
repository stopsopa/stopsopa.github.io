# 
# 
# for this bad boy we need
#   git config --global alias.add-q '!/bin/bash "/Users/szdz/Workspace/SPECIAL_web/SPECIAL_web/pages/ai/xx/status/scripts/git_auto_commit/add_q.sh"'
# 
# to see cat 
#   cat ~/.gitconfig
#   git config --get-regexp '^alias\.'
#   git config --show-origin --get-regexp '^alias\.'
# 
#   warning make sure to have 
#
# # gitz - https://github.com/stopsopa/gitz
# export PATH="${HOME}/.gitz:${PATH}"
# in ~/.any_shell_common.sh
# 
# And line 
#       "~/Library/Application Support/Sublime Merge/Packages/User/Default (OSX).sublime-keymap::$GITS_TARGETDIR/sublime_merge/Default (OSX).sublime-keymap" 
# is ~/Workspace/SPECIAL_storage/SPECIAL_storage/.git/gits.sh important too
# 

#
# Design of the whole flow (keys, hooks, notes): ADD_Q.md. Two modes:
#
# 1. --commit: commits staged changes, or adds them to the last commit when there are no notes
# 2. no --commit: switches the marker in the first line of the last commit message, every run = next state:
#
#   no marker -> 1st marker of the list -> 2nd -> ... -> last one -> no marker
#
# - place of the marker: just after the header of Conventional Commits ("feat:", "fix(ai):", "feat(ai)!:"),
#   "feat(ai): subject" -> "feat(ai): [no ci] subject"
# - no such header (see PREFIX_REGEX): the very beginning of the line, "Merge branch 'a'" -> "[no ci] Merge branch 'a'"
# - marker found at the end of the line (the place used in the past) is moved to the new place
#
# - own list of the project: section "# add_q" of ai.md in the root of the repository, one marker per item, e.g.:
#
#     # add_q
#
#     - [no ci]
#     - q
#
# - no such section (or nothing in it): list.md next to this script, the same section in it. Then the command creating
#   the section is printed at the very end of the output
# - only list items of the section are markers, other text and code blocks in it are ignored
# - markers are used in the order of the list. Empty items, spaces around and repeated ones are ignored.
#   The spaces between the header, the marker and the message are added here
# - the longest matching marker is the current one: "q [skill] ..." is "q [skill]", not "q"
# - more markers in a row (e.g. "[skill] q", not in the list): the first one is the current one, all are replaced
# - first line which is only a marker: goes from the last one straight to the 1st, it can't be empty
# - .github/workflows/pipeline.yml reads markers from the message: " q" at its end or " q " anywhere skips tests,
#   "[skill]" starts the job for skills. WARNING: " q" + new line is not recognised there, so when the message has
#   more lines and the first one is only "feat: q" tests are not skipped ("feat: q subject" is fine)
#
# In this mode only the message is changed (git commit --amend --only): staged changes stay staged, notes stay.
#
# Already pushed commit: --commit refuses to amend it, unless --rewrite-even-when-commit-pushed is given. Switching
# of markers never looks at that. Amended one needs "git push --force-with-lease", never executed here.
#
# Keys in Sublime Merge, through git alias:
#   cmd+s   git add-q --commit
#   cmd+e   git add-q --commit --rewrite-even-when-commit-pushed
#   cmd+d   git add-q
#
# --commit with 2 or more messages in the queue (.git/__commits/<branch>): which of them go to the commit is picked
# in the TUI of commits_manager.sh (COMMITS_MANAGER_TUI.md). This script has no terminal when it is started by a key
# of Sublime Merge, so it opens a window of a terminal and waits for it:
#   1. temporary directory with run.sh: "commits_manager.sh --branch <branch> tui > message; echo ${?} > code"
#   2. window of the terminal running run.sh, see COMMITS_MANAGER_TERMINAL below
#   3. wait until file "code" exists (checked every 0.5 s, no time limit). Window closed by hand (process of run.sh
#      is gone and there is no "code"): the same as nothing picked
#   4. Sublime Merge gets the focus back
#   5. code 0: git commit with "message" (commit failed: the message is put back to the queue),
#      code 2: nothing picked, nothing is committed, anything else: error
# One message in the queue: no window, the commit is created with it at once.
# Nothing is staged (and there is at least one message): no commit is possible, the window shows "commits_manager.sh view":
# the list of waiting messages and the prompt for an AI agent, only to copy them. esc closes it, nothing is committed.
#
# COMMITS_MANAGER_TERMINAL: env var, or (Sublime Merge started from the Dock has no variables of my shell) a line
# COMMITS_MANAGER_TERMINAL="..." of .env in the root of the repository this script lives in:
#   iterm (default)  window of iTerm, profile "commits_manager" when it exists, the default one otherwise.
#                    No iTerm in /Applications: terminal
#   terminal         window of Terminal.app, closed by this script after the TUI ends
#   none             no window: the commit is created with the first message of the queue (the way it was before)
#   anything else    command which opens a window, runs the command put in place of {} and ends with it:
#                    "wezterm start -- {}", "kitty {}", "alacritty -e {}", "ghostty -e {}"
#
# Works on the repository of current directory
#   cd /any/git/repository
#   /bin/bash /path/to/add_q.sh            # next marker. Exit code 0 = done, 1 = error
#   /bin/bash /path/to/add_q.sh --commit   # notes exist: git commit -F [notes] and notes are deleted,
#                                          # no notes: git commit --amend --no-edit
#   /bin/bash /path/to/add_q.sh --commit --rewrite-even-when-commit-pushed   # the same, also for pushed commit
#
# After success a short report on stdout says what was done, one of:
#   new commit, message from notes: [first line]          + list of files
#   --amend (not pushed), message stays: [first line]     + list of files
#   --amend (not pushed), only message: [old] -> [new]     e.g. feat: add popover -> feat: q add popover
# "(not pushed)" is "(even though pushed)" when that was the case, with the command to push it at the end
# Empty lines of the output have one space: Sublime Merge doesn't show really empty ones
# Under every report and every error: list of keys of Sublime Merge, the first code block of section "# help" of ADD_Q.md
#
#   /bin/bash /path/to/add_q.sh --help     # only that list, nothing is changed. Works also outside of a repository
#

# (
# source ~/.any_shell_common.sh
# echo test 
# echo $PATH 
# afplay /System/Library/Sounds/Submarine.aiff
# ) > /Users/szdz/Workspace/SPECIAL_web/SPECIAL_web/pages/ai/xx/status/scripts/git_auto_commit/add_q.txt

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

LIST="${_DIR}/list.md"

# list of keys printed under every output and by --help comes from its section "# help"
HELP="${_DIR}/ADD_Q.md"
QUEUE="${_DIR}/commits_manager.sh"

# Sublime Merge started from the Dock doesn't have it in PATH and hooks of gitz fail then
export PATH="${HOME}/.gitz:${PATH}"

# $1 - markdown file. Prints items of its first section "# add_q": "- q" -> "q", also in backticks: "- `q`"
# Only list items count: other text and code blocks (e.g. an example of such section) are skipped
function markers_from {

  if [[ ! -f "${1}" ]]; then

    return 0
  fi

  awk '
    { line = $0; gsub(/^[ \t]+|[ \t\r]+$/, "", line) }
    line ~ /^(```|~~~)/ { code = !code; next }
    code { next }
    line ~ /^#+[ \t]/ {
      if (inside) { exit }
      sub(/^#+[ \t]+/, "", line)
      inside = (line == "add_q")
      next
    }
    inside && line ~ /^[-*][ \t]+/ {
      sub(/^[-*][ \t]+/, "", line)
      if (line ~ /^`.*`$/) { line = substr(line, 2, length(line) - 2) }
      if (line != "") { print line }
    }
  ' "${1}"
}

# sets MARKERS (array) and MARKERS_SOURCE
function load_markers {

  local LINE
  local MARKER
  local LINES

  MARKERS=()
  MARKERS_SOURCE="ai.md"

  # outside of a repository it is /ai.md, which doesn't exist
  LINES="$(markers_from "$(git rev-parse --show-toplevel 2> /dev/null)/ai.md")"

  if [[ -z "${LINES}" ]]; then

    MARKERS_SOURCE="${LIST}"

    LINES="$(markers_from "${LIST}")"
  fi

  # "read" trims spaces
  while read -r LINE; do

    for MARKER in "${MARKERS[@]}"; do

      if [[ "${MARKER}" = "${LINE}" ]]; then

        LINE=""
      fi
    done

    if [[ -n "${LINE}" ]]; then

      MARKERS+=("${LINE}")
    fi
  done <<< "${LINES}"
}

load_markers

# the very end of the output: how to have own list in this project, ready to paste in its root directory
function report_options {

  if [[ "${MARKERS_SOURCE}" = "ai.md" || "${#MARKERS[@]}" = "0" ]]; then

    return 0
  fi

  if ! git rev-parse --show-toplevel > /dev/null 2>&1; then

    return 0
  fi

  echo " "
  echo "# own list of marks for this project: create section in ai.md"
  echo "cat <<'EEE' >> ai.md"
  echo " "
  echo "# add_q"
  echo " "
  printf -- '- %s\n' "${MARKERS[@]}"
  echo "EEE"
}

# prints the list of keys: content of the first code block of section "# help" of ADD_Q.md (HELP), which is
# the only place where that text is defined. No file or no such section = nothing is printed
# - an empty line is printed above it
# - empty lines of the block are printed with one space (Sublime Merge doesn't show really empty ones),
#   the ones at its end are skipped
function report_help {

  local TEXT

  if [[ ! -f "${HELP}" ]]; then

    return 0
  fi

  TEXT="$(awk '
    { line = $0; sub(/[ \t\r]+$/, "", line) }
    line ~ /^[ \t]*(```|~~~)/ {
      if (block) { exit }
      if (inside) { block = 1 } else { code = !code }
      next
    }
    block {
      lines[++count] = line
      if (line != "") { last = count }
      next
    }
    code { next }
    line ~ /^#+[ \t]/ {
      if (inside) { exit }
      heading = line
      sub(/^#+[ \t]+/, "", heading)
      inside = (heading == "help")
    }
    END {
      for (i = 1; i <= last; i++) {
        print (lines[i] == "" ? " " : lines[i])
      }
    }
  ' "${HELP}")"

  if [[ -z "${TEXT}" ]]; then

    return 0
  fi

  cat <<EEE
 
remaining in queue (.git/__commits/<branch>): $(/bin/bash "${QUEUE}" count 2> /dev/null || echo "?")
 
${TEXT}
EEE
}

# always, however the script ends: under a report on stdout, under an error on stderr. Exit code stays
function finish {

  if [[ "${?}" = "0" ]]; then

    report_help
    report_options
  else

    report_help >&2
    report_options >&2
  fi
}

trap finish EXIT

COMMIT=""
REWRITE_PUSHED=""

while [[ "${#}" -gt 0 ]]; do

  case "${1}" in
    --commit)

      COMMIT="1"
      ;;
    --help)

      # only the help: without the trap it would be printed twice
      trap - EXIT

      report_help

      exit 0
      ;;
    --rewrite-even-when-commit-pushed)

      REWRITE_PUSHED="1"
      ;;
    *)

      echo "${0} error: unknown argument \${1}=>${1}<, expected --commit, --rewrite-even-when-commit-pushed or --help" >&2

      exit 1
      ;;
  esac

  shift
done

# queue of commit messages of the current branch, the only way to touch it
NOTES=""

if NOTES="$(/bin/bash "${QUEUE}" peek 2> /dev/null)"; then

  :
else

  NOTES=""
fi

# has to be taken before the commit, later nothing is staged
FILES="$(git -c core.quotePath=false diff --cached --name-only 2> /dev/null)"

function report_files {

  local LIMIT="20"
  local COUNT

  if [[ -z "${FILES}" ]]; then

    return 0
  fi

  COUNT="$(grep -c '' <<< "${FILES}")"

  echo " "

  head -n "${LIMIT}" <<< "${FILES}" | sed 's/^/- /'

  if [[ "${COUNT}" -gt "${LIMIT}" ]]; then

    echo "- ... and $((COUNT - LIMIT)) more"
  fi
}

# ---- 2+ messages in the queue: picked in the TUI, in a window of a terminal (see the top comment) ----

TUI_TMP=""

function tui_cleanup {

  if [[ -n "${TUI_TMP}" ]]; then

    rm -rf "${TUI_TMP}"

    TUI_TMP=""
  fi
}

# prints the value of COMMITS_MANAGER_TERMINAL: env var, then .env of the repository of this script, then "iterm"
function tui_terminal {

  local VALUE="${COMMITS_MANAGER_TERMINAL}"
  local ENV_FILE="${_DIR}/../../../../../../.env"

  if [[ -z "${VALUE}" && -f "${ENV_FILE}" ]]; then

    VALUE="$(grep -E '^[[:space:]]*(export[[:space:]]+)?COMMITS_MANAGER_TERMINAL=' "${ENV_FILE}" | tail -n 1)"

    VALUE="${VALUE#*=}"

    # quotes around the value
    VALUE="${VALUE#[\"\']}"
    VALUE="${VALUE%[\"\']}"
  fi

  if [[ -z "${VALUE}" ]]; then

    VALUE="iterm"
  fi

  if [[ "${VALUE}" = "iterm" && ! -d "/Applications/iTerm.app" ]]; then

    VALUE="terminal"
  fi

  echo "${VALUE}"
}

# $1 - terminal (value of COMMITS_MANAGER_TERMINAL), $2 - command to run in its new window
# sets TUI_WINDOW: id of the window of Terminal.app, to close it later. Returns 1 when the window can't be opened
function tui_open {

  local RUN="${2}"

  TUI_WINDOW=""

  case "${1}" in
    iterm)

      # profile "commits_manager" (small window, bigger font ...) when there is one. The window belongs to
      # the command: it closes by itself when the command ends
      if ! osascript > /dev/null 2>&1 <<EEE
tell application "iTerm"
  activate
  create window with profile "commits_manager" command "${RUN}"
end tell
EEE
      then

        osascript > /dev/null <<EEE || return 1
tell application "iTerm"
  activate
  create window with default profile command "${RUN}"
end tell
EEE
      fi
      ;;
    terminal)

      TUI_WINDOW="$(osascript <<EEE
tell application "Terminal"
  activate
  do script "${RUN}; exit"
  return id of front window
end tell
EEE
      )" || return 1
      ;;
    *)

      if [[ "${1}" != *"{}"* ]]; then

        echo "${0} error: COMMITS_MANAGER_TERMINAL=>${1}< is not iterm, terminal, none nor a command with {}" >&2

        return 1
      fi

      /bin/bash -c "${1//\{\}/${RUN}}" > /dev/null 2>&1 &
      ;;
  esac
}

TUI_BRANCH="$(git branch --show-current 2> /dev/null)"

TUI_TERMINAL="none"

# tui: pick messages for the commit. view: nothing is staged, so no commit can be created: the window shows only
# the list of waiting messages with the prompt for an AI agent (to copy it), esc closes it
TUI_MODE="tui"

# minimal width (columns) of the window of the terminal opened for the TUI
TUI_COLS="150"

if [[ -n "${COMMIT}" && -n "${NOTES}" && -n "${TUI_BRANCH}" ]]; then

  if git diff --cached --quiet && ! git rev-parse -q --verify MERGE_HEAD > /dev/null 2>&1; then

    TUI_MODE="view"
  fi

  # view: also with one message. tui: one message is committed at once, without the window
  if [[ "${TUI_MODE}" = "view" || "$(/bin/bash "${QUEUE}" count 2> /dev/null)" -ge 2 ]]; then

    TUI_TERMINAL="$(tui_terminal)"
  fi
fi

if [[ "${TUI_TERMINAL}" != "none" ]]; then

  if ! TUI_TMP="$(mktemp -d)"; then

    echo "${0} error: can't create a temporary directory" >&2

    exit 1
  fi

  # a file instead of a long command: nothing to escape for AppleScript.
  # Before the TUI the window is widened to TUI_COLS columns when it is narrower (escape sequence "CSI 8 ; rows ; cols t",
  # height not changed): the last line of the TUI is the long path of commits_manager_interactive.sh and it was cut.
  # iTerm ignores it when "Disable session-initiated window resizing" is on (Settings > Profiles > Terminal)
  cat > "${TUI_TMP}/run.sh" <<EEE
echo "\${\$}" > "${TUI_TMP}/pid"
cd "$(pwd)" || exit 1
TUI_SIZE="\$(stty size 2> /dev/null)"
if [[ "\${TUI_SIZE}" =~ ^[0-9]+[[:space:]][0-9]+\$ && "\${TUI_SIZE#* }" -lt "${TUI_COLS}" ]]; then
  printf '\033[8;%s;%st' "\${TUI_SIZE% *}" "${TUI_COLS}"
  sleep 0.3
fi
/bin/bash "${QUEUE}" --branch "${TUI_BRANCH}" ${TUI_MODE} > "${TUI_TMP}/message" 2> "${TUI_TMP}/error"
echo "\${?}" > "${TUI_TMP}/code"
EEE

  if ! tui_open "${TUI_TERMINAL}" "/bin/bash ${TUI_TMP}/run.sh"; then

    tui_cleanup

    echo "${0} error: can't open a window of the terminal, COMMITS_MANAGER_TERMINAL=>${TUI_TERMINAL}<" >&2

    exit 1
  fi

  # no time limit: the window can stay open as long as needed. Checked 2 times per second
  TUI_WAITED="0"

  while [[ ! -f "${TUI_TMP}/code" ]]; do

    sleep 0.5

    TUI_WAITED="$((TUI_WAITED + 1))"

    if [[ -f "${TUI_TMP}/pid" ]]; then

      # window closed by hand: run.sh is gone and it didn't say how it ended
      if ! kill -0 "$(cat "${TUI_TMP}/pid")" 2> /dev/null && [[ ! -f "${TUI_TMP}/code" ]]; then

        echo "2" > "${TUI_TMP}/code"
      fi
    elif [[ "${TUI_WAITED}" -ge 60 ]]; then

      tui_cleanup

      echo "${0} error: the terminal didn't start the TUI in 30 s, COMMITS_MANAGER_TERMINAL=>${TUI_TERMINAL}<" >&2

      exit 1
    fi
  done

  TUI_CODE="$(cat "${TUI_TMP}/code")"

  if [[ -n "${TUI_WINDOW}" ]]; then

    osascript -e "tell application \"Terminal\" to close (every window whose id is ${TUI_WINDOW})" > /dev/null 2>&1
  fi

  # back to where the key was pressed
  if pgrep -x sublime_merge > /dev/null 2>&1; then

    osascript -e 'tell application "Sublime Merge" to activate' > /dev/null 2>&1
  fi

  if [[ "${TUI_CODE}" = "2" ]]; then

    tui_cleanup

    if [[ "${TUI_MODE}" = "view" ]]; then

      echo "nothing is staged, nothing is committed (the list of waiting messages was shown)"
    else

      echo "nothing picked, nothing is committed"
    fi

    exit 0
  fi

  if [[ "${TUI_CODE}" != "0" ]]; then

    TUI_ERROR="$(cat "${TUI_TMP}/error" 2> /dev/null)"

    tui_cleanup

    echo "${0} error: TUI of ${QUEUE} ended with code >${TUI_CODE}<: ${TUI_ERROR}" >&2

    exit 1
  fi

  if ! OUTPUT="$(git commit --cleanup=whitespace -F "${TUI_TMP}/message" 2>&1)"; then

    echo "${OUTPUT}" >&2

    # picked messages are gone from the queue already: the composed one goes back, nothing is lost
    if ! /bin/bash "${QUEUE}" push < "${TUI_TMP}/message" > /dev/null 2>&1; then

      echo "${0} error: the message can't be put back to the queue, here it is:" >&2

      cat "${TUI_TMP}/message" >&2
    fi

    tui_cleanup

    exit 1
  fi

  tui_cleanup

  echo "new commit, message picked from notes: $(git log -1 --format=%s)"
  echo "remaining in queue: $(/bin/bash "${QUEUE}" count 2> /dev/null)"

  report_files

  exit 0
fi

if [[ -n "${COMMIT}" && -n "${NOTES}" ]]; then

  # notes are given directly, not through message "." and our hooks: in a repository without the hooks
  # "." would become the real message
  # without --quiet: when there is nothing to commit git says it on stdout
  if ! OUTPUT="$(git commit --cleanup=whitespace -F - 2>&1 <<< "${NOTES}")"; then

    echo "${OUTPUT}" >&2

    exit 1
  fi

  # the first message is used up, the next one waits for the next commit
  if ! /bin/bash "${QUEUE}" pull > /dev/null 2>&1; then

    echo "${0} error: commit is done but its message can't be pulled from the queue, use: /bin/bash ${QUEUE} pull" >&2
  fi

  echo "new commit, message from notes: $(git log -1 --format=%s)"
  echo "remaining in queue: $(/bin/bash "${QUEUE}" count 2> /dev/null)"

  report_files

  exit 0
fi

if ! MESSAGE="$(git log -1 --format=%B 2> /dev/null)"; then

  echo "${0} error: not a git repository or there are no commits, pwd=>$(pwd)<" >&2

  exit 1
fi

REMOTE="$(git branch -r --contains HEAD)"

function refuse_pushed {

  if [[ -n "${REMOTE}" && -z "${REWRITE_PUSHED}" ]]; then

    # GUI shows it in a small window, so only what to do
    echo "${1}" >&2

    exit 1
  fi
}

PUSHED="not pushed"

if [[ -n "${REMOTE}" ]]; then

  PUSHED="even though pushed"
fi

function report_push {

  if [[ -n "${REMOTE}" ]]; then

    printf ' \n%s\n' "to replace it on remote: git push --force-with-lease"
  fi
}

if [[ -n "${COMMIT}" ]]; then

  if git diff --cached --quiet; then

    echo "${0} error: nothing to commit, there are no staged changes" >&2

    exit 1
  fi

  refuse_pushed "Create commit message manually - use meta+e to use --amend mode or type commit message yourself"

  if ! git commit --quiet --amend --no-edit; then

    echo "${0} error: can't add staged changes to the last commit" >&2

    exit 1
  fi

  echo "--amend (${PUSHED}), message stays: ${MESSAGE%%$'\n'*}"

  report_files

  report_push

  exit 0
fi

# first line, and everything after it (starts with new line, empty when there is only one line)
SUBJECT="${MESSAGE%%$'\n'*}"
REST="${MESSAGE#"${SUBJECT}"}"
OLD="${SUBJECT}"

if [[ "${#MARKERS[@]}" = "0" ]]; then

  echo "${0} error: no markers, there is no section '# add_q' with items in ai.md nor in LIST=>${LIST}<" >&2

  exit 1
fi

# SUBJECT = PREFIX + BODY. PREFIX is the header of Conventional Commits: "feat:", "fix(ai):", "feat(ai)!:"
# - only at the very beginning, and ":" has to be followed by a space or the end of the line
# - anything else has no PREFIX and the marker goes to the very beginning: "Merge branch 'a'", "fix the bug: details"
#   (words before ":"), "http://..." (no space after ":")
# in a variable: bash 3.2 of macOS needs it for a regex with parentheses
PREFIX_REGEX='^[a-zA-Z]+(\([^)]*\))?!?:( +|$)'
PREFIX=""
BODY="${SUBJECT}"

if [[ "${SUBJECT}" =~ ${PREFIX_REGEX} ]]; then

  PREFIX="${BASH_REMATCH[0]}"
  BODY="${SUBJECT#"${PREFIX}"}"

  # without spaces at the end
  PREFIX="${PREFIX%"${PREFIX##*[! ]}"}"
fi

# $1 - start | end
# sets FOUND: index of the longest marker on that side of BODY, -1 = there is none
function find_marker {

  local I
  local LENGTH="0"
  local MARKER

  FOUND="-1"

  for I in "${!MARKERS[@]}"; do

    MARKER="${MARKERS[${I}]}"

    if [[ "${#MARKER}" -le "${LENGTH}" ]]; then

      continue
    fi

    # space next to both: matches also BODY which is only a marker
    if [[ ("${1}" = "start" && "${BODY} " = "${MARKER} "*) || ("${1}" = "end" && " ${BODY}" = *" ${MARKER}") ]]; then

      FOUND="${I}"
      LENGTH="${#MARKER}"
    fi
  done
}

# $1 - start | end
# removes all markers in a row from that side of BODY
# sets CURRENT (unless it is set already): index of the outermost removed one
function strip_markers {

  find_marker "${1}"

  while [[ "${FOUND}" != "-1" ]]; do

    if [[ "${CURRENT}" = "-1" ]]; then

      CURRENT="${FOUND}"
    fi

    if [[ "${1}" = "start" ]]; then

      BODY="${BODY#"${MARKERS[${FOUND}]}"}"
      BODY="${BODY# }"
    else

      BODY="${BODY%"${MARKERS[${FOUND}]}"}"
      BODY="${BODY% }"
    fi

    find_marker "${1}"
  done
}

CURRENT="-1"

strip_markers start

# marker at the end: the place used before, it is moved to the beginning
strip_markers end

NEXT="$((CURRENT + 1))"

MARKER=""

if [[ -z "${PREFIX}${BODY}" ]]; then

  # only a marker: after the last one goes the 1st, empty message is not possible
  MARKER="${MARKERS[$((NEXT % ${#MARKERS[@]}))]}"
elif [[ "${NEXT}" -lt "${#MARKERS[@]}" ]]; then

  MARKER="${MARKERS[${NEXT}]}"
fi

SUBJECT=""

for PART in "${PREFIX}" "${MARKER}" "${BODY}"; do

  if [[ -n "${PART}" ]]; then

    SUBJECT="${SUBJECT:+${SUBJECT} }${PART}"
  fi
done

MESSAGE="${SUBJECT}${REST}"

# --allow-empty: commit without changes can be amended too
if ! git commit --quiet --amend --only --allow-empty --cleanup=whitespace -m "${MESSAGE}"; then

  echo "${0} error: git commit --amend failed, MESSAGE=>${MESSAGE}<" >&2

  exit 1
fi

echo "--amend (${PUSHED}), only message: ${OLD} -> ${SUBJECT}"

report_push

# Sublime Merge doesn't show the output: the sound says it is done
# afplay /System/Library/Sounds/Submarine.aiff > /dev/null 2>&1 &
