#
# Sends one request to the matcher process and prints its response (one line of json). See MATCHER.md "Requests".
# The process is started when it is not running - done by the generic bridge
# bash/socket/socket_on_demand/onDemandSocket.sh (shell equivalent of onDemandSocket.ts), this script only
# knows where the matcher binary is.
#
# usage (pwd doesn't matter, relative paths in env vars are relative to pwd):
#
#   # the same env vars express reads (.env of the project), so this script talks to the same process
#   export AGENTS_MD_SNIPPETS_DIR=pages/ai/xx/agents_md/snippets
#   export AGENTS_MD_MATCHER_SOCKET=var/matcher/matcher.sock
#   export AGENTS_MD_MATCHER_LOCK=var/matcher/matcher.lock
#   export AGENTS_MD_MATCHER_LOG=var/matcher/matcher.log
#
#   echo '{"cmd":"tags"}' | /bin/bash pages/ai/xx/agents_md/matcher/request.sh
#     # {"ok":true,"data":{"tags":["css","node"],"errors":[]}}
#
#   echo '{"cmd":"match","file":"/abs/path/AGENTS.md"}' | /bin/bash pages/ai/xx/agents_md/matcher/request.sh | jq
#
#   echo '{"cmd":"search","query":{"tags":["css"]}}' | xx --config pages/ai/xx/agents_md/matcher request
#
#   # is every md file of every project in sync with its "snippets" list
#   echo '{"cmd":"projects"}' | /bin/bash pages/ai/xx/agents_md/matcher/request.sh | jq
#
#   # stop the process now (e.g. after "xx compile", to not wait for AGENTS_MD_MATCHER_KEEP_ALIVE_SEC with the old binary)
#   echo '{"cmd":"stop"}' | /bin/bash pages/ai/xx/agents_md/matcher/request.sh
#
# Env vars:
#   AGENTS_MD_MATCHER_SOCKET         - (required) unix socket of the process
#   AGENTS_MD_SNIPPETS_DIR           - (required) directory with snippets, used only when the process has to be started
#   AGENTS_MD_MATCHER_CONFIG         - (required) config.json of agents_md (e.g. pages/ai/xx/agents_md/config.json), read by the process.
#                                      Relative paths of all these env vars are relative to the root of the project:
#                                      this script does cd there before the process is started
#   AGENTS_MD_MATCHER_LOCK           - (default ${AGENTS_MD_MATCHER_SOCKET}.lock) lock file of the process, read by the process
#   AGENTS_MD_MATCHER_LOG            - (optional) log file of the process, read by the process.
#                                      Not set: the log lands in ${AGENTS_MD_MATCHER_SOCKET}.log
#   AGENTS_MD_MATCHER_KEEP_ALIVE_SEC - (default 60) how many seconds the process lives after the last request,
#                                      read by the process, so used only when the process has to be started
#   AGENTS_MD_PROJECTS_DIR           - (optional) directory with json files of projects, kept in memory for
#                                      {"cmd":"projects"} (relative to AGENTS_MD_WORKDIR), read by the process
#   AGENTS_MD_WORKDIR                - (optional, absolute) base of relative AGENTS_MD_PROJECTS_DIR and project_dir
#   TIMEOUT_SEC                      - (default 10) total time for the request
#   MATCHER                          - (optional) path to the binary. Not defined -> taken from path.sh
#                                      (compiles when the binary is missing)
#
# WARNING: one socket = one process = one AGENTS_MD_SNIPPETS_DIR. When a process already listens on the socket
#          it answers, no matter what AGENTS_MD_SNIPPETS_DIR is here. Different directory -> different socket.
#
# exit code: 0 - response with "ok":true (also when "data" has "error" - that is a valid answer of matcher),
#            1 - anything else
# ${AGENTS_MD_MATCHER_SOCKET}.log: whatever the process prints outside of its log (problems on start, panics)
#

