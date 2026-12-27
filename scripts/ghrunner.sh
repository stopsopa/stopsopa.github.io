#
# The self-hosted GitHub Actions runner of this mac: start, stop, status.
#
# source of this file: https://stopsopa.github.io/scripts/ghrunner.sh
# (skill "github-actions-self-hosted-runner")
#
# Why: GitHub's own macos runners are often not available, so the jobs of a repository which
# need macOS run on the mac of the maintainer (in the workflow: runs-on: [self-hosted, macOS,
# ARM64]). The runner lives in the home of a separate macOS user (ghrunner), so a job can't
# reach the files and the ssh-agent of the user who works here.
# This script is run by that working user: sudo starts and stops the runner as ghrunner
# (sudo asks for YOUR password, not for the one of ghrunner).
#
# A job waits in the queue of GitHub until the runner is started (GitHub cancels it after 24 h).
#
# The runner stops itself when it had no job for GHRUNNER_IDLE_MINUTES (default 30): a runner
# which is forgotten and listens for days is the thing to avoid on a machine of your own,
# most of all for a public repository. "start" starts a small watchdog next to the runner (as
# the same user, so it needs no password to stop it): once a minute it looks whether a job is
# running, and after that many minutes without one it stops the runner and itself.
#
# How to create that user and to set up the runner (once for a repository):
# https://github.com/stopsopa/gitz/blob/main/runner.md
#
# usage (pwd: inside of the repository, "status" asks gh about it), also as: xx ghrunner [action]
#
#   /bin/bash scripts/ghrunner.sh
#       no argument: a menu (bash/prompt/radio.sh, has to be in the project) with status, start
#       and stop, status selected. After the chosen one is done (start and stop are followed by
#       status) the menu is shown again, in a loop, until esc: then exit code 0.
#       Nobody to ask (stdin is not a terminal): status once, no menu
#
#   /bin/bash scripts/ghrunner.sh start
#       run.sh of the runner in the background, its output goes to <runner directory>/runner.log,
#       and the watchdog which stops it after GHRUNNER_IDLE_MINUTES without a job.
#       Prints the end of that log and "runner started". Already running: says so, exit code 0
#
#   GHRUNNER_IDLE_MINUTES=120 /bin/bash scripts/ghrunner.sh start
#       the same, stops itself after 2 hours without a job
#
#   GHRUNNER_IDLE_MINUTES=0 /bin/bash scripts/ghrunner.sh start
#       no watchdog: it runs until "stop" or a restart of the mac
#
#   /bin/bash scripts/ghrunner.sh stop
#       stops it (a job which is running on it right now is lost). Not running: says so, exit code 0
#
#   /bin/bash scripts/ghrunner.sh status
#       is it running on this mac (and after how many idle minutes it stops itself), what
#       GitHub says about the runners of this repository, and
#       the link to the page of GitHub which lists them (.../settings/actions/runners)
#       (needs gh, logged in)
#
# Env vars (all optional):
#   GHRUNNER_USER     the macOS user the runner belongs to. Default: ghrunner
#   GHRUNNER_DIR      the directory of the runner (where config.sh and run.sh are).
#                     Default: /Users/<GHRUNNER_USER>/actions-runner
#   GHRUNNER_IDLE_MINUTES   "start": the runner stops itself after that many minutes without
#                     a job. Default: 30. 0: never. Minutes with a job running don't count,
#                     and a job is never interrupted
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

_ROOT="$(cd "${_DIR}/.." && pwd)"

RED=$'\033[31m'
GREEN=$'\033[32m'
BOLD=$'\033[1m'
YELLOW=$'\033[33m'
RESET=$'\033[0m'

GHRUNNER_USER="${GHRUNNER_USER:-ghrunner}"
GHRUNNER_DIR="${GHRUNNER_DIR:-/Users/${GHRUNNER_USER}/actions-runner}"
GHRUNNER_IDLE_MINUTES="${GHRUNNER_IDLE_MINUTES:-30}"
ACTION="${1}"

if ! [[ "${GHRUNNER_IDLE_MINUTES}" =~ ^[0-9]+$ ]]; then
  echo "${0} error: GHRUNNER_IDLE_MINUTES=>${GHRUNNER_IDLE_MINUTES}< is not a number of minutes (0: never stop)"
  exit 1
fi

# the name of the file of the watchdog in the directory of the runner, also how its process is found
WATCHDOG_NAME="ghrunner-idle-watchdog.sh"

# The watchdog: written to the directory of the runner and run there as the user of the runner
# by "start". ${1}: minutes without a job after which the runner is stopped.
# It is a file and not a "bash -c <text>": the names of the processes it looks for would be in
# its own command line, and it would find itself.
# (read -d "" and not WATCHDOG="$(cat <<EEE ...)": /bin/bash 3.2 of macOS can't parse quotes and
# parentheses of a heredoc inside of $(...). read ends with exit code 1 at the end of the text)
IFS= read -r -d '' WATCHDOG <<'EEE'
#
# Written and started by scripts/ghrunner.sh (start), not to be edited: it is overwritten on every start.
# Stops the GitHub Actions runner of this directory after ${1} minutes without a job, then ends.
# Also ends when the runner is gone (scripts/ghrunner.sh stop).
#
MINUTES="${1}"
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
ME="$(id -u)"
IDLE="0"

