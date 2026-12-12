
# Registers the git repository I am standing in as a new project of agents_md (pages/ai/xx/agents_md/CONTEXT.md):
# opens the tab "Projects" of the UI with the form "New project" already filled in. Nothing is saved by this
# script - the project is created when "Create project" is pressed in the form (the dev server has to run).
#
# Steps:
#   1. url of remote "origin" of the repository in pwd (git remote get-url origin). No repository / no origin: exit 1
#   2. directory of the project: pwd with AGENTS_MD_WORKDIR chopped off from the beginning
#        /Users/me/Workspace/STOPSOPA__play-app/STOPSOPA__play-app  ->  STOPSOPA__play-app/STOPSOPA__play-app
#      (pwd outside of AGENTS_MD_WORKDIR: the absolute path - the form accepts it too)
#   3. md files: AGENTS.md and CLAUDE.md, each only when it exists in pwd
#   4. url of the UI is built, printed and opened in the browser:
#        https://host:port/pages/ai/xx/agents_md/ui/index.html?t=projects
#            &new_project_git=git@github.com:stopsopa/play-app.git
#            &project_dir=STOPSOPA__play-app/STOPSOPA__play-app
#            &md_files=AGENTS.md,CLAUDE.md          <- only when found, without the param the form has no md files
#      Params are read by ../ui/ProjectsTab.tsx (../ui/UI.md "Create form filled from the url").
#
# Usage (from the directory of any repository):
#   ai agents_md -- new_project
#   ai agents_md -- new_project --print     # only prints the url (stdout), no browser
#   /bin/bash /abs/path/pages/ai/xx/agents_md/cli/new_project.sh
#   /bin/bash /abs/path/pages/ai/xx/agents_md/cli/new_project.sh --print
#   /bin/bash /abs/path/pages/ai/xx/agents_md/cli/new_project.sh --help
#
# Env vars - all required, validated with bash/require_non_empty_var.sh of the repository this script lives in
# (missing / not matching: clear error, exit 1). They are loaded from .env of that repository (the one which runs
# the dev server with the UI, bash/exportsource.sh), so it works from any directory without any setup.
# A variable already exported in the shell wins over .env.
#   AGENTS_MD_WORKDIR      ^/        absolute path, base of relative directories of projects
#   LOCAL_HOSTS                      host of the dev server (first one when more are listed)
#   NODE_API_PORT_HTTPS    ^[0-9]+$  https port of the dev server
# Origin of the UI is assembled from them: https://${LOCAL_HOSTS}:${NODE_API_PORT_HTTPS}
#
# Exit codes: 0 url printed (and opened), 1 any error (message says what and in which directory)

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

# root of the repository of this script (pages/ai/xx/agents_md/cli -> 5 up): its .env and bash/ helpers
_ROOT="$(cd "${_DIR}/../../../../.." && pwd)"

_ENV="${_ROOT}/.env"

PRINT="0"

while [[ "${#}" -gt 0 ]]; do
  case "${1}" in
    --print)
      PRINT="1"
      ;;
    --help)
      cat <<EEE

Opens the form "New project" of the agents_md UI filled with the git repository of the current directory:
url of remote origin, directory relative to AGENTS_MD_WORKDIR, AGENTS.md / CLAUDE.md when they exist here.
Nothing is saved until "Create project" is pressed in the form.

  /bin/bash "${_SCRIPT}"            # print the url and open it in the browser
  /bin/bash "${_SCRIPT}" --print    # only print the url
  /bin/bash "${_SCRIPT}" --help

EEE
      exit 0
      ;;
    *)
      echo "${0} error: unknown argument >${1}<, allowed: --print, --help"
      exit 1
      ;;
  esac
  shift
done

# .env of the repository of this script -> env vars (already exported ones are left alone)
if [[ ! -f "${_ENV}" ]]; then
  echo "${0} error: file _ENV=>${_ENV}< doesn't exist (called in _PWD=>${_PWD}<)"
  exit 1
fi

ENVEXPORTS="$(/bin/bash "${_ROOT}/bash/exportsource.sh" "${_ENV}")"

if [[ "${?}" != "0" ]]; then
  echo "${0} error: can't load _ENV=>${_ENV}< with ${_ROOT}/bash/exportsource.sh (called in _PWD=>${_PWD}<)"
  exit 1