_SHELL="$(ps -p $$ -o comm=)"; # bash || sh || zsh
_SHELL="$(basename ${_SHELL//-/})"
case ${_SHELL} in
  zsh)
    _DIR="$( cd "$( dirname "${(%):-%x}" )" && pwd -P )"
    ;;
  sh)
    _DIR="$( cd "$( dirname "${0}" )" && pwd -P )"
    ;;
  *)
    _DIR="$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd -P )"
    ;;
esac

# root of the project
_ROOT="$(cd "${_DIR}/../../../../.." && pwd)"

if [[ -z "${AGENTS_MD_MATCHER_SOCKET}" ]]; then

  echo "${0} error: env var AGENTS_MD_MATCHER_SOCKET is not defined (path to the unix socket of matcher)" >&2

  exit 1
fi

if [[ -z "${AGENTS_MD_SNIPPETS_DIR}" ]]; then

  echo "${0} error: env var AGENTS_MD_SNIPPETS_DIR is not defined (directory with snippets), AGENTS_MD_MATCHER_SOCKET=>${AGENTS_MD_MATCHER_SOCKET}<" >&2

  exit 1
fi

if [[ -z "${AGENTS_MD_MATCHER_CONFIG}" ]]; then

  echo "${0} error: env var AGENTS_MD_MATCHER_CONFIG is not defined (config.json of agents_md, relative to the root of the project=>${_ROOT}<), AGENTS_MD_MATCHER_SOCKET=>${AGENTS_MD_MATCHER_SOCKET}<" >&2

  exit 1
fi

if [[ -z "${MATCHER}" ]]; then

  # path.sh prints path relative to pwd, absolute one is needed
  MATCHER="${_DIR}/$(cd "${_DIR}" && /bin/bash path.sh)"

  CODE="${?}"

  if [[ "${CODE}" != "0" ]]; then

    echo "${0} error: can't get path to the matcher binary, output of path.sh: >${MATCHER}<" >&2

    exit "${CODE}"
  fi
fi

# read by the process when the bridge has to start it
export AGENTS_MD_MATCHER_SOCKET
export AGENTS_MD_SNIPPETS_DIR
export AGENTS_MD_MATCHER_CONFIG

if [[ -n "${AGENTS_MD_MATCHER_LOCK}" ]]; then
  export AGENTS_MD_MATCHER_LOCK
fi

if [[ -n "${AGENTS_MD_MATCHER_LOG}" ]]; then
  export AGENTS_MD_MATCHER_LOG
fi

if [[ -n "${AGENTS_MD_MATCHER_KEEP_ALIVE_SEC}" ]]; then
  export AGENTS_MD_MATCHER_KEEP_ALIVE_SEC
fi

# projects (cmd "projects"), optional: without them the process doesn't track projects
if [[ -n "${AGENTS_MD_PROJECTS_DIR}" ]]; then
  export AGENTS_MD_PROJECTS_DIR
fi

if [[ -n "${AGENTS_MD_WORKDIR}" ]]; then
  export AGENTS_MD_WORKDIR
fi

# the generic bridge knows the socket under this name
export SOCKET="${AGENTS_MD_MATCHER_SOCKET}"

# the process (when it has to be started) gets pwd = root of the project: relative paths of env vars above
# (AGENTS_MD_MATCHER_CONFIG especially) are relative to it, no matter where this script was called from
cd "${_ROOT}" || {

  echo "${0} error: can't cd to the root of the project _ROOT=>${_ROOT}<" >&2

  exit 1
}

# stdin (json of the request) goes straight to the bridge.
# "--flag matcher85884": ignored by matcher, only a label to find the process with ps (the same one express uses,
# see MATCHER_FLAG of ../express/lib/matcherClient.ts):  ps -axo pid,command | grep '[m]atcher85884'
/bin/bash "${_ROOT}/bash/socket/socket_on_demand/onDemandSocket.sh" "${MATCHER}" --flag matcher85884
