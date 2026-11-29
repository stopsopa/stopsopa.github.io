#
# Releases all skills found in this project to separate repository https://github.com/stopsopa/skills
#
# Purpose: skills (directories with SKILL.md) are scattered across this project and are developed here.
# This script collects them and publishes them in one place so they can be installed from there.
# It is called from .github/workflows/pipeline.yml after build and tests (to collect files after all processing
# and transpilation) and only when commit message contains [skill].
#
# Steps:
#   1. find all SKILL.md in the project (node_modules and .git are skipped)
#   2. for each directory with SKILL.md list all files in it (recursively)
#   3. pass the whole list (paths relative to project root, like ./pages/foo/SKILL.md) through
#        node gitignore.js skills.gitignore
#      so everything not desired in the release should be excluded in skills.gitignore (root of this project)
#   4. list mode (default locally): print the final list and stop
#   5. real run (CI env var or --run): clone target repository to directory __skills in the root of this project,
#      remove everything from it except .git, copy files from the list under the same paths as they have in this
#      project, commit and push to branch main. When nothing changed there is no commit.
#      __skills is removed at the end no matter what (shell trap on EXIT, also on error).
#      With --dry-run everything from this step is done except the push and __skills is left
#      in place for inspection.
#      __skills left from previous run is removed before the clone and it is skipped when searching for SKILL.md.
#
# Usage (can be called from any directory):
#
#   /bin/bash .github/skills-release.sh
#       list mode - prints list of files which would be released (good for tuning skills.gitignore)
#
#   /bin/bash .github/skills-release.sh --dry-run
#       clone, wipe, copy and commit but NO push. Leaves directory __skills in the root of this project (clone of
#       the target repository with the new commit on top) so it can be inspected locally.
#       Remove that directory yourself.
#       Wins over --run and over CI env var. Credentials are still needed for the clone (ssh key or SKILLS_TOKEN).
#
#   /bin/bash .github/skills-release.sh --run
#       real release from local machine. Without SKILLS_TOKEN it uses git@github.com:stopsopa/skills.git
#       so your own ssh key is used
#
#   SKILLS_TOKEN="github_pat_..." /bin/bash .github/skills-release.sh --run
#       real release using token (https), that is how the pipeline is calling it (there CI env var is set so
#       --run is not needed)
#
# Credentials for the pipeline (GITHUB_TOKEN of the workflow can't push to another repository):
#
#   1. generate token:
#        https://github.com/settings/personal-access-tokens/new
#        (GitHub -> avatar -> Settings -> Developer settings -> Personal access tokens -> Fine-grained tokens
#         -> Generate new token)
#          - Resource owner: stopsopa
#          - Expiration: up to you (after it expires this script will fail on clone/push - generate new one)
#          - Repository access: Only select repositories -> stopsopa/skills
#          - Permissions -> Repository permissions -> Contents: Read and write
#            (Metadata: Read-only is added automatically)
#   2. deposit it as a secret with name SKILLS_TOKEN in repository stopsopa/stopsopa.github.io:
#        https://github.com/stopsopa/stopsopa.github.io/settings/secrets/actions/new
#        (repository -> Settings -> Secrets and variables -> Actions -> New repository secret)
#   3. pipeline.yml passes it to this script as env var SKILLS_TOKEN
#

set -e
set -o pipefail

export NODE_OPTIONS=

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

_ROOT="$(cd "${_DIR}/.." && pwd)"

IGNORE_FILE="${_ROOT}/skills.gitignore"
GITIGNORE_JS="${_ROOT}/gitignore.js"
TARGET_BRANCH="main"
TARGET_REPO_SSH="git@github.com:stopsopa/skills.git"
TARGET_REPO_HTTPS="github.com/stopsopa/skills.git"
# working directory for the clone of the target repository, name used also to skip it in find below
TARGET_NAME="__skills"
TARGET="${_ROOT}/${TARGET_NAME}"

# real run only in CI or with --run, otherwise dry run (the same convention as .github/urlwizzard.sh)
RUN="0"
# --dry-run: do everything except the push and leave temporary directory for inspection
DRY_RUN="0"
if [[ -n "${CI}" ]]; then
  RUN="1"
fi
for ARG in "${@}"; do
  case "${ARG}" in
    --run)
      RUN="1"
      ;;
    --dry-run)
      RUN="1"
      DRY_RUN="1"
      ;;
    *)
      echo "${0} error: unknown argument ARG=>${ARG}<, allowed: --run, --dry-run"
      exit 1
      ;;
  esac
done

if [[ ! -f "${IGNORE_FILE}" ]]; then
  echo "${0} error: ignore file IGNORE_FILE=>${IGNORE_FILE}< doesn't exist"
  exit 1
fi

if [[ ! -f "${GITIGNORE_JS}" ]]; then
  echo "${0} error: GITIGNORE_JS=>${GITIGNORE_JS}< doesn't exist"
  exit 1
