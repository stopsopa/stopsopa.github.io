#
# Shell entry to the matcher process (../matcher/MATCHER.md): calls any of its "endpoints" (cmd of a request)
# from the terminal, the same way the express server does it through createClient() of
# bash/socket/socket_on_demand/onDemandSocket.ts - and it talks to the very same process.
#
# Why: express is the only consumer of matcher which works without any setup. This script gives the same to the
# shell: it loads .env of this repository itself (the same env vars express reads), so no "export AGENTS_MD_..."
# is needed and pwd doesn't matter.
# The process is started when it is not running and stays alive for consecutive calls until
# AGENTS_MD_MATCHER_KEEP_ALIVE_SEC pass without a request (then it stops itself) - all done by
# ../matcher/request.sh (-> bash/socket/socket_on_demand/onDemandSocket.sh), this script only prepares env vars
# and json of the request.
#
# One process for everybody: this script and express use the same socket (AGENTS_MD_MATCHER_SOCKET from .env,
# relative to the root of the repository), the same lock, the same binary and start it the same way
# ("matcher --flag matcher85884"). So no matter who started it first (the server or this script) the other one
# finds it listening on the socket and reuses it - only one instance per socket can live (lock).
# To see that process (the same command the UI of the server shows, "--flag matcher85884" is only a label for ps):
#
#   ps -axo pid,rss,etime,command | grep '[m]atcher85884'
#
#   watch -n 1 "ps -axo pid,rss,etime,command | grep '[m]atcher85884' | awk '{printf \"pid %s   mem %.1f MB   up %s   %s\n\", \$1, \$2/1024, \$3, \$4}'"
#       # pid 4242   mem 12.3 MB   up 00:17   /abs/path/pages/ai/xx/agents_md/matcher/target/release/matcher
#
# Usage (from any directory). Response: one line of json on stdout, pipe to jq to format it:
#
#   # 1. cmd + key=value pairs. A value which is valid json (number, true, array, object ...) is sent as json,
#   #    anything else as a string
#   /bin/bash pages/ai/xx/agents_md/cli/matcher.sh tags
#       # {"cmd":"tags"}
#   /bin/bash pages/ai/xx/agents_md/cli/matcher.sh match file=/abs/path/AGENTS.md min_similarity=70 | jq
#       # {"cmd":"match","file":"/abs/path/AGENTS.md","min_similarity":70}
#   /bin/bash pages/ai/xx/agents_md/cli/matcher.sh match file=/abs/AGENTS.md snippets='["css.md","node/esm.md"]'
#   /bin/bash pages/ai/xx/agents_md/cli/matcher.sh search query='{"tags":["css"]}' | jq
#   /bin/bash pages/ai/xx/agents_md/cli/matcher.sh get file=css/nesting.md
#   /bin/bash pages/ai/xx/agents_md/cli/matcher.sh project name=github.com:stopsopa__play-app.git
#   /bin/bash pages/ai/xx/agents_md/cli/matcher.sh get file='"123"'
#       # quotes inside = force a string: {"cmd":"get","file":"123"}
#
#   # 2. whole json of the request as the only argument
#   /bin/bash pages/ai/xx/agents_md/cli/matcher.sh '{"cmd":"projects"}' | jq
#
#   # 3. whole json of the request on stdin (no arguments), formatted json works too
#   echo '{"cmd":"snippets"}' | /bin/bash pages/ai/xx/agents_md/cli/matcher.sh
#   cat request.json | /bin/bash pages/ai/xx/agents_md/cli/matcher.sh
#
#   # 4. messages of the protocol which are not requests - sent straight to the socket, they never start the process
#   /bin/bash pages/ai/xx/agents_md/cli/matcher.sh status
#       # {"ok":true,"data":{"pid":4242,"idle_ms":12000,"keep_alive_ms":30000,"left_ms":18000}}
#       # doesn't restart the AGENTS_MD_MATCHER_KEEP_ALIVE_SEC countdown. Not running: message on stderr, exit 1
#   /bin/bash pages/ai/xx/agents_md/cli/matcher.sh kill
#       # stops the process now (e.g. after "xx compile" - the running process is still the old binary)
#
# List of cmd and their fields: ../matcher/MATCHER.md "Requests".
#
# Env vars - from .env of this repository (a variable already exported in the shell wins):
#   AGENTS_MD_MATCHER_SOCKET         - (required) unix socket of the process
#   AGENTS_MD_MATCHER_CONFIG         - (required) config.json of agents_md, relative to the root of the repository
#   AGENTS_MD_MATCHER_KEEP_ALIVE_SEC - (required, integer) how long the process lives after the last request
#   AGENTS_MD_WORKDIR                - (required, absolute) base of relative AGENTS_MD_SNIPPETS_DIR / AGENTS_MD_PROJECTS_DIR
#   AGENTS_MD_SNIPPETS_DIR           - (required) directory with snippets, relative one is resolved from
#                                      AGENTS_MD_WORKDIR - the same as express does (express/lib/snippetsDir.ts)
#   AGENTS_MD_MATCHER_LOCK, AGENTS_MD_MATCHER_LOG, AGENTS_MD_PROJECTS_DIR - optional, passed to the process as they are
#   TIMEOUT_SEC                      - (default 10) total time for the request, see ../matcher/request.sh
#
# NOTICE: env vars are read by the process only when it starts. When it already runs (started by express or by
#         an earlier call) it just answers - so a changed AGENTS_MD_MATCHER_KEEP_ALIVE_SEC needs "kill" first.
#
# Steps:
#   1. load .env (bash/exportsource.sh) and validate the env vars above (bash/require_non_empty_var.sh)
#   2. "status" / "kill": send to the socket with nc, print the answer, end
#   3. build json of the request: from arguments, or take it from stdin
#   4. pass it to ../matcher/request.sh (starts the process when needed) and exit with its exit code
#
# exit code: 0 - response with "ok":true (also when "data" has "error" - that is a valid answer of matcher),
#            1 - anything else
#