while true; do
  sleep 60

  if pgrep -u "${ME}" -f "Runner.Listener" > /dev/null 2>&1; then
    # Runner.Worker exists only while a job is running
    if pgrep -u "${ME}" -f "Runner.Worker" > /dev/null 2>&1; then
      IDLE="0"
    else
      IDLE="$((IDLE + 1))"
    fi
  else
    exit 0
  fi

  if [[ "${IDLE}" -ge "${MINUTES}" ]]; then
    echo "$(date -u '+%Y-%m-%d %H:%M:%SZ'): no job for ${MINUTES} minutes: stopped by the watchdog of scripts/ghrunner.sh" >> "${DIR}/runner.log"
    # run.sh and run-helper.sh first: they would start the runner program again
    pkill -u "${ME}" -f "run.sh"
    pkill -u "${ME}" -f "run-helper.sh"
    # TERM, not INT: started in the background the runner ignores the interrupt signal
    pkill -TERM -u "${ME}" -f "Runner.Listener"
    sleep 10
    pkill -KILL -u "${ME}" -f "Runner.Listener"
    exit 0
  fi
done
EEE

# What "start" runs as the user of the runner, in one sudo (one password question).
# ${1}: directory of the runner, ${2}: idle minutes, ${3}: name of the watchdog file, ${4}: its content
IFS= read -r -d '' LAUNCH <<'EEE'
cd "${1}" || exit 1
# Not nohup: under sudo -u (another user than the one of the terminal) nohup of macOS fails
# with "can't detach from console: Inappropriate ioctl for device". The same by hand: the
# hangup signal is ignored from here on (it stays ignored in everything started below, and it
# is set before anything is started: sudo may hang up its children the moment this script ends)
# and no terminal on stdin / stdout / stderr, so closing the terminal doesn't end the runner
trap '' HUP
# a new log for every start: what is read after a failed start is about this start
echo "$(date -u '+%Y-%m-%d %H:%M:%SZ'): started by scripts/ghrunner.sh" > runner.log || exit 1
./run.sh >> runner.log 2>&1 < /dev/null &
if [[ "${2}" != "0" ]]; then
  printf '%s' "${4}" > "${3}" || exit 1
  /bin/bash "${3}" "${2}" > /dev/null 2>&1 < /dev/null &
fi
# both are really running before sudo gets its command back
sleep 1
EEE

RADIO="${_ROOT}/bash/prompt/radio.sh"

# exit code 0: the runner program of that user is running
function running {
  pgrep -u "${GHRUNNER_USER}" -f "Runner.Listener" > /dev/null 2>&1
}

# minutes after which the running watchdog stops an idle runner, nothing when there is no watchdog
function watchdog_minutes {
  # only the watchdog itself: "<pid> /bin/bash ghrunner-idle-watchdog.sh <minutes>"
  pgrep -u "${GHRUNNER_USER}" -lf "${WATCHDOG_NAME}" 2> /dev/null | grep -E "${WATCHDOG_NAME} [0-9]+\$" | head -n 1 | awk '{print $NF}'
}

# the home of the other user can't be read by this one: through sudo
function log_tail {
  sudo -u "${GHRUNNER_USER}" tail -n 5 "${GHRUNNER_DIR}/runner.log" 2> /dev/null
}

# When "start" could not do it: the same by hand, ready to copy
function by_hand {
  cat <<EEE
${YELLOW}
The runner could not be started from here. Start it by hand: these three lines in a new tab of
the terminal. The first one asks for the password of user ${GHRUNNER_USER} (not yours):
${RESET}
su - ${GHRUNNER_USER}
cd "${GHRUNNER_DIR}"
./run.sh

${YELLOW}It is running when it prints "Listening for Jobs". Leave that tab open: ctrl+c in it (or closing
it) stops the runner. Started this way it does NOT stop itself when idle.${RESET}
EEE
}

function runner_start {
  local STATUS
  local I

  if running; then
    echo "runner of user >${GHRUNNER_USER}< is already running"
    return 0
  fi

  sudo -u "${GHRUNNER_USER}" -H /bin/bash -c "${LAUNCH}" ghrunner-launch "${GHRUNNER_DIR}" "${GHRUNNER_IDLE_MINUTES}" "${WATCHDOG_NAME}" "${WATCHDOG}"
  STATUS="${?}"

  if [[ "${STATUS}" != "0" ]]; then
    echo "${0} error: can't start run.sh as user GHRUNNER_USER=>${GHRUNNER_USER}< in GHRUNNER_DIR=>${GHRUNNER_DIR}<, exit code >${STATUS}<"
    by_hand
    return 1
  fi

  # it needs a few seconds to connect
  for I in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15; do
    if log_tail | grep -q "Listening for Jobs"; then
      break
    fi
    sleep 1
  done

  log_tail

  if running; then
    echo "${GREEN}runner started${RESET} (log: ${GHRUNNER_DIR}/runner.log)"
    if [[ "${GHRUNNER_IDLE_MINUTES}" == "0" ]]; then
      echo "${YELLOW}it will not stop itself${RESET} (GHRUNNER_IDLE_MINUTES=0): stop it when you don't need it"
    else
      echo "it stops itself after ${GHRUNNER_IDLE_MINUTES} minutes without a job"
    fi
  else
    echo "${0} error: the runner is not running after the start, see the lines of >${GHRUNNER_DIR}/runner.log< above"
    by_hand
    return 1
  fi
}