fi

# all paths below are relative to project root - gitignore.js matches patterns against them
cd "${_ROOT}"

# step 1: all SKILL.md files
SKILLS="$(find . -type f -name SKILL.md -not -path '*/node_modules/*' -not -path './.git/*' -not -path "./${TARGET_NAME}/*")"

if [[ -z "${SKILLS}" ]]; then
  echo "${0} error: no SKILL.md found in _ROOT=>${_ROOT}<"
  exit 1
fi

# step 2: all files living next to each SKILL.md (recursively)
# NOTICE: IFS= instead of IFS="\n" because with "\n" read cuts off trailing 'n' from the path (e.g. *.json)
FILES=""
while IFS= read -r SKILL; do
  SKILL_DIR="$(dirname "${SKILL}")"
  FOUND="$(find "${SKILL_DIR}" -type f -not -path '*/node_modules/*' -not -path './.git/*' -not -path "./${TARGET_NAME}/*")"
  FILES="${FILES}${FOUND}"$'\n'
done <<< "${SKILLS}"

# step 3: one deduplicated list filtered by skills.gitignore
LIST="$(printf '%s' "${FILES}" | sort -u | node "${GITIGNORE_JS}" "${IGNORE_FILE}")"

if [[ -z "${LIST}" ]]; then
  echo "${0} error: list of files to release is empty after filtering with IGNORE_FILE=>${IGNORE_FILE}<"
  exit 1
fi

COUNT="$(printf '%s\n' "${LIST}" | wc -l | tr -d ' ')"

cat <<EEE

${0}: files to release (${COUNT}):

${LIST}

EEE

if [[ "${RUN}" == "0" ]]; then
  cat <<EEE
${0}: list mode - nothing released.
Use --dry-run to build the commit locally without push.
Use --run (or CI env var) to release for real.

EEE
  exit 0
fi

# step 5: clone -> wipe -> copy -> commit -> push
if [[ -n "${SKILLS_TOKEN}" ]]; then
  TARGET_REPO="https://x-access-token:${SKILLS_TOKEN}@${TARGET_REPO_HTTPS}"
else
  if [[ -n "${CI}" ]]; then
    echo "${0} error: SKILLS_TOKEN is empty, see top comment of this script how to generate it and where to deposit it"
    exit 1
  fi
  TARGET_REPO="${TARGET_REPO_SSH}"
fi

# leftover from previous --dry-run (or killed run)
rm -rf "${TARGET}"

# normal mode: remove working directory at the end no matter what (success, error, exit in the middle).
# --dry-run: no trap, directory stays for manual inspection.
function cleanup {
  rm -rf "${TARGET}"
}
if [[ "${DRY_RUN}" == "0" ]]; then
  trap cleanup EXIT
fi

echo "${0}: cloning ${TARGET_REPO_HTTPS} to TARGET=>${TARGET}<"

git clone --depth 1 "${TARGET_REPO}" "${TARGET}"

# -B: works also for just created empty repository and when default branch is named differently
git -C "${TARGET}" checkout -B "${TARGET_BRANCH}"

# remove everything except .git - whatever was there doesn't matter, the list is the new state
find "${TARGET}" -mindepth 1 -maxdepth 1 -not -name .git -exec rm -rf {} +

# copy each file under the same path as it has in this project
while IFS= read -r FILE; do
  mkdir -p "${TARGET}/$(dirname "${FILE}")"
  cp "${FILE}" "${TARGET}/${FILE}"
done <<< "${LIST}"

git -C "${TARGET}" add -A

if git -C "${TARGET}" diff --cached --quiet; then
  echo "${0}: nothing changed in skills - no commit, no push"
  if [[ "${DRY_RUN}" == "1" ]]; then
    echo "${0}: --dry-run - directory left for inspection TARGET=>${TARGET}<"
  fi
  exit 0
fi

SOURCE_SHA="${GITHUB_SHA:-$(git -C "${_ROOT}" rev-parse HEAD)}"

git -C "${TARGET}" \
  -c user.name="stopsopa.github.io pipeline" \
  -c user.email="pipeline@stopsopa.github.io" \
  commit -m "release from stopsopa.github.io ${SOURCE_SHA}"

# --dry-run stops here: commit exists only in the temporary clone
if [[ "${DRY_RUN}" == "1" ]]; then
  cat <<EEE

${0}: --dry-run - committed but NOT pushed, directory left for inspection:

  cd "${TARGET}"
  git show --stat

Remove it when done:

  rm -rf "${TARGET}"

EEE
  exit 0
fi

git -C "${TARGET}" push origin "HEAD:${TARGET_BRANCH}"

echo "${0}: skills released to ${TARGET_REPO_HTTPS} branch ${TARGET_BRANCH}"
