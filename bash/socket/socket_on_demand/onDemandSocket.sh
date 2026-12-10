#
# Shell equivalent of the client side of onDemandSocket.ts (createClient().request()) lying next to this script:
# sends ONE json request to a process behind a unix socket and prints its response. When nobody listens on the
# socket the process is started first (in the background, it outlives this script) and the request is sent again
# with exponential backoff. So the caller never cares if the process runs. Reasoning: SERVER_AND_PROCESS.md
#
# The process has to implement lifecycle + protocol of serve() from onDemandSocket.ts
# (demoProcess.ts, or pages/ai/xx/agents_md/matcher in rust). It gets SOCKET and KEEP_ALIVE_SEC through env.
#
# usage (pwd doesn't matter, but relative SOCKET is relative to pwd - also for the started process):
#
#   # stdin: json of the request ("data"), arguments: command which starts the process when it is not running
#   echo '{"msg":"hello"}' | SOCKET=var/server_and_process.sock KEEP_ALIVE_SEC=10 NODE_OPTIONS= \
#     /bin/bash bash/socket/socket_on_demand/onDemandSocket.sh node bash/socket/socket_on_demand/demoProcess.ts
#       # stdout: {"ok":true,"data":{"msg":"hello","addedByProcess":{"pid":1234,"count":1,"uptimeSec":0}}}
#       # exit code 0
#
#   # error returned by the process: its response is printed the same way, exit code 1
#   echo '{"msg":"error"}' | SOCKET=var/server_and_process.sock /bin/bash onDemandSocket.sh node demoProcess.ts
#       # stdout: {"ok":false,"error":"demo error from process 1234"}
#
#   # json can be formatted (many lines) - new lines are removed before sending
#   cat request.json | SOCKET=var/my.sock /bin/bash onDemandSocket.sh /path/to/binary --some-arg
#
# Env vars:
#   SOCKET          - (required) path to the unix socket, exported to the started process
#   KEEP_ALIVE_SEC  - (optional) exported to the started process as it is (process decides about its default)
#   TIMEOUT_SEC     - (default 10) total time for the request, with all retries
#
# Steps:
#   1. read stdin, wrap it: {"type":"request","data":<stdin>}
#   2. send it with "nc -U", complete response ({...} line) -> print it, exit 0 ("ok":true) or 1 (anything else)
#   3. no response (no socket file, stale socket file, process just starting / stopping):
#      start the process (not more often than once per second), wait 25, 50, 100 ... 1000 ms, go to 2
#   4. no response for TIMEOUT_SEC -> error, exit 1
#
# stdout + stderr of the started process are appended to ${SOCKET}.log
#
# WARNING: like in onDemandSocket.ts a request can be delivered more than once (process died after handling it,
#          before responding) - requests should be idempotent.
# NOTICE:  extra instances started at the same moment exit themselves (lock inside of the process).
# NOTICE:  subscribe is not here, by hand: echo '{"type":"subscribe"}' | nc -U "${SOCKET}"
#

if [[ -z "${SOCKET}" ]]; then

  echo "${0} error: env var SOCKET is not defined (path to the unix socket)" >&2

  exit 1
fi

if [[ "${#}" == "0" ]]; then

  echo "${0} error: command which starts the process is required as arguments, SOCKET=>${SOCKET}<" >&2

  exit 1
fi

if ! command -v nc > /dev/null 2>&1; then

  echo "${0} error: nc (netcat) is not installed, it is needed to talk to the unix socket SOCKET=>${SOCKET}<" >&2

  exit 1
fi

if [[ -t 0 ]]; then

  echo "${0} error: stdin is not piped: json of the request is expected on stdin" >&2

  exit 1
fi

TIMEOUT_SEC="${TIMEOUT_SEC:-10}"

if [[ ! "${TIMEOUT_SEC}" =~ ^[0-9]+$ ]]; then

  echo "${0} error: TIMEOUT_SEC=>${TIMEOUT_SEC}< should be an integer >= 0" >&2

  exit 1
fi

JSON="$(cat)"

# protocol is "one line = one message": raw new lines of json are only formatting (inside of strings they are escaped)
JSON="${JSON//$'\n'/}"
JSON="${JSON//$'\r'/}"

if [[ -z "${JSON}" ]]; then
  JSON="null"
fi

MESSAGE="{\"type\":\"request\",\"data\":${JSON}}"

export SOCKET

if [[ -n "${KEEP_ALIVE_SEC}" ]]; then
  export KEEP_ALIVE_SEC
fi

mkdir -p "$(dirname "${SOCKET}")"

DELAY_MS="25"
LAST_SPAWN="-1"

# bash counts seconds from this assignment
SECONDS="0"

while true; do

  # nc exits when the process closes the connection (it does that after the response)
  RESPONSE="$(printf '%s\n' "${MESSAGE}" | nc -U "${SOCKET}" 2> /dev/null)"

  # request is done only when the complete response arrived
  if [[ "${RESPONSE}" == \{*\} ]]; then
    break
  fi

  if [[ "${SECONDS}" -ge "${TIMEOUT_SEC}" ]]; then

    cat <<EEE >&2
${0} error: no response from SOCKET=>${SOCKET}< in TIMEOUT_SEC=>${TIMEOUT_SEC}< sec
command used to start the process: ${*}
its output: ${SOCKET}.log
EEE

    exit 1
  fi

  if [[ "${LAST_SPAWN}" == "-1" || "$((SECONDS - LAST_SPAWN))" -ge "1" ]]; then

    LAST_SPAWN="${SECONDS}"

    # all three streams redirected: the process must not keep stdout / stderr of this script open
    nohup "${@}" >> "${SOCKET}.log" 2>&1 < /dev/null &
  fi

  sleep "$(printf '%d.%03d' "$((DELAY_MS / 1000))" "$((DELAY_MS % 1000))")"

  DELAY_MS="$((DELAY_MS * 2))"

  if [[ "${DELAY_MS}" -gt "1000" ]]; then
    DELAY_MS="1000"
  fi
done

printf '%s\n' "${RESPONSE}"

if [[ "${RESPONSE}" == '{"ok":true'* ]]; then
  exit 0
fi

# no extra message here: the printed response of the process is the message
exit 1