function runner_stop {
  local I

  if running; then
    # the watchdog, then run.sh and run-helper.sh: they would start the runner program again
    sudo -u "${GHRUNNER_USER}" pkill -u "${GHRUNNER_USER}" -f "${WATCHDOG_NAME}"
    sudo -u "${GHRUNNER_USER}" pkill -u "${GHRUNNER_USER}" -f "run.sh"
    sudo -u "${GHRUNNER_USER}" pkill -u "${GHRUNNER_USER}" -f "run-helper.sh"
    # TERM, not INT: a program started in the background by a script (how "start" does it)
    # ignores the interrupt signal, the runner never saw it and kept running
    sudo -u "${GHRUNNER_USER}" pkill -TERM -u "${GHRUNNER_USER}" -f "Runner.Listener"

    for I in 1 2 3 4 5 6 7 8 9 10; do
      if running; then
        sleep 1
      else
        break
      fi
    done

    # it didn't end by itself: no more asking
    if running; then
      sudo -u "${GHRUNNER_USER}" pkill -KILL -u "${GHRUNNER_USER}" -f "Runner.Listener"
      sleep 1
    fi

    if running; then
      echo "${0} error: the runner of user GHRUNNER_USER=>${GHRUNNER_USER}< is still running, also after the kill signal"
      return 1
    fi

    echo "${YELLOW}runner stopped${RESET}"
  else
    echo "runner of user >${GHRUNNER_USER}< is not running"
  fi
}

function runner_status {
  local MINUTES

  # the answer everybody looks for: on its own, an empty line above and under, a tab, green or red
  if running; then
    cat <<EEE

	${BOLD}${GREEN}RUNNING${RESET}${GREEN} on this mac as user >${GHRUNNER_USER}<${RESET}

EEE
    MINUTES="$(watchdog_minutes)"
    if [[ -n "${MINUTES}" ]]; then
      echo "  stops itself after ${MINUTES} minutes without a job"
    else
      echo "  ${YELLOW}will not stop itself${RESET} (started without the watchdog): stop it when you don't need it"
    fi
  else
    cat <<EEE

	${BOLD}${RED}NOT RUNNING${RESET}${RED} on this mac${RESET}

EEE
    echo "  start it: /bin/bash scripts/ghrunner.sh start"
  fi

  echo "GitHub says:"
  gh api "repos/{owner}/{repo}/actions/runners" --jq '.runners[] | "  \(.name)  status=\(.status)  busy=\(.busy)"'

  # the page of GitHub with the runners of this repository
  echo "  $(gh api "repos/{owner}/{repo}" --jq '.html_url')/settings/actions/runners"

  # how the user of the runner and the runner itself were set up
  echo "setup guide:"
  echo "  https://github.com/stopsopa/gitz/blob/main/runner.md"
  echo "skill (for AI agents, prepares a repository for this runner):"
  echo "  github-actions-self-hosted-runner"
}

# one action by its name, exit code of that action
function act {
  case "${1}" in
    start)
      runner_start
      ;;
    stop)
      runner_stop
      ;;
    status)
      runner_status
      ;;
    *)
      echo "${0} error: unknown action >${1}<, use: start | stop | status"
      return 1
      ;;
  esac
}

# an action given as argument: only that one
if [[ -n "${ACTION}" ]]; then
  act "${ACTION}"
  exit "${?}"
fi

# no argument and nobody to ask: the harmless one, once (the menu would return its default forever)
if [[ ! -t 0 ]]; then
  runner_status
  exit "${?}"
fi

if [[ ! -f "${RADIO}" ]]; then
  echo "${0} error: the menu needs file >${RADIO}<, bring it: curl -fsSL --create-dirs -o bash/prompt/radio.sh https://stopsopa.github.io/bash/prompt/radio.sh"
  exit 1
fi

# no argument: the menu in a loop, until esc. status is the first one and the one selected
while true; do
  # esc: radio.sh prints its own "cancelled with esc" to stderr, here it is just the way out
  ACTION="$(/bin/bash "${RADIO}" --list <(cat <<EEE
status: is the runner running on this mac, and what GitHub says
start: start it in the background, it stops itself after ${GHRUNNER_IDLE_MINUTES} idle minutes (sudo asks for your password)
stop: stop it, a job which is running on it right now is lost (sudo asks for your password)
EEE
) --preselected <(echo "status") 2> /dev/null)"
  STATUS="${?}"

  if [[ "${STATUS}" != "0" ]]; then
    exit 0
  fi

  act "${ACTION}"

  # after a change: what is true now
  if [[ "${ACTION}" != "status" ]]; then
    runner_status
  fi
done
