
# Library of the scripts of this directory (new_project.sh, open_project.sh ...): everything they share - env vars
# of the dev server, the url of the agents_md UI, and what can be told about the git repository in pwd.
# One place for that logic, so every script of ./cli builds the same urls and the same name of a project.
#
# Usage - source it at the beginning of a script (after _DIR is known), then call the functions:
#
#   source "${_DIR}/lib.sh"
#
#   agents_md_origin                                    # https://stopsopa.github.io.com:4339
#   agents_md_ui_url "t=projects"                       # https://host:port/pages/ai/xx/agents_md/ui/index.html?t=projects
#   agents_md_urlencode "my dir/a&b"                    # my%20dir/a%26b
#   agents_md_git_url                                   # git@github.com:stopsopa/play-app.git  (origin of pwd)
#   agents_md_project_name "git@github.com:stopsopa/play-app.git"       # github.com:stopsopa__play-app.git
#   agents_md_project_name "https://github.com/stopsopa/play-app"       # github.com:stopsopa__play-app.git
#   agents_md_project_dir                               # STOPSOPA__play-app/STOPSOPA__play-app  (pwd without AGENTS_MD_WORKDIR)
#   agents_md_md_files                                  # AGENTS.md,CLAUDE.md  (the ones which exist in pwd, can be empty)
#   agents_md_open "https://..."                        # opens the url in the browser
#   agents_md_require_server || exit 1                  # the dev server answers? No: says how to start it ("sopa"), return 1
#   agents_md_wait_for_server || exit 1                 # the same, but in a loop: says "sopa", waits for a key, checks again
#                                                       # ... until the server answers (no terminal: return 1 at once)
#   agents_md_project_exists "github.com:stopsopa__play-app.git"   # asks matcher (./matcher.sh): exit code 0 - it is
#                                                       # a project of agents_md, 1 - it is not, 2 - matcher didn't say
#   agents_md_project_restore "github.com:stopsopa__play-app.git" "STOPSOPA__play-app/STOPSOPA__play-app"
#                                                       # brings back a deleted project: exit code 0 - restored,
#                                                       # 1 - there is no such deleted project, 2 - failed
#
# Functions print the value to stdout (no new line). The ones which can fail print the reason to stderr and
# return 1 - "exit" inside $(...) would end only the subshell, so the caller decides:
#
#   GIT_URL="$(agents_md_git_url)" || exit 1
#   NAME="$(agents_md_project_name "${GIT_URL}")" || exit 1
#
# Sourcing does one thing at once: env vars. .env of the repository this file lives in (the one which runs the dev
# server with the UI) is loaded with bash/exportsource.sh (a variable already exported in the shell wins) and all
# env vars used here are validated with bash/require_non_empty_var.sh - missing / not matching: error, exit 1:
#   AGENTS_MD_WORKDIR      ^/        absolute path, base of relative directories of projects
#   LOCAL_HOSTS                      host of the dev server (first one when more are listed)
#   NODE_API_PORT_HTTPS    ^[0-9]+$  https port of the dev server
# So scripts using it work from any directory, without any setup.
#
# Called directly it prints the origin of the dev server (handy in other scripts / by hand):
#   /bin/bash /abs/path/pages/ai/xx/agents_md/cli/lib.sh        # https://stopsopa.github.io.com:4339
#
# All functions work on pwd (the repository "ai" was typed in), never on the location of this file.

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

# root of the repository of this file (pages/ai/xx/agents_md/cli -> 5 up): its .env and bash/ helpers
_ROOT="$(cd "${_DIR}/../../../../.." && pwd)"

_ENV="${_ROOT}/.env"

# .env of the repository of this file -> env vars (already exported ones are left alone)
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

# Origin of the dev server which serves the UI, assembled from .env: https://LOCAL_HOSTS:NODE_API_PORT_HTTPS
#   agents_md_origin   ->  https://stopsopa.github.io.com:4339
function agents_md_origin {
  # LOCAL_HOSTS can list more hosts: the first one
  local HOST="${LOCAL_HOSTS%%[ ,]*}"

  printf '%s' "https://${HOST}:${NODE_API_PORT_HTTPS}"
}

# Url of the agents_md UI with the given query string (values already encoded with agents_md_urlencode).
#   agents_md_ui_url "t=project&project=github.com:stopsopa__play-app.git"
#     ->  https://stopsopa.github.io.com:4339/pages/ai/xx/agents_md/ui/index.html?t=project&project=github.com:stopsopa__play-app.git
#   agents_md_ui_url   ->  .../index.html
function agents_md_ui_url {
  local QUERY="${1}"
  local URL="$(agents_md_origin)/pages/ai/xx/agents_md/ui/index.html"

  if [[ -n "${QUERY}" ]]; then
    URL="${URL}?${QUERY}"
  fi

  printf '%s' "${URL}"
}