_SHELL="$(ps -p $$ -o comm=)"; # bash || sh || zsh
_SHELL="$(basename ${_SHELL//-/})"
case ${_SHELL} in
  zsh)
    _DIR="$( cd "$( dirname "${(%):-%x}" )" && pwd -P )"
    ;;
  sh)
    # be carefull this will not work when sourcing this file in sh shell
    # will though work when called /bin/sh my_script.sh from any shell
    _DIR="$( cd "$( dirname "${0}" )" && pwd -P )"
    ;;
  *)
    _DIR="$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd -P )"
    ;;
esac
_PWD="$(pwd)"

# root of the repository of this file (pages/ai/xx/agents_md/cli -> 5 up): its .env and bash/ helpers
_ROOT="$(cd "${_DIR}/../../../../.." && pwd)"

_ENV="${_ROOT}/.env"

# .env of the repository of this file -> env vars (already exported ones are left alone)
if [[ ! -f "${_ENV}" ]]; then
  echo "${0} error: file _ENV=>${_ENV}< doesn't exist (called in _PWD=>${_PWD}<)" >&2
  exit 1
fi

ENVEXPORTS="$(/bin/bash "${_ROOT}/bash/exportsource.sh" "${_ENV}")"

if [[ "${?}" != "0" ]]; then
  echo "${0} error: can't load _ENV=>${_ENV}< with ${_ROOT}/bash/exportsource.sh (called in _PWD=>${_PWD}<)" >&2
  exit 1
fi

eval "${ENVEXPORTS}"

source "${_ROOT}/bash/require_non_empty_var.sh"

