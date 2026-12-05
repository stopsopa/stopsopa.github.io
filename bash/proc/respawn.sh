#!/usr/bin/env bash
#
# Runs any command and starts it again whenever it exits on its own (crash or not),
# with exponential backoff between the attempts, until Ctrl+C (SIGINT) or SIGTERM.
#
#   /bin/bash bash/proc/respawn.sh <command> [arguments...]
#   /bin/bash bash/proc/respawn.sh ./node_modules/.bin/vite --port 5183
#   /bin/bash bash/proc/respawn.sh node scripts/transpile.ts --watch
#
# Backoff: 1s, 2s, 4s ... up to RESPAWN_DELAY_MAX. When the command was running at least
# RESPAWN_HEALTHY seconds before it exited, it counts as healthy and the delay goes back to the minimum.
#
#   RESPAWN_DELAY_MIN=1  RESPAWN_DELAY_MAX=60  RESPAWN_HEALTHY=30   (seconds, env vars)
#
# Every start and exit is printed with its time (YYYY-MM-DD_HH:MM:SS). The "start" line goes to stdout,
# in a terminal the command in it is cyan (piped or in a log: no colors). The other lines go to stderr.
#
# DEMO - the whole cycle: a server which crashes fast a few times (the delay grows), then comes up and
# stays up long enough to count as healthy (RESPAWN_HEALTHY=3), crashes, and the delay starts from the
# minimum again. Every 4th run stays up 5s, the others crash at once (the number of the run is kept in a file).
# Paste into a terminal (from the root of the repository), Ctrl+C to stop:
#
#   rm -f /tmp/respawn-demo; RESPAWN_HEALTHY=3 /bin/bash bash/proc/respawn.sh /bin/bash -c 'N=$(($(cat /tmp/respawn-demo 2>/dev/null || echo 0) + 1)); echo $N > /tmp/respawn-demo; if ((N % 4)); then echo "run $N: crashes at once"; exit 1; fi; echo "run $N: up for 5s"; sleep 5; exit 1'
#
# output (the command shortened to '...' here). The exit of the healthy run is the first one of a new series:
# 1s after it, then 2s, 4s, 8s for the fast crashes which follow:
#
#   respawn.sh: 2026-12-05_01:51:34 start #1: /bin/bash -c '...'
#   run 1: crashes at once
#   respawn.sh: 2026-12-05_01:51:34 exited with code 1 after 0s, starting again in 1s (Ctrl+C to stop)
#   respawn.sh: 2026-12-05_01:51:35 start #2: /bin/bash -c '...'
#   run 2: crashes at once
#   respawn.sh: 2026-12-05_01:51:35 exited with code 1 after 0s, starting again in 2s (Ctrl+C to stop)
#   respawn.sh: 2026-12-05_01:51:37 start #3: /bin/bash -c '...'
#   run 3: crashes at once
#   respawn.sh: 2026-12-05_01:51:37 exited with code 1 after 0s, starting again in 4s (Ctrl+C to stop)
#   respawn.sh: 2026-12-05_01:51:41 start #4: /bin/bash -c '...'
#   run 4: up for 5s
#   respawn.sh: 2026-12-05_01:51:47 exited with code 1 after 6s, starting again in 1s (Ctrl+C to stop)    <- healthy: reset
#   respawn.sh: 2026-12-05_01:51:48 start #5: /bin/bash -c '...'
#   run 5: crashes at once
#   respawn.sh: 2026-12-05_01:51:48 exited with code 1 after 0s, starting again in 2s (Ctrl+C to stop)
#   respawn.sh: 2026-12-05_01:51:50 start #6: /bin/bash -c '...'
#   run 6: crashes at once
#   respawn.sh: 2026-12-05_01:51:50 exited with code 1 after 0s, starting again in 4s (Ctrl+C to stop)
#   respawn.sh: 2026-12-05_01:51:54 start #7: /bin/bash -c '...'
#   run 7: crashes at once
#   respawn.sh: 2026-12-05_01:51:54 exited with code 1 after 0s, starting again in 8s (Ctrl+C to stop)
#   respawn.sh: 2026-12-05_01:52:02 start #8: /bin/bash -c '...'
#   run 8: up for 5s
#   respawn.sh: 2026-12-05_01:52:07 exited with code 1 after 5s, starting again in 1s (Ctrl+C to stop)    <- healthy: reset
#   ^C
#   respawn.sh: 2026-12-05_01:52:07 stopping
#
# Children of the command are never left behind:
#   - stopping (Ctrl+C, SIGTERM): the whole process tree of the command is terminated (children of
#     children too, e.g. vite -> esbuild), SIGKILL for whatever is still alive after
#     RESPAWN_KILL_TIMEOUT seconds (default 5)
#   - the command exits on its own (crash): its children which outlived it were adopted by the system
#     (parent pid 1), they are found by the process group they still share with this script and terminated
#     before the next start
# Exit code: 130 after Ctrl+C, 143 after SIGTERM.

set -u

if [ "${#}" -eq 0 ]; then
  echo "usage: /bin/bash ${0} <command> [arguments...]" >&2
  exit 1
fi

