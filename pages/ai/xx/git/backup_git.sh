
#
# Makes a copy (tar.gz archive) of the whole .git directory of the git repository in $(pwd).
# Typical use: safety net before dangerous operations on the history (purge_path.sh, gc_prune.sh,
# filter-branch, force push) - with the archive everything can be restored, also what gc deletes.
#
# The only thing executed (from the root of the working tree):
#
#   tar -zcvf <target directory>/.git.[YYYY-MM-DD_HH-MM-SS]_[custom_name_part].tar.gz .git/
#
# Where the archive is created (the decision and the reason are always printed):
#
#   ../   when name of the root directory of the repository is the same as name of its parent
#         directory, e.g. /home/me/project/project - the parent is a "wrapper" directory of this
#         repository only, so the archive lands next to the repository, outside of the working tree
#   ./    in any other case, e.g. /home/me/Workspace/project - the parent is shared with other
#         projects, so the archive stays inside of the repository (it will be visible in
#         git status as untracked file, unless ignored)
#
# Steps:
#   1. validation: git repository, .git is a real directory (not a worktree / submodule)
#   2. decision where to create the archive - printed
#   3. custom_name_part is asked interactively (or taken from arguments), spaces are changed
#      to _ and characters other than letters, digits . _ - are removed. Empty is allowed:
#      then the name is just .git.[YYYY-MM-DD_HH-MM-SS].tar.gz
#   4. tar
#   5. path + size of the archive and how to restore from it - printed
#   6. ls -lah ../ or ls -lah ./ - listing of the directory where the archive was created
#
# Nothing in the repository is changed.
#
# Usage (from any directory inside of the repository):
#
#   # custom_name_part asked interactively
#   ai git "backup git"
#   /bin/bash /abs/path/to/pages/ai/xx/git/backup_git.sh
#
#   # custom_name_part from arguments, no question
#   ai git "backup git" before purge
#
# Exit codes:
#   0 - archive created
#   1 - error (not a git repository, .git is not a directory, no terminal for the question,
#       archive exists already, tar failed)
#

# location of the script is not needed (no helper files) - only the directory it was called in
_PWD="$(pwd)"

GRAY=$'\033[38;5;244m'
GREEN=$'\033[32m'
YELLOW=$'\033[33m'
BOLD=$'\033[1m'
RESET=$'\033[0m'

# prints error in the standard format and stops the script
function fail {
  echo "${0} error: ${1} (called in _PWD=>${_PWD}<)"
  exit 1
}

# ---- step 1: validation

if ! git rev-parse --git-dir >/dev/null 2>&1; then
  fail "current directory is not inside of git repository"
fi

TOPLEVEL="$(git rev-parse --show-toplevel 2>/dev/null)"
if [[ -z "${TOPLEVEL}" ]]; then
  fail "can't find the root of the working tree (bare repository?)"
fi

# tar is executed from the root of the working tree, to have just ".git/" inside of the archive
if ! cd "${TOPLEVEL}"; then
  fail "can't enter the root of the working tree TOPLEVEL=>${TOPLEVEL}<"
fi

if [[ ! -d ".git" ]]; then
  fail ".git in TOPLEVEL=>${TOPLEVEL}< is not a directory (worktree or submodule?) - nothing to archive here"
fi

# ---- step 2: where to create the archive

PARENT="$(dirname "${TOPLEVEL}")"
NAME="$(basename "${TOPLEVEL}")"
PARENT_NAME="$(basename "${PARENT}")"

if [[ "${NAME}" == "${PARENT_NAME}" ]]; then
  TARGET_REL=".."
  TARGET_ABS="${PARENT}"
  cat <<EEE

${BOLD}Repository:${RESET} ${TOPLEVEL}

${BOLD}Decision:${RESET} ${GREEN}${BOLD}../${RESET}  name of this directory >${NAME}< is ${GREEN}THE SAME${RESET} as name of the parent directory >${PARENT_NAME}<
          archive will be created in the parent directory (outside of the working tree):
          ${TARGET_ABS}/

