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
# Switches the marker at the end of the first line of the last commit message, every run = next state:
#
#   no marker -> " q" -> " q [skill]" -> " [skill]" -> no marker
#
# - .github/workflows/pipeline.yml reads them from the message: " q" at its end or " q " anywhere skips tests, "[skill]"
#   starts the job for skills. WARNING: " q" + new line is not recognised there, so when the message has more lines
#   " q" alone doesn't skip tests (" q [skill]" does)
# - marker at the very end of a longer message (older version of this script put it there) is removed
# - " [skill] q" (other order) is treated like " q [skill]"
# - first line which is only a marker: "q" -> "q [skill]" -> "[skill]" -> "q", it can't be empty
# - only the message is changed (git commit --amend --only): staged changes stay staged, notes in __commits stay
# - commit which is already on a remote branch is refused: amending it would need a force push
#
# Called by ctrl+q in Sublime Merge, through git alias: git add-q. Works on the repository of current directory
#   cd /any/git/repository
#   /bin/bash /path/to/add_q.sh      # sound + prints the new message. Exit code 0 = done, 1 = error
#

# (
# source ~/.any_shell_common.sh
# echo test 
# echo $PATH 
# afplay /System/Library/Sounds/Submarine.aiff
# ) > /Users/szdz/Workspace/SPECIAL_web/SPECIAL_web/pages/ai/xx/status/scripts/git_auto_commit/add_q.txt

# Sublime Merge started from the Dock doesn't have it in PATH and hooks of gitz fail then
export PATH="${HOME}/.gitz:${PATH}"

if ! MESSAGE="$(git log -1 --format=%B 2> /dev/null)"; then

  echo "${0} error: not a git repository or there are no commits, pwd=>$(pwd)<" >&2

  exit 1
fi

REMOTE="$(git branch -r --contains HEAD)"

if [[ -n "${REMOTE}" ]]; then

  echo "${0} error: last commit is already pushed, message not changed, REMOTE=>${REMOTE}<" >&2

  exit 1
fi

# first line, and everything after it (starts with new line, empty when there is only one line)
SUBJECT="${MESSAGE%%$'\n'*}"
REST="${MESSAGE#"${SUBJECT}"}"

case "${REST}" in
  *" q [skill]")

    REST="${REST% q \[skill\]}"
    ;;
  *" [skill] q")

    REST="${REST% \[skill\] q}"
    ;;
  *" [skill]")

    REST="${REST% \[skill\]}"
    ;;
  *" q")

    REST="${REST% q}"
    ;;
esac

case "${SUBJECT}" in 
  "q")

    SUBJECT="q [skill]"
    ;;
  "q [skill]" | "[skill] q")

    SUBJECT="[skill]"
    ;;
  "[skill]")

    SUBJECT="q"
    ;;
  *" q [skill]")

    SUBJECT="${SUBJECT% q \[skill\]} [skill]"
    ;;
  *" [skill] q")

    SUBJECT="${SUBJECT% \[skill\] q} [skill]"
    ;;
  *" [skill]")

    SUBJECT="${SUBJECT% \[skill\]}"
    ;;
  *" q")

    SUBJECT="${SUBJECT} [skill]"
    ;;
  *)

    SUBJECT="${SUBJECT} q"
    ;;
esac

MESSAGE="${SUBJECT}${REST}"

# --allow-empty: commit without changes can be amended too
if ! git commit --quiet --amend --only --allow-empty --cleanup=whitespace -m "${MESSAGE}"; then

  echo "${0} error: git commit --amend failed, MESSAGE=>${MESSAGE}<" >&2

  exit 1
fi

echo "${MESSAGE}"

# Sublime Merge doesn't show the output: the sound says it is done
# afplay /System/Library/Sounds/Submarine.aiff > /dev/null 2>&1 &