DELAY_MIN="${RESPAWN_DELAY_MIN:-1}"
DELAY_MAX="${RESPAWN_DELAY_MAX:-60}"
HEALTHY="${RESPAWN_HEALTHY:-30}"
KILL_TIMEOUT="${RESPAWN_KILL_TIMEOUT:-5}"

NAME="respawn.sh"

# the command as one would type it: an argument with spaces or special characters in single quotes
function quote {
  local ARG
  local OUT=""
  local Q="'"
  for ARG in "${@}"; do
    if [[ "${ARG}" =~ ^[A-Za-z0-9_./=:,+@%-]+$ ]]; then
      OUT="${OUT} ${ARG}"
    else
      OUT="${OUT} ${Q}${ARG//${Q}/${Q}\\${Q}${Q}}${Q}"
    fi
  done
  echo "${OUT# }"
}
COMMAND="$(quote "${@}")"

# the command in color only when a human watches (stdin and stdout are a terminal), not in logs or pipes
if [ -t 0 ] && [ -t 1 ]; then
  CYAN=$'\033[36m'
  RESET=$'\033[0m'
else
  CYAN=""
  RESET=""
fi
ATTEMPT=0

# time of start / exit in the messages: 2026-12-06_01:50:16
function now {
  date +%Y-%m-%d_%H:%M:%S
}

# stderr of this script, also when the stderr of a function is silenced (see on_signal)
exec 3>&2
CHILD=""

# pids of the whole tree under the given pid (children first, then their children...)
function tree {
  local PID
  for PID in $(pgrep -P "${1}" 2> /dev/null); do
    echo "${PID}"
    tree "${PID}"
  done
}

function stop_tree {
  local ROOT="${1}"
  local PIDS
  PIDS="${ROOT} $(tree "${ROOT}")"
  # shellcheck disable=SC2086
  kill -TERM ${PIDS} 2> /dev/null
  local I=0
  while [ "${I}" -lt "$((KILL_TIMEOUT * 10))" ]; do
    # shellcheck disable=SC2086
    kill -0 ${PIDS} 2> /dev/null || return 0 # none of them is alive
    sleep 0.1
    I=$((I + 1))
  done
  echo "${NAME}: still running after ${KILL_TIMEOUT}s, SIGKILL" >&3
  # shellcheck disable=SC2086
  kill -KILL ${PIDS} 2> /dev/null
  return 0
}

# process group of this script: the command and all its descendants share it (they don't call setsid)
PGID="$(ps -o pgid= -p "${$}" | tr -d ' ')"

# processes of this process group adopted by the system (parent pid 1): left behind by a command which died
function orphans {
  ps -A -o pid= -o ppid= -o pgid= | awk -v group="${PGID}" -v self="${$}" '$2 == 1 && $3 == group && $1 != self { print $1 }'
}

function stop_orphans {
  local PID
  local FOUND=0
  for PID in $(orphans); do
    FOUND=1
    stop_tree "${PID}"
  done
  if [ "${FOUND}" = "1" ]; then
    echo "${NAME}: terminated processes left behind by the command" >&3
  fi
}

function on_signal {
  local CODE="${1}"
  trap - INT TERM
  if [ -n "${CHILD}" ]; then
    echo -e "\n${NAME}: $(now) stopping" >&2
    # 2> /dev/null: bash reports "Terminated: 15 ..." for every job killed by a signal
    stop_tree "${CHILD}" 2> /dev/null
    wait "${CHILD}" 2> /dev/null
  fi
  stop_orphans 2> /dev/null
  exit "${CODE}"
}

trap 'on_signal 130' INT
trap 'on_signal 143' TERM

DELAY="${DELAY_MIN}"

while true; do
  START="$(date +%s)"
  ATTEMPT="$((ATTEMPT + 1))"

  # stdout: what is started, every time
  echo "${NAME}: $(now) start #${ATTEMPT}: ${CYAN}${COMMAND}${RESET}"

  # In the background, so this script stays in control of the signals and can clean up the tree.
  # "<&0": a background command would get /dev/null as stdin - keep the terminal (vite shortcuts: h, r, q...)
  "${@}" <&0 &
  CHILD="${!}"

  # "wait" returns early when a trapped signal arrives - the trap handles it and exits
  wait "${CHILD}"
  CODE="${?}"
  CHILD=""

  # Ctrl+C reaches the command too (same terminal). A command which handles SIGINT itself
  # (node/vite do) exits with 130 "normally", and then bash does not run the INT trap of this script:
  # 130 means the user pressed Ctrl+C, stop instead of starting it again
  if [ "${CODE}" = "130" ]; then
    on_signal 130
  fi

  stop_orphans

  RAN="$(($(date +%s) - START))"
  if [ "${RAN}" -ge "${HEALTHY}" ]; then
    DELAY="${DELAY_MIN}"
  fi

  echo "${NAME}: $(now) exited with code ${CODE} after ${RAN}s, starting again in ${DELAY}s (Ctrl+C to stop)" >&2

  # in the background too, so Ctrl+C interrupts the pause immediately
  sleep "${DELAY}" &
  CHILD="${!}"
  wait "${CHILD}"
  CHILD=""

  DELAY="$((DELAY * 2))"
  if [ "${DELAY}" -gt "${DELAY_MAX}" ]; then
    DELAY="${DELAY_MAX}"
  fi
done