EEE
else
  TARGET_REL="."
  TARGET_ABS="${TOPLEVEL}"
  cat <<EEE

${BOLD}Repository:${RESET} ${TOPLEVEL}

${BOLD}Decision:${RESET} ${YELLOW}${BOLD}./${RESET}  name of this directory >${NAME}< is ${YELLOW}DIFFERENT${RESET} than name of the parent directory >${PARENT_NAME}<
          archive will be created in this directory (inside of the working tree, visible in git status):
          ${TARGET_ABS}/

EEE
fi

if [[ ! -w "${TARGET_ABS}" ]]; then
  fail "target directory is not writable TARGET_ABS=>${TARGET_ABS}<"
fi

# ---- step 3: custom_name_part

if [[ "${#}" -gt 0 ]]; then
  CUSTOM="${*}"
else
  if [[ ! -t 0 ]]; then
    if ! (: </dev/tty) 2>/dev/null; then
      fail "no terminal available for the question - give custom_name_part as argument"
    fi
    exec </dev/tty
  fi

  read -r -p "custom_name_part (letters, digits . _ -, empty = no custom part): " CUSTOM
fi

# trim, spaces -> _, then only safe characters stay
RAW="${CUSTOM}"
CUSTOM="$(printf '%s' "${CUSTOM}" | sed -E 's/^[[:space:]]+//; s/[[:space:]]+$//; s/[[:space:]]+/_/g' | LC_ALL=C tr -cd 'A-Za-z0-9._-')"

if [[ "${CUSTOM}" != "${RAW}" ]]; then
  echo "${YELLOW}custom_name_part changed from >${RAW}< to >${CUSTOM}<${RESET}"
fi

STAMP="$(date +%Y-%m-%d_%H-%M-%S)"

if [[ -n "${CUSTOM}" ]]; then
  FILE=".git.${STAMP}_${CUSTOM}.tar.gz"
else
  FILE=".git.${STAMP}.tar.gz"
fi

ARCHIVE_REL="${TARGET_REL}/${FILE}"
ARCHIVE_ABS="${TARGET_ABS}/${FILE}"

if [[ -e "${ARCHIVE_ABS}" ]]; then
  fail "archive exists already ARCHIVE_ABS=>${ARCHIVE_ABS}<"
fi

# ---- step 4: tar

cat <<EEE

${BOLD}Command to execute${RESET} ${GRAY}(in ${TOPLEVEL})${RESET}${BOLD}:${RESET}

  ${YELLOW}tar -zcvf ${ARCHIVE_REL} .git/${RESET}

EEE

if ! tar -zcvf "${ARCHIVE_REL}" .git/; then
  rm -f "${ARCHIVE_ABS}"
  fail "tar failed, not finished archive removed ARCHIVE_ABS=>${ARCHIVE_ABS}<"
fi

# ---- step 5: result

cat <<EEE

${GREEN}${BOLD}Archive created:${RESET} ${ARCHIVE_ABS}
${BOLD}Size:${RESET}            $(du -h "${ARCHIVE_ABS}" | cut -f1 | tr -d ' ')   ${GRAY}(.git directory: $(du -sh .git | cut -f1 | tr -d ' '))${RESET}
${BOLD}Created in:${RESET}      ${TARGET_REL}/ ${GRAY}(names of this and parent directory: $(if [[ "${TARGET_REL}" == ".." ]]; then echo "the same"; else echo "different"; fi))${RESET}

${BOLD}How to restore${RESET} ${GRAY}(nothing below was executed)${RESET}

  cd "${TOPLEVEL}"
  mv .git .git_broken
  tar -zxf "${ARCHIVE_REL}"
  git status
  # files of the working tree are not touched by that, to bring them back to the state of the commit:
  # git reset --hard
  # and when everything is fine: rm -rf .git_broken

${BOLD}Content of the directory with the archive:${RESET}

  ${YELLOW}ls -lah ${TARGET_REL}/${RESET} ${GRAY}(${TARGET_ABS}/)${RESET}

EEE

# ---- step 6: listing of the directory where the archive was created

ls -lah "${TARGET_REL}/"

echo ""
