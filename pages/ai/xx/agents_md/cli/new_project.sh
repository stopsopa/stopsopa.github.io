
# Registers the git repository I am standing in as a new project of agents_md (pages/ai/xx/agents_md/CONTEXT.md):
# opens the tab "Projects" of the UI with the form "New project" already filled in. Nothing is saved by this
# script - the project is created when "Create project" is pressed in the form (the dev server has to run).
#
# Steps (every piece is a function of ./lib.sh, shared with the other scripts of this directory):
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
# Env vars (AGENTS_MD_WORKDIR, LOCAL_HOSTS, NODE_API_PORT_HTTPS): loaded from .env of the repository this script
# lives in and validated by ./lib.sh (described there) - works from any directory without any setup.
#
# The project is registered already? Open it: ./open_project.sh (ai agents_md -- open_project)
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

# after the arguments (--help needs nothing): env vars loaded + validated, functions agents_md_*
source "${_DIR}/lib.sh"

# 1. url of remote "origin"
GIT_URL="$(agents_md_git_url)" || exit 1

# 2. directory of the project relative to AGENTS_MD_WORKDIR
PROJECT_DIR="$(agents_md_project_dir)"

# 3. md files which exist here
MD_FILES="$(agents_md_md_files)"

# 4. url of the UI
QUERY="t=projects&new_project_git=$(agents_md_urlencode "${GIT_URL}")&project_dir=$(agents_md_urlencode "${PROJECT_DIR}")"

if [[ -n "${MD_FILES}" ]]; then
  QUERY="${QUERY}&md_files=$(agents_md_urlencode "${MD_FILES}")"
fi

URL="$(agents_md_ui_url "${QUERY}")"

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

agents_md_open "${URL}"