# every env var needed to start the process the way express does: missing / not matching -> exit 1
require_non_empty_var "${0}" "AGENTS_MD_MATCHER_SOCKET"
require_non_empty_var "${0}" "AGENTS_MD_MATCHER_CONFIG"
require_non_empty_var "${0}" "AGENTS_MD_SNIPPETS_DIR"
require_non_empty_and_matching_var "${0}" "AGENTS_MD_MATCHER_KEEP_ALIVE_SEC" "^[0-9]+$"
require_non_empty_and_matching_var "${0}" "AGENTS_MD_WORKDIR" "^/"

# relative directory of snippets is relative to AGENTS_MD_WORKDIR (the same rule as express/lib/snippetsDir.ts)
if [[ "${AGENTS_MD_SNIPPETS_DIR}" != /* ]]; then
  AGENTS_MD_SNIPPETS_DIR="${AGENTS_MD_WORKDIR}/${AGENTS_MD_SNIPPETS_DIR}"
fi

if [[ ! -d "${AGENTS_MD_SNIPPETS_DIR}" ]]; then
  echo "${0} error: AGENTS_MD_SNIPPETS_DIR=>${AGENTS_MD_SNIPPETS_DIR}< is not a directory (AGENTS_MD_WORKDIR=>${AGENTS_MD_WORKDIR}<)" >&2
  exit 1
fi

export AGENTS_MD_SNIPPETS_DIR

# relative paths of the env vars (socket, config ...) are relative to the root of the repository
cd "${_ROOT}" || {
  echo "${0} error: can't cd to the root of the repository _ROOT=>${_ROOT}<" >&2
  exit 1
}

# "status" / "kill" are not requests (MATCHER.md "Protocol"): straight to the socket, so the process is never
# started only to answer them
if [[ "${#}" == "1" && ( "${1}" == "status" || "${1}" == "kill" ) ]]; then

  RESPONSE="$(printf '{"type":"%s"}\n' "${1}" | nc -U "${AGENTS_MD_MATCHER_SOCKET}" 2>/dev/null)"

  if [[ -z "${RESPONSE}" ]]; then
    echo "${0} error: matcher is not running, nobody answers on AGENTS_MD_MATCHER_SOCKET=>${AGENTS_MD_MATCHER_SOCKET}< (relative to _ROOT=>${_ROOT}<)" >&2
    exit 1
  fi

  echo "${RESPONSE}"

  exit 0
fi

if [[ "${#}" == "0" ]]; then

  if [[ -t 0 ]]; then
    echo "${0} error: no request: give 'cmd key=value ...', json as an argument or json on stdin - see examples at the top of ${_DIR}/matcher.sh" >&2
    exit 1
  fi

  # json of the request comes on stdin
  JSON="$(cat)"

elif [[ "${1}" == "{"* ]]; then

  if [[ "${#}" != "1" ]]; then
    echo "${0} error: json of the request has to be the only argument, number of arguments=>${#}<" >&2
    exit 1
  fi

  JSON="${1}"

else

  # cmd + key=value pairs -> {"cmd":"...","key":value,...}
  JSON="$(jq -cn --arg cmd "${1}" '{cmd: $cmd}')"

  shift

  for PAIR in "${@}"; do

    if [[ "${PAIR}" != *"="* ]]; then
      echo "${0} error: argument PAIR=>${PAIR}< is not in the form key=value" >&2
      exit 1
    fi

    # value which is valid json goes as json, anything else as a string
    JSON="$(jq -c --arg k "${PAIR%%=*}" --arg v "${PAIR#*=}" '. + {($k): ($v | try fromjson catch $v)}' <<< "${JSON}")"

    if [[ "${?}" != "0" ]]; then
      echo "${0} error: can't add argument PAIR=>${PAIR}< to the request (jq failed)" >&2
      exit 1
    fi
  done
fi

# request.sh validates the rest, starts the process when nobody listens on the socket and prints the response
printf '%s\n' "${JSON}" | /bin/bash "${_ROOT}/pages/ai/xx/agents_md/matcher/request.sh"
