
# Registers the git repository I am standing in as a new project of agents_md (pages/ai/xx/agents_md/CONTEXT.md):
# opens the tab "Projects" of the UI with the form "New project" already filled in. Nothing is saved by this
# script - the project is created when "Create project" is pressed in the form (the dev server has to run).
#
# The repository is ALREADY a project of agents_md (matcher is asked, through ./matcher.sh): there is
# nothing to create, so instead of the form the page of that project is opened (tab "Project"):
#   https://host:port/pages/ai/xx/agents_md/ui/index.html?t=project&project=github.com:stopsopa__play-app.git
# (The UI does the same on its own when it gets a "new project" link of an existing project - e.g. an old link.)
#
# The repository WAS a project and it was deleted: its json file is still there, only marked with "deleted": true
# (../ui/UI.md "Delete mode"). It is restored right away through matcher - the one thing this script changes - with
# the lists of snippets it had and the current directory, and the page of the project is opened. There "insert" of
# the box "Matching snippets" fills the md files again.
# With --print nothing is restored: the url of the form is printed, the form offers the data of the deleted project.
#
# Steps (every piece is a function of ./lib.sh, shared with the other scripts of this directory):
#   1. url of remote "origin" of the repository in pwd (git remote get-url origin). No repository / no origin: exit 1
#   1b. name of the project from that url; matcher knows such a project (lib.sh agents_md_project_exists):
#       url of the tab "Project" is printed / opened, end
#   1c. it doesn't, but there is a deleted one (lib.sh agents_md_project_restore): restored, then as in 1b
#   2. directory of the project (needed already by 1c): pwd with AGENTS_MD_WORKDIR chopped off from the beginning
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
# Needs what ./matcher.sh needs (all AGENTS_MD_* env vars of the same .env, the compiled matcher binary, jq).
# Matcher can't be asked: the reason is printed and the form is opened as for a new project - the UI checks again.
#
# Env vars (AGENTS_MD_WORKDIR, LOCAL_HOSTS, NODE_API_PORT_HTTPS): loaded from .env of the repository this script
# lives in and validated by ./lib.sh (described there) - works from any directory without any setup.
#
# (./open_project.sh, "ai agents_md -- open_project", opens a registered project directly.)
#
# The dev server is not running (nobody answers on its url): the script says so, suggests to start it with the
# alias "sopa" and exits with 1 - nothing is opened. Not checked with --print.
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
The repository is already a project of agents_md: the page of that project is opened instead.
The repository was a project which is deleted: the project is restored and its page is opened (not with --print).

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

# a page of the UI is going to be opened in the browser: the dev server has to run. It doesn't: how to start it
# (alias "sopa") is printed and the script ends. --print only prints the url, it doesn't need the server
if [[ "${PRINT}" != "1" ]]; then
  agents_md_require_server || exit 1
fi

# 1. url of remote "origin"
GIT_URL="$(agents_md_git_url)" || exit 1

# 1b. already registered: the page of the project instead of the form "New project".
#     Asked from matcher (lib.sh agents_md_project_exists -> ./matcher.sh). Matcher didn't say (exit code 2, the
#     reason is printed): the form is opened as before - the UI checks the same thing again
NAME="$(agents_md_project_name "${GIT_URL}")" || exit 1

# directory of the project relative to AGENTS_MD_WORKDIR
PROJECT_DIR="$(agents_md_project_dir)"

agents_md_project_exists "${NAME}"

EXISTS="${?}"

INFO="this repository is already a project of agents_md - opening it:"

# 1c. no such project: maybe it is a deleted one. Restored only when the page is really going to be opened.
#     Failed (code 2, the reason is printed): the form below, it offers the data of the deleted project too
if [[ "${EXISTS}" == "1" && "${PRINT}" != "1" ]]; then
  if agents_md_project_restore "${NAME}" "${PROJECT_DIR}"; then
    EXISTS="0"

    INFO="this repository was a deleted project of agents_md - restored, opening it:"
  fi
fi

if [[ "${EXISTS}" == "0" ]]; then

  URL="$(agents_md_ui_url "t=project&project=$(agents_md_urlencode "${NAME}")")"

  if [[ "${PRINT}" == "1" ]]; then
    echo "${URL}"
    exit 0
  fi

  cat <<EEE

git url:  ${GIT_URL}
project:  ${NAME}

${INFO}

${URL}

EEE

  agents_md_open "${URL}"

  exit 0
fi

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
