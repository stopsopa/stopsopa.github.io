#
# Releases all skills found in this project (directories with SKILL.md) to separate repository
# defined in .env as SKILLS_REPOSITORY (https://github.com/stopsopa/skills).
# Called from .github/workflows/pipeline.yml when commit message contains [skill] or [skills].
#
# Full description (purpose, steps, usage, how to generate and where to deposit SKILLS_TOKEN) lives in --help
# (functions print_help and print_credentials below), kept there and not here in order to reuse
# the credentials procedure in the error printed when SKILLS_TOKEN is missing:
#
#   /bin/bash .github/skills-release.sh --help
#
# Quick usage (can be called from any directory):
#
#   /bin/bash .github/skills-release.sh
#       list mode - prints list of files which would be released, SKILLS_TOKEN not needed
#
#   /bin/bash .github/skills-release.sh --dry-run
#       everything except the push, launches preview server of __skills/ (http://localhost:8899/index.html),
#       CTRL+C stops it and removes __skills/, SKILLS_TOKEN not needed
#
#   SKILLS_TOKEN="github_pat_..." /bin/bash .github/skills-release.sh --run
#       real release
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

# colors used in messages
# Colors from fixed 256 palette (231 = #ffffff, 28 = #008700) instead of basic 37/97/42:
#   - basic colors are remapped by terminal theme (37 is usually light gray)
#   - on basic bright green background VSCode terminal changes white letters to dark ones
#     (setting terminal.integrated.minimumContrastRatio), white on darker green 28 has enough contrast
WHITE=$'\033[38;5;231m'
BG_GREEN=$'\033[48;5;28m'
BOLD=$'\033[1m'
RESET=$'\033[0m'

IGNORE_FILE="${_ROOT}/.github/skills-release.gitignore"
GITIGNORE_JS="${_ROOT}/gitignore.js"
# Content of this directory is copied as is (hidden files too) to the root of the target repository (step 8).
# That is the way to control the target repository: its README.md, its github actions (.github/workflows/)
# and its github pages (index.html reading SKILLS_JSON). Full spec of that system: .github/skills-release.README.md
RELEASE_DIR="${_DIR}/skills-release"
# generated in the root of the target repository (step 6), data for index.html from RELEASE_DIR
SKILLS_JSON="skills.json"
TARGET_BRANCH="main"
# branch of THIS (source) repository used in links to the original location of each skill (see step 6)
SOURCE_BRANCH="master"
# working directory for the clone of the target repository, name used also to skip it in find below
TARGET_NAME="__skills"
TARGET="${_ROOT}/${TARGET_NAME}"

# Removes working directory.
# Called right here at the beginning so the script always starts with clean state (leftover from previous
# --dry-run or killed run) and registered below as EXIT trap to clean up at the end no matter what
# (success, error, exit in the middle), also in --dry-run (there after the pause, see pause_for_inspection).
function cleanup {
  rm -rf "${TARGET}"
}
cleanup