# Value of a param of the query string: everything except characters safe (and readable) in a url is %XX encoded.
#   agents_md_urlencode "git@github.com:stopsopa/play-app.git"   ->  git@github.com:stopsopa/play-app.git
#   agents_md_urlencode "my dir/a&b"                             ->  my%20dir/a%26b
function agents_md_urlencode {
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

# Url of remote "origin" of the git repository in pwd. Not a repository / no origin: reason on stderr, return 1.
#   GIT_URL="$(agents_md_git_url)" || exit 1      # git@github.com:stopsopa/play-app.git
function agents_md_git_url {
  if ! git -C "${_PWD}" rev-parse --is-inside-work-tree 1> /dev/null 2> /dev/null; then
    echo "${0} error: not a git repository (called in _PWD=>${_PWD}<)" 1>&2
    return 1
  fi

  local GIT_URL="$(git -C "${_PWD}" remote get-url origin 2> /dev/null)"

  if [[ -z "${GIT_URL}" ]]; then
    echo "${0} error: git repository has no remote 'origin' - 'git remote get-url origin' failed (called in _PWD=>${_PWD}<)" 1>&2
    return 1
  fi

  printf '%s' "${GIT_URL}"
}

# Step 4 of agents_md_project_name (encodeSegment() of ../lib/projectName.ts): every "_" except a single one
# between two other characters -> "~"
#   agents_md_encode_segment "__claude"  ->  ~~claude
#   agents_md_encode_segment "a_b__c_"   ->  a_b~~c~
function agents_md_encode_segment {
  local SEGMENT="${1}"
  local OUT=""
  local RUN=""
  local I=0
  local C=""
  local LEN="${#SEGMENT}"
  # in a variable: bare ~ in the replacement of ${X//_/~} is expanded to $HOME
  local TILDE="~"

  while [[ "${I}" -lt "${LEN}" ]]; do
    C="${SEGMENT:${I}:1}"

    if [[ "${C}" == "_" ]]; then
      RUN="${RUN}_"
    else
      if [[ -n "${RUN}" ]]; then
        # single "_" which is not at the beginning stays, the rest -> "~"
        if [[ "${RUN}" == "_" && -n "${OUT}" ]]; then
          OUT="${OUT}_"
        else
          OUT="${OUT}${RUN//_/${TILDE}}"
        fi

        RUN=""
      fi

      OUT="${OUT}${C}"
    fi

    I=$((I + 1))
  done

  # "_" at the end
  OUT="${OUT}${RUN//_/${TILDE}}"

  printf '%s' "${OUT}"
}

# Name of a project of agents_md: git url normalised to a form which can be a file name.
# The same logic as normaliseGitUrl() of ../lib/projectName.ts (express and the UI use that one) - KEEP BOTH IN SYNC:
#   1. "git@" or "http(s)://" is removed from the beginning
#   2. host and path are separated with ":"
#   3. "/" at the end is removed, ".git" is added when missing
#   4. in every segment each "_" which is NOT a single "_" between two other characters -> "~"
#      (keeps the way back unambiguous: __claude -> ~~claude, my_repo stays my_repo)
#   5. segments joined with "__" (instead of "/")
# Not a git url / not allowed characters: reason on stderr, return 1.
#   agents_md_project_name "git@github.com:stopsopa/play-app.git"     ->  github.com:stopsopa__play-app.git
#   agents_md_project_name "https://github.com/stopsopa/play-app.git" ->  github.com:stopsopa__play-app.git
#   agents_md_project_name "https://github.com/stopsopa/play-app"     ->  github.com:stopsopa__play-app.git
#   agents_md_project_name "git@github.com:stopsopa/__claude.git"     ->  github.com:stopsopa__~~claude.git
#   NAME="$(agents_md_project_name "${GIT_URL}")" || exit 1
function agents_md_project_name {
  local URL="${1}"

  # trim
  URL="${URL#"${URL%%[![:space:]]*}"}"
  URL="${URL%"${URL##*[![:space:]]}"}"

  # regexes in variables: the way which works in every version of bash
  local SSH='^git@([^:/]+):(.+)$'
  local HTTPS='^https?://([^:/]+)/(.+)$'
  local HOST_OK='^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?$'
  local SEGMENT_OK='^[A-Za-z0-9._-]+$'

  local HOST=""
  local REPO=""

  if [[ "${URL}" =~ ${SSH} ]] || [[ "${URL}" =~ ${HTTPS} ]]; then
    HOST="${BASH_REMATCH[1]}"
    REPO="${BASH_REMATCH[2]}"
  else
    echo "${0} error: >${URL}< is not a git url, expected git@github.com:owner/repo.git or https://github.com/owner/repo.git" 1>&2
    return 1
  fi

  if ! [[ "${HOST}" =~ ${HOST_OK} ]]; then
    echo "${0} error: git url >${URL}<: not allowed characters in the host >${HOST}<" 1>&2
    return 1
  fi

  # "/" at the end removed
  while [[ "${REPO}" == */ ]]; do
    REPO="${REPO%/}"
  done

  if [[ "${REPO}" != *.git ]]; then
    REPO="${REPO}.git"
  fi

  local NAME=""
  local SEGMENT=""
  local LEFT="${REPO}"

  # segment by segment (an empty one - "a//b" - is refused like any other not allowed segment)
  while true; do
    SEGMENT="${LEFT%%/*}"

    if ! [[ "${SEGMENT}" =~ ${SEGMENT_OK} ]] || [[ "${SEGMENT}" == "." || "${SEGMENT}" == ".." ]]; then
      echo "${0} error: git url >${URL}<: not allowed segment >${SEGMENT}< (allowed characters: A-Z a-z 0-9 . _ -)" 1>&2
      return 1
    fi

    SEGMENT="$(agents_md_encode_segment "${SEGMENT}")"

    if [[ -n "${NAME}" ]]; then
      NAME="${NAME}__"
    fi

    NAME="${NAME}${SEGMENT}"

    # last segment: nothing left
    if [[ "${LEFT}" != */* ]]; then
      break
    fi

    LEFT="${LEFT#*/}"
  done

  printf '%s' "${HOST}:${NAME}"
}

# Directory of the project: pwd with AGENTS_MD_WORKDIR chopped off from the beginning.
# pwd outside of AGENTS_MD_WORKDIR (or the workdir itself): the absolute path (agents_md accepts it too).
#   agents_md_project_dir   ->  STOPSOPA__play-app/STOPSOPA__play-app
function agents_md_project_dir {
  # without "/" at the end
  local WORKDIR="${AGENTS_MD_WORKDIR%/}"

  if [[ "${_PWD}" == "${WORKDIR}/"* ]]; then
    printf '%s' "${_PWD#"${WORKDIR}/"}"
  else
    printf '%s' "${_PWD}"
  fi
}

# AGENTS.md and CLAUDE.md, each only when it exists in pwd, separated with ",". None: empty.
#   agents_md_md_files   ->  AGENTS.md,CLAUDE.md
function agents_md_md_files {
  local MD_FILES=""
  local FILE=""

  for FILE in AGENTS.md CLAUDE.md; do
    if [[ -f "${_PWD}/${FILE}" ]]; then
      if [[ -n "${MD_FILES}" ]]; then
        MD_FILES="${MD_FILES},"
      fi

      MD_FILES="${MD_FILES}${FILE}"
    fi
  done

  printf '%s' "${MD_FILES}"
}

# One quick check if the dev server answers, prints nothing: return 0 - it does, 1 - it doesn't.
# What is asked and why: see agents_md_require_server
#   if agents_md_server_running; then ... fi
function agents_md_server_running {
  curl -k -s -o /dev/null --max-time 3 "$(agents_md_origin)/agents_md/matcher/status"
}

# Is the dev server (the one which serves the UI) running? A script which is going to open a page of the UI in
# the browser asks first: a browser tab with "can't connect" says nothing about what to do.
# Asked with one quick request to GET /agents_md/matcher/status (it never starts the matcher process).
# Any http answer = running (-k: the certificate of the local server is self signed). No answer in 3 seconds /
# connection refused: the reason and the way to start the server go to stderr, return 1.
#   agents_md_require_server || exit 1
function agents_md_require_server {
  local ORIGIN

  ORIGIN="$(agents_md_origin)"

  if agents_md_server_running; then
    return 0
  fi

  cat <<EEE 1>&2

${0} error: the dev server is not running: nobody answers on ORIGIN=>${ORIGIN}<

start it with the alias:

    sopa

and run this command again

EEE

  return 1
}

# Interactive version of agents_md_require_server: doesn't give up when the dev server is not running.
# In a loop: check, no answer = say how to start it ("sopa", in another terminal), wait for any key, check again.
# Ends with return 0 when the server answers (Ctrl+C ends the whole script).
# stdin is not a terminal (called by a script / AI agent): nobody can press a key, so it is the same as
# agents_md_require_server - message and return 1. All messages go to stderr.
#   agents_md_wait_for_server || exit 1
function agents_md_wait_for_server {
  if [[ ! -t 0 ]]; then
    agents_md_require_server
    return "${?}"
  fi

  local ORIGIN

  ORIGIN="$(agents_md_origin)"

  while ! agents_md_server_running; do
    cat <<EEE 1>&2

the dev server is not running: nobody answers on ORIGIN=>${ORIGIN}<

start it in another terminal with the alias:

    sopa

then press any key to check again (Ctrl+C to quit)

EEE

    # failed read = the terminal is gone: without this check the loop would spin forever
    if ! IFS= read -r -s -n 1; then
      echo "${0} error: can't read a key from the terminal (called in _PWD=>${_PWD}<)" 1>&2
      return 1
    fi

    echo "checking ..." 1>&2
  done

  return 0
}

# Is there a project with this name in agents_md? Asked from the matcher process - the one which keeps all
# projects in memory - through ./matcher.sh (right next to this file; it starts the process when it is not
# running): cmd "project". Nothing is read from the disk here, so no knowledge of where the json files are.
# Prints nothing. Return code:
#   0 - the project exists
#   1 - there is no such project (matcher answered 404)
#   2 - not known: matcher could not be asked / answered something else. The reason goes to stderr
#   if agents_md_project_exists "${NAME}"; then ... fi
#   agents_md_project_exists "${NAME}"; CODE="${?}"     # when 2 has to be told from 1
function agents_md_project_exists {
  local NAME="${1}"

  local RESPONSE

  # the name as a json string ('"..."'): matcher.sh sends a value which is valid json as json
  RESPONSE="$(/bin/bash "${_DIR}/matcher.sh" project name="\"${NAME}\"" 2>&1)"

  if [[ "${?}" != "0" ]]; then
    echo "${0} error: can't ask matcher about project NAME=>${NAME}< (${_DIR}/matcher.sh): ${RESPONSE}" 1>&2
    return 2
  fi

  local STATE

  # the answer has "project" (exists), or "error" with "status": 404 (doesn't exist), or something else
  STATE="$(jq -r 'if .data.project.name then "yes" elif .data.status == 404 then "no" else (.data.error // "unexpected answer") end' <<< "${RESPONSE}" 2> /dev/null)"

  if [[ "${STATE}" == "yes" ]]; then
    return 0
  fi

  if [[ "${STATE}" == "no" ]]; then
    return 1
  fi

  echo "${0} error: matcher didn't say if project NAME=>${NAME}< exists: STATE=>${STATE}< RESPONSE=>${RESPONSE}<" 1>&2
  return 2
}

# Brings back a deleted project (cmd "project_restore" of matcher, asked through ./matcher.sh): its json file is still
# in AGENTS_MD_STORAGE/projects with "deleted": true - the flag is removed, the lists of snippets are as they were.
# Second argument: directory of the project now (agents_md_project_dir), it replaces the one from the json file.
# Prints nothing. Return code:
#   0 - restored
#   1 - there is no deleted project with this name
#   2 - failed, the reason goes to stderr
#   agents_md_project_restore "${NAME}" "${PROJECT_DIR}"; CODE="${?}"
function agents_md_project_restore {
  local NAME="${1}"
  local PROJECT_DIR="${2}"

  local REQUEST
  local RESPONSE
  local STATE

  REQUEST="$(jq -cn --arg name "${NAME}" --arg dir "${PROJECT_DIR}" '{cmd: "project_restore", name: $name, project_dir: $dir}')"

  RESPONSE="$(/bin/bash "${_DIR}/matcher.sh" "${REQUEST}" 2>&1)"

  if [[ "${?}" != "0" ]]; then
    echo "${0} error: can't ask matcher to restore project NAME=>${NAME}< (${_DIR}/matcher.sh): ${RESPONSE}" 1>&2
    return 2
  fi

  STATE="$(jq -r 'if .data.restored == true then "yes" elif .data.restored == false or .data.status == 404 then "no" else (.data.error // "unexpected answer") end' <<< "${RESPONSE}" 2> /dev/null)"

  if [[ "${STATE}" == "yes" ]]; then
    return 0
  fi

  if [[ "${STATE}" == "no" ]]; then
    return 1
  fi

  echo "${0} error: project NAME=>${NAME}< not restored: STATE=>${STATE}< RESPONSE=>${RESPONSE}<" 1>&2
  return 2
}

# Opens the url in the browser: macOS - open, linux - xdg-open. None of them: says so, the caller printed the url.
#   agents_md_open "${URL}"
function agents_md_open {
  local URL="${1}"

  if command -v open 1> /dev/null 2> /dev/null; then
    open "${URL}"
  elif command -v xdg-open 1> /dev/null 2> /dev/null; then
    xdg-open "${URL}"
  else
    echo "${0}: no 'open' nor 'xdg-open' command, open the url by hand: ${URL}"
  fi
}

# called directly (not sourced): print the origin of the dev server
if [[ "${BASH_SOURCE[0]}" == "${0}" ]]; then
  agents_md_origin
  echo ""
fi
