#
# Socket on demand - client side.
# Technique 2 ("client spawns the server lazily") from bash/socket/WORKING_WITH_SOCKETS.md
#
# Pipes stdin (line = message) to the unix socket. When nobody listens on the socket it first starts
# server.ts (detached, survives this script) and waits until it accepts connections.
# Server stops itself KEEP_ALIVE_SEC after the last message, next call of this script starts it again.
#
# Run from the root of the project:
#
#   echo "hello" | SOCKET=var/socket_on_demand.sock KEEP_ALIVE_SEC=10 /bin/bash bash/socket/socket_on_demand/send.sh
#
#   printf "first line\nsecond line\n" | SOCKET=var/socket_on_demand.sock KEEP_ALIVE_SEC=10 /bin/bash bash/socket/socket_on_demand/send.sh
#
# Env vars:
#   SOCKET          - (required) path to unix socket
#   KEEP_ALIVE_SEC  - (default 60) passed to the server, used only when this call starts the server
#   LOG             - (default ${SOCKET}.log) stdout (messages) + stderr of the server are appended here
#
# Why no message is dropped:
#   - nc reads stdin only after successful connect. Failed connect = stdin untouched = we can retry
#   - no separate "is alive" probe, the real connection is the probe - nothing can change in between
#   - server reads all accepted connections to the end before it exits (see server.ts)
#
# NOTICE: relies on nc closing the connection on end of stdin (macOS does). On Linux use 'nc -N -U'.
# NOTICE: server crash in the middle of sending is not covered - that needs ack in the protocol.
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

if [[ -z "${SOCKET}" ]]; then
  echo "${0} error: SOCKET env var is not defined SOCKET=>${SOCKET}<"
  exit 1
fi

export KEEP_ALIVE_SEC="${KEEP_ALIVE_SEC:-60}"
LOG="${LOG:-${SOCKET}.log}"

# 50 * 0.1 sec = 5 sec for the server to show up
MAX_TRIES=50
TRY=0

while true; do
  # success of nc = connected and whole stdin delivered
  if [[ -S "${SOCKET}" ]] && nc -U "${SOCKET}" 2>/dev/null; then
    exit 0
  fi

  if (( TRY >= MAX_TRIES )); then
    echo "${0} error: can't connect to the server SOCKET=>${SOCKET}< LOG=>${LOG}<"
    exit 1
  fi

  # (re)spawn once per second. No lock needed - redundant servers exit themselves.
  # </dev/null is important: server can't inherit our stdin, it belongs to nc
  if (( TRY % 10 == 0 )); then
    mkdir -p "$(dirname "${LOG}")"
    NODE_OPTIONS= SOCKET="${SOCKET}" nohup node "${_DIR}/server.ts" >>"${LOG}" 2>&1 </dev/null &
  fi

  TRY=$((TRY + 1))
  sleep 0.1
done