# Procedure how to generate SKILLS_TOKEN and where to deposit it.
# Separate function because it is printed in two places: as a part of --help
# and together with the error when SKILLS_TOKEN is missing.
function print_credentials {
  cat <<EEE
Credentials - SKILLS_TOKEN (GITHUB_TOKEN of the workflow can't push to another repository):

  Do exactly in this order:

   1. open https://github.com/settings/personal-access-tokens/new
      (form "New fine-grained personal access token")
   2. field "Token name": type anything, e.g. "skills-release"
   3. field "Description" (optional): paste
        Used by .github/skills-release.sh in stopsopa/stopsopa.github.io pipeline to push skills to stopsopa/skills. Stored there as secret SKILLS_TOKEN.
   4. field "Resource owner": stopsopa
   5. field "Expiration": up to you (after it expires this script will fail on clone/push - generate new one)
   6. section "Repository access": choose "Only select repositories", select stopsopa/skills
   7. section "Permissions", tab "Repositories": click button "Add permissions"
   8. in the dropdown tick "Contents" and "Workflows", close the dropdown
      ("Workflows" is required because .github/skills-release/.github/workflows/* is pushed too -
      without it github rejects the push with "refusing to allow a Personal Access Token to create or update workflow")
   9. rows "Contents" and "Workflows" appeared with access "Read-only": change both in the select on the right
      to "Read and write"
      (row "Metadata: Read-only" is added automatically - leave it, tab "Account" - leave empty)
  10. click button "Generate token" at the bottom of the form
  11. copy the token (github_pat_...), it is shown only once
  12. open https://github.com/stopsopa/stopsopa.github.io/settings/secrets/actions/new
      (form "New secret" of repository stopsopa/stopsopa.github.io)
  13. field "Name": SKILLS_TOKEN
  14. field "Secret": paste the token
  15. click button "Add secret"

  Nothing more to do for the pipeline: pipeline.yml passes that secret to this script as env var SKILLS_TOKEN.

  Locally the token is needed only for real release (--run), pass it as env var:

    SKILLS_TOKEN="github_pat_..." /bin/bash .github/skills-release.sh --run

  List mode and --dry-run don't push so they work without it.
EEE
}

# Full documentation of this script (--help). The credentials part comes from print_credentials.
function print_help {
  cat <<EEE

Releases all skills found in this project to separate repository https://github.com/stopsopa/skills

Purpose: skills (directories with SKILL.md) are scattered across this project and are developed here.
This script collects them and publishes them in one place so they can be installed from there.
It is called from .github/workflows/pipeline.yml after build and tests (to collect files after all processing
and transpilation) and only when commit message contains [skill] or [skills].

Steps:
  1. find all SKILL.md in the project (node_modules and .git are skipped)
  2. for each directory with SKILL.md list all files in it (recursively)
  3. pass the whole list (paths relative to project root, like ./pages/foo/SKILL.md) through
       node gitignore.js .github/skills-release.gitignore
     so everything not desired in the release should be excluded in .github/skills-release.gitignore (root of this project)
  4. list mode (default locally): print the final list and stop
     otherwise (--dry-run, --run, CI): download fresh gcp-css.css from https://github.com/stopsopa/gcp-css
     to .github/skills-release/gcp-css.css (gitignored, stylesheet of index.html, url: env var GCP_CSS_URL)
  5. real run (CI env var or --run): clone target repository to directory ${TARGET_NAME} in the root of this project,
     remove everything from it except .git, copy files from the list under the same paths as they have in this
     project but with "_" added to the beginning of the top directory (.agents/def/SKILL.md -> _.agents/def/SKILL.md),
     commit and push to branch ${TARGET_BRANCH}. When nothing changed there is no commit.
     ${TARGET_NAME} is removed at the end no matter what (shell trap on EXIT, also on error).
     With --dry-run everything from this step is done except the push, then the script launches static http
     server of ${TARGET_NAME} (preview of the github page: http://localhost:8899/index.html, port from
     env var SKILLS_PREVIEW_PORT) and waits (window to inspect ${TARGET_NAME}), after CTRL+C the server stops
     and ${TARGET_NAME} is removed like in normal mode.
     ${TARGET_NAME} left from previous run is removed at the very beginning of every run (also in list mode)
     and it is skipped when searching for SKILL.md.
     In CI the content of ${TARGET_NAME} is listed in the log just before exit and a note with link
     to the target repository is added to the job summary of the workflow run (GITHUB_STEP_SUMMARY).
  6. (part of step 5, after copying, before commit) generate ${SKILLS_JSON} in the root of ${TARGET_NAME}:
     one entry per SKILL.md found in ${TARGET_NAME} with name (from its frontmatter), its directory in the target
     repository, its directory in THIS (source) repository and link to it (built from GITHUB_SOURCES_PREFIX
     from .env) plus list of "npx skills add ${REPO_SLUG} -s <name> ..." commands.
     It is the data for the github page of the target repository (index.html, see step 8).
     Script fails (in every mode) when GITHUB_SOURCES_PREFIX can't be loaded from .env.
  7. (after 6) copy whole content of .github/skills-release/ (hidden files too) to the root of ${TARGET_NAME}:
     README.md, index.html (github page), .github/workflows/* (github actions of the target repository).
     That directory is the only way to control what is in the root of the target repository.
     RELEASE_COMMIT_SHA in index.html is replaced with sha of the commit of THIS repository the release is made from
     (<title> of the github page). Change of that sha alone doesn't trigger a commit in the target repository.
     Spec of the whole system: .github/skills-release.README.md
  8. (after 7) generate ls.txt in ${TARGET_NAME}: list of all released files (without .git and ls.txt itself,
     sorted) in format: permissions, human readable size, path. Committed together with the files.
     The list is there twice, each under own header: sorted alphabetically and sorted by size (biggest first).

Target repository is defined in .env as SKILLS_REPOSITORY="git@github.com:stopsopa/skills.git"
(pipeline does 'cp .env.pipeline .env' so it has to be defined in .env.pipeline too).
Push goes through https with SKILLS_TOKEN - real run fails without it.
List mode and --dry-run don't push so they don't need it (--dry-run clones through ssh then, with your own key).

Usage (can be called from any directory):

  /bin/bash .github/skills-release.sh --help
      this page

  /bin/bash .github/skills-release.sh
      list mode - prints list of files which would be released (good for tuning .github/skills-release.gitignore).
      SKILLS_TOKEN not needed.

  /bin/bash .github/skills-release.sh --dry-run
      SKILLS_TOKEN not needed.
      clone, wipe, copy and commit but NO push. Then launches http server of directory ${TARGET_NAME} in the root
      of this project (clone of the target repository with the new commit on top) so it can be inspected locally
      and the github page can be previewed: http://localhost:8899/index.html
      Press CTRL+C and the script stops the server, removes that directory and exits.

  SKILLS_PREVIEW_PORT=9000 /bin/bash .github/skills-release.sh --dry-run
      the same with preview server on another port
      Wins over --run and over CI env var.

  SKILLS_TOKEN="github_pat_..." /bin/bash .github/skills-release.sh --run
      real release from local machine

  SKILLS_TOKEN="github_pat_..." CI="true" /bin/bash .github/skills-release.sh
      that is how the pipeline is calling it (there CI env var is set so --run is not needed)

$(print_credentials)

EEE
}

# --dry-run only: launches static http server serving working directory (preview of the github page
# of the target repository: index.html + skills.json) and waits until it is stopped with CTRL+C,
# that is the window to inspect working directory. After that script exits and EXIT trap removes the directory.
# Port: env var SKILLS_PREVIEW_PORT (default 8899), e.g.:
#   SKILLS_PREVIEW_PORT=9000 /bin/bash .github/skills-release.sh --dry-run
# Without terminal on stdin (e.g. CI) server is not launched - script goes straight to cleanup.
function pause_for_inspection {
  local PORT="${SKILLS_PREVIEW_PORT:-8899}"
  # banner: message with one line of spaces of the same length above and below (all on green background)
  local BANNER=" Server is running - press CTRL+C when done - then I will clean up (remove ${TARGET_NAME}/) and exit. "
  local BANNER_PAD
  BANNER_PAD="$(printf '%*s' "${#BANNER}" '')"

  if [[ ! -t 0 ]]; then
    echo "${0}: --dry-run - ${1} No terminal on stdin - no preview server, cleaning up."
    return 0
  fi

  cat <<EEE

${0}: --dry-run - ${1}

This is your window to inspect the result.

Github page preview (served from ${TARGET_NAME}/):

  http://localhost:${PORT}/index.html

From another terminal:

  cd "${TARGET}"
  git status
  git show --stat

${BG_GREEN}${WHITE}${BOLD}${BANNER_PAD}${RESET}
${BG_GREEN}${WHITE}${BOLD}${BANNER}${RESET}
${BG_GREEN}${WHITE}${BOLD}${BANNER_PAD}${RESET}

EEE

  # CTRL+C has to stop only the server, not this script (cleanup has to happen after it):
  # trap with a command makes bash survive SIGINT, the server (child) still gets default SIGINT and stops
  trap 'echo ""' INT

  # minimal static server (only node built-ins, no dependencies), serves files of TARGET,
  # "/" -> index.html, unknown extensions as text/plain (to read .md, .sh, .ts in the browser)
  node -e '
    const http = require("http");
    const fs = require("fs");
    const path = require("path");
    const [root, port] = process.argv.slice(1);
    const types = {
      ".html": "text/html; charset=utf-8",
      ".json": "application/json; charset=utf-8",
      ".js": "text/javascript; charset=utf-8",
      ".css": "text/css; charset=utf-8",
      ".svg": "image/svg+xml",
      ".png": "image/png",
    };
    http
      .createServer((req, res) => {
        let p = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
        if (p.endsWith("/")) {
          p += "index.html";
        }
        const file = path.join(root, p);
        // path.join resolves "..", whatever ends up outside of root is refused
        if (!file.startsWith(root)) {
          res.writeHead(403, { "content-type": "text/plain" });
          res.end("403");
          return;
        }
        fs.readFile(file, (err, data) => {
          if (err) {
            res.writeHead(404, { "content-type": "text/plain" });
            res.end("404 " + p);
            return;
          }
          res.writeHead(200, { "content-type": types[path.extname(file)] || "text/plain; charset=utf-8" });
          res.end(data);
        });
      })
      .listen(Number(port), () => console.log("server listening on http://localhost:" + port + "/index.html"));
  ' "${TARGET}" "${PORT}" || true

  trap - INT
}

# Only in CI (github actions): prints content of working directory just before exit,
# to have in the log of the pipeline what exactly landed in the target repository.
# .git internals are skipped - only noise.
function ci_listing {
  if [[ -n "${CI}" ]]; then
    cat <<EEE

${0}: CI env var is present (CI=>${CI}<) - that's why listing of ${TARGET_NAME}/ is printed
(find ${TARGET_NAME}/ -type f -not -path '${TARGET_NAME}/.git/*'):

EEE
    (cd "${_ROOT}" && find "${TARGET_NAME}/" -type f -not -path "${TARGET_NAME}/.git/*" | sort)
    echo ""
  fi
}

# Only in CI (github actions): adds a note with link to the target repository to "job summary" -
# the report visible on the page of the workflow run (Actions -> run -> Summary).
# Github feature: every markdown appended to the file from env var GITHUB_STEP_SUMMARY lands there.
#   ${1} - what happened, e.g. "released" or "nothing changed"
function ci_summary {
  if [[ -n "${CI}" ]]; then
    if [[ -n "${GITHUB_STEP_SUMMARY}" ]]; then
      local REPO_URL="https://github.com/${REPO_SLUG}"
      local COMMIT
      COMMIT="$(git -C "${TARGET}" rev-parse HEAD)"
      cat <<EEE

${0}: CI env var is present (CI=>${CI}<) so we think this is github actions - that's why
note with link to ${REPO_URL} is added to the job summary of this workflow run
(file from env var GITHUB_STEP_SUMMARY=>${GITHUB_STEP_SUMMARY}<)

EEE
      cat <<EEE >> "${GITHUB_STEP_SUMMARY}"
### Skills release

- result: **${1}**
- repository: [${REPO_URL}](${REPO_URL})
- github actions of ${REPO_SLUG} (deployment of the github page): [${REPO_URL}/actions](${REPO_URL}/actions)
- branch: [${TARGET_BRANCH}](${REPO_URL}/tree/${TARGET_BRANCH})
- commit: [${COMMIT}](${REPO_URL}/commit/${COMMIT})
- list of files: [ls.txt](${REPO_URL}/blob/${TARGET_BRANCH}/ls.txt)
- github page (deployed by github actions of ${REPO_SLUG}): [https://${REPO_SLUG%%/*}.github.io/${REPO_SLUG#*/}/](https://${REPO_SLUG%%/*}.github.io/${REPO_SLUG#*/}/)
- released files: ${COUNT}
EEE
    else
      echo "${0}: CI env var is present (CI=>${CI}<) but GITHUB_STEP_SUMMARY is empty - no note in the job summary"
    fi
  fi
}

# real run only in CI or with --run, otherwise list mode (the same convention as .github/urlwizzard.sh)
RUN="0"
# --dry-run: do everything except the push and pause for inspection of working directory
DRY_RUN="0"
if [[ -n "${CI}" ]]; then
  RUN="1"
fi
for ARG in "${@}"; do
  case "${ARG}" in
    --help|-h)
      print_help
      exit 0
      ;;
    --run)
      RUN="1"
      ;;
    --dry-run)
      RUN="1"
      DRY_RUN="1"
      ;;
    *)
      echo "${0} error: unknown argument ARG=>${ARG}<, allowed: --help, --run, --dry-run"
      exit 1
      ;;
  esac
