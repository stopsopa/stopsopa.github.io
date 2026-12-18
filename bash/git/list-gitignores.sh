#
# Prints the list of gitignore files which git uses in the repository of the current directory, one path per line.
# git has no command for that, and where the "personal" (not committed) one is depends on the config:
# usually ~/.gitignore_global (core.excludesFile from global config), but a repository might redirect it
# (e.g. excludesFile = .git/.gitignore_local in .git/config) and then the global one is not read there at all.
# Created to have one place which answers "where to look for / where to add an ignore rule",
# for other scripts and for instructions for AI.
#
# To only test if a path is ignored (no matter where) this script is not needed:
#   git check-ignore -q __linked/     # exit code 0 = ignored, 1 = not ignored
#
# Steps:
#   1. .gitignore in the root of the repository, if exists
#   2. file from "git config --type=path --get core.excludesFile" (local value wins over global), if exists
#   3. print the list
#
# - only existing files are printed, so the output might be empty (still exit code 0)
# - relative value of core.excludesFile is resolved against the root of the repository
# - not listed on purpose: .gitignore files in subdirectories, .git/info/exclude and the default of git
#   used when core.excludesFile is not set (~/.config/git/ignore)
#
# Usage:
#   cd /any/directory/of/git/repository
#   /bin/bash /path/to/bash/git/list-gitignores.sh
#     # /path/to/repository/.gitignore
#     # /Users/me/.gitignore_global
#
#   # with excludesFile = .git/.gitignore_local in .git/config
#   /bin/bash /path/to/bash/git/list-gitignores.sh
#     # /path/to/repository/.gitignore
#     # /path/to/repository/.git/.gitignore_local
#
# Exit code:
#   0 - list printed (might be empty)
#   1 - not a git repository
#

TOPLEVEL="$(git rev-parse --show-toplevel 2> /dev/null)"

if [[ -z "${TOPLEVEL}" ]]; then

  echo "${0} error: not a git repository, pwd=>$(pwd)<" >&2

  exit 1
fi

LIST=""

LOCAL="${TOPLEVEL}/.gitignore"

if [[ -f "${LOCAL}" ]]; then

  LIST="${LIST}${LOCAL}"$'\n'
fi

# --type=path expands ~ to the home directory
EXCLUDES="$(git config --type=path --get core.excludesFile)"

if [[ -n "${EXCLUDES}" && "${EXCLUDES}" != /* ]]; then

  EXCLUDES="${TOPLEVEL}/${EXCLUDES}"
fi

if [[ -n "${EXCLUDES}" && -f "${EXCLUDES}" ]]; then

  LIST="${LIST}${EXCLUDES}"$'\n'
fi

printf '%s' "${LIST}"
