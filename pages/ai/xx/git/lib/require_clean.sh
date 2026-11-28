#
# Checks if the working tree of the git repository in the current directory is clean:
# no staged and no unstaged changes of tracked files (untracked files are ignored).
#
# Used by scripts which rewrite history with `git rebase` (it refuses to work on dirty tree).
# Such scripts should call it as early as possible - before asking user for anything.
#
# Exit code 0 - clean, 1 - not clean (error with the list of changes is printed).
#
# Usage (from another script living one directory above):
#
#   if ! /bin/bash "${_DIR}/lib/require_clean.sh"; then
#     exit 1
#   fi
#
# or directly:
#
#   /bin/bash pages/ai/xx/git/lib/require_clean.sh && echo "clean"
#

if git diff --quiet && git diff --cached --quiet; then
  exit 0
fi

cat <<EEE
${0} error: working tree is not clean - commit or stash changes first:

$(git status --short --untracked-files=no)

EEE

exit 1