done

trap cleanup EXIT

# only the push needs the token (list mode and --dry-run don't push) - fail early and show how to get it
if [[ "${RUN}" == "1" && "${DRY_RUN}" == "0" && -z "${SKILLS_TOKEN}" ]]; then
  cat <<EEE

${0} error: env var SKILLS_TOKEN is not defined or empty - it is required for --run and in CI

$(print_credentials)

EEE
  exit 1
fi

# target repository comes from .env (SKILLS_REPOSITORY="git@github.com:stopsopa/skills.git"),
# value already present in environment wins
if [[ -z "${SKILLS_REPOSITORY}" && -f "${_ROOT}/.env" ]]; then
  SKILLS_REPOSITORY="$(source "${_ROOT}/.env" && printf '%s' "${SKILLS_REPOSITORY}")"
fi

if [[ ! "${SKILLS_REPOSITORY}" =~ ^git@github\.com:.+\.git$ ]]; then
  echo "${0} error: SKILLS_REPOSITORY=>${SKILLS_REPOSITORY}< is not defined in .env or doesn't match git@github.com:owner/repo.git"
  exit 1
fi

# git@github.com:stopsopa/skills.git -> github.com/stopsopa/skills.git
TARGET_REPO_HTTPS="github.com/${SKILLS_REPOSITORY#git@github.com:}"
# github.com/stopsopa/skills.git -> stopsopa/skills
REPO_SLUG="${TARGET_REPO_HTTPS#github.com/}"
REPO_SLUG="${REPO_SLUG%.git}"