fi

eval "${ENVEXPORTS}"

source "${_ROOT}/bash/require_non_empty_var.sh"

# every env var used below: has to be defined and look right, otherwise exit 1 with the name of the variable
require_non_empty_and_matching_var "${0}" "AGENTS_MD_WORKDIR" "^/"
require_non_empty_var "${0}" "LOCAL_HOSTS"
require_non_empty_and_matching_var "${0}" "NODE_API_PORT_HTTPS" "^[0-9]+$"

# Value of a param of the query string: everything except characters safe (and readable) in a url is %XX encoded.
#   urlencode "git@github.com:stopsopa/play-app.git"   ->  git@github.com:stopsopa/play-app.git
#   urlencode "my dir/a&b"                             ->  my%20dir/a%26b
function urlencode {
  local LC_ALL=C
  local TEXT="${1}"
  local OUT=""
  local CHAR=""
  local I=0

  for (( I = 0; I < ${#TEXT}; I++ )); do
    CHAR="${TEXT:${I}:1}"

    case "${CHAR}" in
      [a-zA-Z0-9._~/:@,-])
        OUT="${OUT}${CHAR}"
        ;;
      *)
        OUT="${OUT}$(printf '%%%02X' "'${CHAR}")"
        ;;
    esac
  done

  printf '%s' "${OUT}"
}

# 1. url of remote "origin"
if ! git -C "${_PWD}" rev-parse --is-inside-work-tree 1> /dev/null 2> /dev/null; then
  echo "${0} error: not a git repository (called in _PWD=>${_PWD}<)"
  exit 1
fi

GIT_URL="$(git -C "${_PWD}" remote get-url origin 2> /dev/null)"

if [[ -z "${GIT_URL}" ]]; then
  echo "${0} error: git repository has no remote 'origin' - 'git remote get-url origin' failed (called in _PWD=>${_PWD}<)"
  exit 1
fi

# 2. directory of the project relative to AGENTS_MD_WORKDIR
# without "/" at the end
WORKDIR="${AGENTS_MD_WORKDIR%/}"

if [[ "${_PWD}" == "${WORKDIR}/"* ]]; then
  PROJECT_DIR="${_PWD#"${WORKDIR}/"}"
else
  # outside of AGENTS_MD_WORKDIR (or the workdir itself): the form accepts an absolute path too
  PROJECT_DIR="${_PWD}"
fi

# 3. md files which exist here
MD_FILES=""

for FILE in AGENTS.md CLAUDE.md; do
  if [[ -f "${_PWD}/${FILE}" ]]; then
    if [[ -n "${MD_FILES}" ]]; then
      MD_FILES="${MD_FILES},"
    fi

    MD_FILES="${MD_FILES}${FILE}"
  fi
done

# 4. url of the UI, origin assembled from .env: https://LOCAL_HOSTS:NODE_API_PORT_HTTPS
# LOCAL_HOSTS can list more hosts: the first one
HOST="${LOCAL_HOSTS%%[ ,]*}"

ORIGIN="https://${HOST}:${NODE_API_PORT_HTTPS}"

URL="${ORIGIN}/pages/ai/xx/agents_md/ui/index.html?t=projects&new_project_git=$(urlencode "${GIT_URL}")&project_dir=$(urlencode "${PROJECT_DIR}")"

if [[ -n "${MD_FILES}" ]]; then
  URL="${URL}&md_files=$(urlencode "${MD_FILES}")"
fi

if [[ "${PRINT}" == "1" ]]; then
  echo "${URL}"
  exit 0
fi

cat <<EEE

git url:      ${GIT_URL}
project dir:  ${PROJECT_DIR}
md files:     ${MD_FILES:-(no AGENTS.md / CLAUDE.md here)}

${URL}

EEE

# macOS: open, linux: xdg-open. None of them: the url above is all we can do
if command -v open 1> /dev/null 2> /dev/null; then
  open "${URL}"
elif command -v xdg-open 1> /dev/null 2> /dev/null; then
  xdg-open "${URL}"
else
  echo "${0}: no 'open' nor 'xdg-open' command, open the url above by hand"
fi
