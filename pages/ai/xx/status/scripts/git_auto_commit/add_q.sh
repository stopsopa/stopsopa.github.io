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
# Under every report and every error: all keys registered in the key bindings file of Sublime Merge (KEYMAP), read from it every time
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

KEYMAP="${HOME}/Library/Application Support/Sublime Merge/Packages/User/Default (OSX).sublime-keymap"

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

# prints "cmd+s   what it does" for every binding. No file (other computer) = nothing is printed
function report_keys {

  local KEYS
  local COMMAND
  local MARK
  local MARKS="''"

  if [[ ! -f "${KEYMAP}" ]]; then

    return 0
  fi

  for MARK in "${MARKERS[@]}"; do

    MARKS="${MARKS}, '${MARK}'"
  done

  # the file in one line, then one line per binding: "keys<tab>command arguments", the same ones only once
  tr '\n\t' '  ' < "${KEYMAP}" | awk '
    {
      count = split($0, bindings, /"keys" *: */)

      for (i = 2; i <= count; i++) {

        binding = bindings[i]

        keys = binding
        sub(/\].*/, "", keys)
        gsub(/[\[" ]/, "", keys)
        gsub(/,/, ", ", keys)
        gsub(/super/, "cmd", keys)

        command = binding
        sub(/.*"command" *: *"/, "", command)
        sub(/".*/, "", command)

        argv = ""

        if (binding ~ /"argv" *:/) {

          argv = binding
          sub(/.*"argv" *: *\[/, "", argv)
          sub(/\].*/, "", argv)
          gsub(/[",]/, " ", argv)
          gsub(/ +/, " ", argv)
          sub(/ $/, "", argv)
        }

        line = keys "\t" command argv

        if (!(line in seen)) {

          seen[line] = 1
          print line
        }
      }
    }
  ' | while IFS=$'\t' read -r KEYS COMMAND; do

    case "${COMMAND}" in
      "git add-q --commit")

        COMMAND="use note .git/__commits/<branch>, --amend if not pushed and .git/__commits/<branch> is not there
stops when no .git/__commits/<branch> and pushed
(LENIENT MODE - avoiding push --force)"
        ;;
      "git add-q --commit --rewrite-even-when-commit-pushed")

        COMMAND="use .git/__commits/<branch>, if it doesn't exist then --amend
(AGGRESSIVE MODE)"
        ;;
      "git add-q")

        COMMAND="rotate marks ${MARKS} (always, also when pushed)"
        ;;
      "commit")

        # cmd+s with a typed message, done by Sublime Merge: not worth a line
        continue
        ;;
    esac

    # empty line above every key. Next lines of the description start under the first one: 8 characters of the key + space
    printf ' \n%-8s %s\n' "${KEYS}" "${COMMAND//$'\n'/$'\n'         }"
  done
}

# always, however the script ends: under a report on stdout, under an error on stderr. Exit code stays
function finish {

  if [[ "${?}" = "0" ]]; then

    report_keys
    report_options
  else

    report_keys >&2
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
    --rewrite-even-when-commit-pushed)

      REWRITE_PUSHED="1"
      ;;
    *)

      echo "${0} error: unknown argument \${1}=>${1}<, expected --commit or --rewrite-even-when-commit-pushed" >&2

      exit 1
      ;;
  esac

  shift
done

NOTES="$(git rev-parse --git-common-dir 2> /dev/null)/__commits/$(git branch --show-current 2> /dev/null)"

# -f: without a branch (detached HEAD) it is the directory
if [[ ! -f "${NOTES}" || ! -s "${NOTES}" ]]; then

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

if [[ -n "${COMMIT}" && -n "${NOTES}" ]]; then

  # notes are given directly, not through message "." and our hooks: in a repository without the hooks
  # "." would become the real message
  # without --quiet: when there is nothing to commit git says it on stdout
  if ! OUTPUT="$(git commit --cleanup=whitespace -F "${NOTES}" 2>&1)"; then

    echo "${OUTPUT}" >&2

    exit 1
  fi

  rm -f "${NOTES}" || echo "${0} error: commit is done but notes can't be deleted, NOTES=>${NOTES}<" >&2

  echo "new commit, message from notes: $(git log -1 --format=%s)"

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