# url of THIS (source) repository comes from .env (GITHUB_SOURCES_PREFIX="https://github.com/stopsopa/stopsopa.github.io"),
# value already present in environment wins. Used to build links to original location of each skill (step 6).
if [[ -z "${GITHUB_SOURCES_PREFIX}" && -f "${_ROOT}/.env" ]]; then
  GITHUB_SOURCES_PREFIX="$(source "${_ROOT}/.env" && printf '%s' "${GITHUB_SOURCES_PREFIX}")"
fi

# trailing slash would give double slash in generated links
GITHUB_SOURCES_PREFIX="${GITHUB_SOURCES_PREFIX%/}"

if [[ ! "${GITHUB_SOURCES_PREFIX}" =~ ^https://github\.com/[^/]+/[^/]+$ ]]; then
  echo "${0} error: GITHUB_SOURCES_PREFIX=>${GITHUB_SOURCES_PREFIX}< is not defined in .env=>${_ROOT}/.env< or doesn't match https://github.com/owner/repo"
  exit 1
fi

if [[ ! -f "${RELEASE_DIR}/index.html" ]]; then
  echo "${0} error: RELEASE_DIR=>${RELEASE_DIR}< doesn't exist or has no index.html (github page of ${REPO_SLUG}), see .github/skills-release.README.md"
  exit 1
fi

# stylesheet of index.html (github page of the target repository), skill "gcp-css".
# Not committed here (gitignored) - downloaded fresh from https://github.com/stopsopa/gcp-css on every
# --dry-run / --run / CI run (step 4b below) and then copied to the target repository with the rest of RELEASE_DIR.
# Url can be overridden with env var GCP_CSS_URL, e.g.:
#   GCP_CSS_URL="https://raw.githubusercontent.com/stopsopa/gcp-css/some-branch/gcp-css/gcp-css.css" /bin/bash .github/skills-release.sh --dry-run
GCP_CSS_URL="${GCP_CSS_URL:-https://raw.githubusercontent.com/stopsopa/gcp-css/main/gcp-css/gcp-css.css}"
GCP_CSS_FILE="${RELEASE_DIR}/gcp-css.css"

# files generated by this script in the root of the target repository - RELEASE_DIR can't overwrite them
for GENERATED in "${SKILLS_JSON}" "ls.txt"; do
  if [[ -e "${RELEASE_DIR}/${GENERATED}" ]]; then
    echo "${0} error: RELEASE_DIR=>${RELEASE_DIR}< contains GENERATED=>${GENERATED}< - that file is generated by this script, remove it from there"
    exit 1
  fi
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

# step 3: one deduplicated list filtered by .github/skills-release.gitignore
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
Use --help for full description.

EEE
  exit 0
fi

# step 4b: download fresh gcp-css.css into RELEASE_DIR (see GCP_CSS_URL above).
# Downloaded to temporary file first and moved only on success - failed download never leaves half of a file.
echo "${0}: downloading GCP_CSS_URL=>${GCP_CSS_URL}< to GCP_CSS_FILE=>${GCP_CSS_FILE}<"

if ! curl -fsSL "${GCP_CSS_URL}" -o "${GCP_CSS_FILE}.tmp"; then
  rm -f "${GCP_CSS_FILE}.tmp"
  echo "${0} error: can't download GCP_CSS_URL=>${GCP_CSS_URL}<"
  exit 1
fi

if [[ ! -s "${GCP_CSS_FILE}.tmp" ]]; then
  rm -f "${GCP_CSS_FILE}.tmp"
  echo "${0} error: downloaded file from GCP_CSS_URL=>${GCP_CSS_URL}< is empty"
  exit 1
fi

mv "${GCP_CSS_FILE}.tmp" "${GCP_CSS_FILE}"

# step 5: clone -> wipe -> copy -> commit -> push
# with token: https (for real run presence of SKILLS_TOKEN was checked above)
# without token (possible only in --dry-run): SKILLS_REPOSITORY as is (ssh), only for the clone, there is no push
if [[ -n "${SKILLS_TOKEN}" ]]; then
  TARGET_REPO="https://x-access-token:${SKILLS_TOKEN}@${TARGET_REPO_HTTPS}"
else
  TARGET_REPO="${SKILLS_REPOSITORY}"
fi

echo "${0}: cloning ${TARGET_REPO_HTTPS} to TARGET=>${TARGET}<"

git clone --depth 1 "${TARGET_REPO}" "${TARGET}"

# -B: works also for just created empty repository and when default branch is named differently
git -C "${TARGET}" checkout -B "${TARGET_BRANCH}"

# remove everything except .git - whatever was there doesn't matter, the list is the new state
find "${TARGET}" -mindepth 1 -maxdepth 1 -not -name .git -exec rm -rf {} +

# copy each file under the same path as it has in this project, but with "_" added to the beginning
# of the first (top) directory, e.g.:
#   ./.agents/skills/def/SKILL.md -> ./_.agents/skills/def/SKILL.md
#   ./bash/hardlink/SKILL.md      -> ./_bash/hardlink/SKILL.md
# file living directly in the root of the project (no directory) is copied as is
while IFS= read -r FILE; do
  DEST="${FILE#./}"
  if [[ "${DEST}" == */* ]]; then
    DEST="_${DEST}"
  fi
  mkdir -p "${TARGET}/$(dirname "${DEST}")"
  cp "${FILE}" "${TARGET}/${DEST}"
done <<< "${LIST}"

# step 6: generate SKILLS_JSON (data for index.html - github page of the target repository).
# Looks into every SKILL.md which landed in the working directory, extracts "name:" from its frontmatter
# and builds one install command per skill (always by name, no url to the directory):
#   npx skills add stopsopa/skills -s <name> ...
# and link to the directory of the skill in THIS (source) repository:
#   https://github.com/stopsopa/stopsopa.github.io/tree/master/.agents/skills/docker-coding-style
# NOTICE: that link points to GITHUB_SOURCES_PREFIX (stopsopa.github.io), not to the target repository (skills).
# Shape of the file:
#   {
#     "repo": "stopsopa/skills",
#     "branch": "main",
#     "install": ["npx skills add stopsopa/skills -s bash-scripting -a claude-code universal -y", ...],
#     "skills": [{ "name": "hardlink", "dir": "_bash/hardlink", "sourceDir": "bash/hardlink", "sourceLink": "https://..." }, ...]
#   }
# NOTICE: no commit sha or date in it on purpose - otherwise there would be a commit on every run (like ls.txt).
SKILL_FILES="$(cd "${TARGET}" && find . -type f -name SKILL.md -not -path './.git/*' | sort)"

INSTALL=""
# one row per skill: name<TAB>dir<TAB>sourceDir<TAB>sourceLink - converted to json by node below
ROWS=""
while IFS= read -r SKILL_FILE; do
  NAME="$(sed -n '/^name:/{s/^name:[[:space:]]*//p;q;}' "${TARGET}/${SKILL_FILE}" | tr -d "\"'\r" | sed 's/[[:space:]]*$//')"
  if [[ -z "${NAME}" ]]; then
    echo "${0} error: can't extract 'name:' from frontmatter of SKILL_FILE=>${SKILL_FILE}<"
    exit 1
  fi
  SKILL_DIR="$(dirname "${SKILL_FILE}")"
  SKILL_DIR="${SKILL_DIR#./}"
  LINE="npx skills add ${REPO_SLUG} -s ${NAME} -a claude-code universal -y"
  # path of the skill in THIS (source) repository: "_" added to the top directory during copying is cut off
  SOURCE_DIR="${SKILL_DIR#_}"
  if [[ "${SKILL_DIR}" == "." ]]; then
    SOURCE_LINK="${GITHUB_SOURCES_PREFIX}/tree/${SOURCE_BRANCH}"
  else
    SOURCE_LINK="${GITHUB_SOURCES_PREFIX}/tree/${SOURCE_BRANCH}/${SOURCE_DIR}"
  fi
  INSTALL="${INSTALL}${LINE}"$'\n'
  ROWS="${ROWS}${NAME}"$'\t'"${SKILL_DIR}"$'\t'"${SOURCE_DIR}"$'\t'"${SOURCE_LINK}"$'\n'
done <<< "${SKILL_FILES}"

# sort -u: the same skill present in few directories gives identical line
INSTALL="$(printf '%s' "${INSTALL}" | sort -u)"

# json built by node (proper escaping), rows come through stdin, the rest as arguments
# no sort needed for ROWS: SKILL_FILES is sorted and each directory is unique
{
  printf '%s\n' "${INSTALL}"
  printf '%s\n' "---"
  printf '%s' "${ROWS}"
} | node -e '
  const [repo, branch] = process.argv.slice(1);
  const [install, rows] = require("fs").readFileSync(0, "utf8").split("\n---\n");
  const skills = rows.split("\n").filter(Boolean).map((row) => {
    const [name, dir, sourceDir, sourceLink] = row.split("\t");
    return { name, dir, sourceDir, sourceLink };
  });
  const data = { repo, branch, install: install.split("\n").filter(Boolean), skills };
  process.stdout.write(JSON.stringify(data, null, 2) + "\n");
' "${REPO_SLUG}" "${TARGET_BRANCH}" > "${TARGET}/${SKILLS_JSON}"

cat <<EEE

${0}: ${SKILLS_JSON} generated:

$(cat "${TARGET}/${SKILLS_JSON}")

EEE

# step 7: copy content of RELEASE_DIR (hidden files too - "/." at the end) to the root of the target repository.
# Done after all generated files except ls.txt, so ls.txt lists these files too.
cp -R "${RELEASE_DIR}/." "${TARGET}/"

# commit of THIS (source) repository injected into index.html, to see in <title> of the github page what it was released from.
# Has to be done before ls.txt (size of index.html), sha has constant length so it doesn't change ls.txt on every run.
SOURCE_SHA="${GITHUB_SHA:-$(git -C "${_ROOT}" rev-parse HEAD)}"
if ! grep -q "RELEASE_COMMIT_SHA" "${RELEASE_DIR}/index.html"; then
  echo "${0} error: placeholder RELEASE_COMMIT_SHA not found in ${RELEASE_DIR}/index.html"
  exit 1
fi
sed "s/RELEASE_COMMIT_SHA/${SOURCE_SHA}/g" "${RELEASE_DIR}/index.html" > "${TARGET}/index.html"

cat <<EEE

${0}: content of RELEASE_DIR=>${RELEASE_DIR}< copied to the root of ${TARGET_NAME}:

$(cd "${RELEASE_DIR}" && find . -type f | sort)

EEE

# step 8: ls.txt - list of all files of the release (README.md included), committed too.
# Format like 'ls -la' reduced to stable columns: permissions, human readable size, path, e.g.:
#   -rw-r--r--   4.2K ./bash/hardlink/SKILL.md
# Skipped on purpose, because they would make ls.txt different on every run (= commit on every run):
#   - owner, group and dates (those are of the machine and the moment of copying, not of the files)
#   - .git internals
#   - ls.txt itself (its own size can't be known while it is being written)
# The list is printed twice, each with a header: sorted alphabetically and sorted by size (biggest first).
# awk: $1 permissions, $5 size in bytes, $9 and all next fields - path (may contain spaces).
# Each row is prefixed with "<bytes><tab>" - sorting key for the second list, cut off before printing.
# Human readable size is made in awk (not by 'ls -h') in order to have bytes for sorting from the same call.
LS_ROWS="$(
  cd "${TARGET}" && \
  find . -type f -not -path './.git/*' -not -path './ls.txt' -print0 \
    | LC_ALL=C sort -z \
    | xargs -0 ls -l \
    | awk '
        function human(b,    u, i) {
          split("B K M G T", u, " ")
          i = 1
          while (b >= 1024 && i < 5) { b = b / 1024; i++ }
          if (i == 1) { return b "B" }
          return sprintf("%.1f%s", b, u[i])
        }
        { p = $9; for (i = 10; i <= NF; i++) { p = p " " $i }; printf "%s\t%s %7s %s\n", $5, $1, human($5), p }
      '
)"

LS_ALPHABETICALLY="$(printf '%s\n' "${LS_ROWS}" | cut -f2-)"
# -s (stable): files of the same size stay in alphabetical order
LS_BY_SIZE="$(printf '%s\n' "${LS_ROWS}" | LC_ALL=C sort -s -t $'\t' -k1,1nr | cut -f2-)"

cat <<EEE > "${TARGET}/ls.txt"
# sorted alphabetically (files from the same directory next to each other)

${LS_ALPHABETICALLY}

# sorted by size (biggest first)

${LS_BY_SIZE}
EEE

git -C "${TARGET}" add -A

# index.html is checked separately: lines where only the injected SOURCE_SHA differs are ignored (-I),
# otherwise there would be a commit on every run
INDEX_DIFF="$(git -C "${TARGET}" diff --cached -I '<title>[0-9a-f]{40}</title>' -- index.html)"

if [[ -z "${INDEX_DIFF}" ]] && git -C "${TARGET}" diff --cached --quiet -- . ':(exclude)index.html'; then
  echo "${0}: nothing changed in skills - no commit, no push"
  if [[ "${DRY_RUN}" == "1" ]]; then
    pause_for_inspection "nothing changed, nothing committed, nothing pushed."
  fi
  ci_listing
  ci_summary "nothing changed - no commit, no push"
  exit 0
fi

git -C "${TARGET}" \
  -c user.name="stopsopa.github.io pipeline" \
  -c user.email="pipeline@stopsopa.github.io" \
  commit -m "release from stopsopa.github.io ${SOURCE_SHA}"

# --dry-run stops here: commit exists only in the temporary clone
if [[ "${DRY_RUN}" == "1" ]]; then
  pause_for_inspection "committed but NOT pushed."
  exit 0
fi

git -C "${TARGET}" push origin "HEAD:${TARGET_BRANCH}"

ci_listing
ci_summary "released"

echo "${0}: skills released to ${TARGET_REPO_HTTPS} branch ${TARGET_BRANCH}"
