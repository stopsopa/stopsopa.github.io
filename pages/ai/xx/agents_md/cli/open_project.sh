
# Opens the project of the git repository I am standing in in the agents_md UI (tab "Project") for inspection:
# its md files, are they in sync with their snippets, the editor of each of them (the dev server has to run).
#
#   https://host:port/pages/ai/xx/agents_md/ui/index.html?t=project&project=github.com:stopsopa__play-app.git
#
# Steps (every piece is a function of ./lib.sh, shared with the other scripts of this directory):
#   1. url of remote "origin" of the repository in pwd (git remote get-url origin). No repository / no origin: exit 1
#   2. name of the project from that url (the same normalisation as ../lib/projectName.ts):
#        git@github.com:stopsopa/play-app.git  ->  github.com:stopsopa__play-app.git
#   3. the dev server has to answer: waits for it in a loop (see below)
#   4. url of the UI is built, printed and opened in the browser
#
# It doesn't check if the project is registered: the tab "Project" says "not found" then.
# Register it first with ./new_project.sh (ai agents_md -- new_project).
#
# Usage (from the directory of any repository):
#   ai agents_md -- open_project
#   ai agents_md -- open_project --print     # only prints the url (stdout), no browser
#   /bin/bash /abs/path/pages/ai/xx/agents_md/cli/open_project.sh
#   /bin/bash /abs/path/pages/ai/xx/agents_md/cli/open_project.sh --print
#   /bin/bash /abs/path/pages/ai/xx/agents_md/cli/open_project.sh --help
#
# Env vars (AGENTS_MD_WORKDIR, LOCAL_HOSTS, NODE_API_PORT_HTTPS): loaded from .env of the repository this script
# lives in and validated by ./lib.sh (described there) - works from any directory without any setup.
#
# The dev server is not running (nobody answers on its url): the script says so, suggests to start it with the
# alias "sopa" (in another terminal) and waits for any key, then checks again - and so on until the server answers.
# Only then the url is printed and opened. Ctrl+C to quit.
# Without a terminal on stdin (scripts, AI agents) it doesn't wait: the same suggestion and exit 1.
# Not checked with --print.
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

Opens the project of the git repository of the current directory in the agents_md UI (tab "Project").
The name of the project comes from the url of remote origin: git@github.com:owner/repo.git -> github.com:owner__repo.git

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

# 2. name of the project
NAME="$(agents_md_project_name "${GIT_URL}")" || exit 1

# 3. a page of the UI is going to be opened in the browser: the dev server has to run. It doesn't: how to start it
# (alias "sopa") is printed and checked again after a key is pressed, until it runs.
# After steps 1 and 2, so nobody waits for the server only to be told that this is not a git repository.
# --print only prints the url, it doesn't need the server
if [[ "${PRINT}" != "1" ]]; then
  agents_md_wait_for_server || exit 1
fi

# 4. url of the UI
URL="$(agents_md_ui_url "t=project&project=$(agents_md_urlencode "${NAME}")")"

if [[ "${PRINT}" == "1" ]]; then
  echo "${URL}"
  exit 0
fi

cat <<EEE

git url:  ${GIT_URL}
project:  ${NAME}

${URL}

EEE

agents_md_open "${URL}"
