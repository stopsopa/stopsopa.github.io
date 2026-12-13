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
#   # 1b. the same with flags: "--key value" is "key=value", "--key" alone (nothing or another --key after it)
#   #     is "key=true". Both forms can be mixed
#   /bin/bash pages/ai/xx/agents_md/cli/matcher.sh match --file /abs/path/AGENTS.md --min_similarity 70 | jq
#   /bin/bash pages/ai/xx/agents_md/cli/matcher.sh get --file css/nesting.md
#
#   # 1c. update_from_snippet: one md file of one project gets the new body of a snippet
#   #     (../CHANGE_SNIPPET_CONTENT.md, used by update.sh of a report). Different than every other cmd:
#   #       - relative --old / --new are relative to pwd of the caller (made absolute here)
#   #       - the answer is printed for a human: one coloured line with the result, then the diff
#   #         (--json: raw json of matcher instead, as for every other cmd)
#   #       - exit code: 0 - "replaced" / "already", 1 - "not_found" / "not_in_sync" / "error"
#   #     Safe to call again: the second call answers "already updated" and writes nothing.
#   #       - under "updated" / "already updated": the command which reverts that md file, when the diff of its
#   #         replace is there (diffs/[project]__[md file].diff next to --old, written by the real replace):
#   #           revert:  patch -R '/abs/play-app/AGENTS.md' 'diffs/github.com:stopsopa__play-app.git__AGENTS.md.diff'
#   #         The path of the diff is relative to pwd when --old was given relative (as in update.sh of a report).
#   cd /abs/reports/2026-12-13_10-15-02_css__nesting
#   /bin/bash /abs/pages/ai/xx/agents_md/cli/matcher.sh update_from_snippet \
#     --snippet css/nesting.md --project github.com:stopsopa__play-app.git --md_file AGENTS.md --old old.md --new new.md --dryrun
#       # would be updated (91%, lines 12-18): /abs/play-app/AGENTS.md    + the diff. Nothing is written
#   /bin/bash /abs/pages/ai/xx/agents_md/cli/matcher.sh update_from_snippet \
#     --snippet css/nesting.md --project github.com:stopsopa__play-app.git --md_file AGENTS.md --old old.md --new new.md
#       # updated (91%, lines 12-18): /abs/play-app/AGENTS.md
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
# Env vars - from .env of this repository (a variable already exported in the shell wins).
# Every AGENTS_MD_* one is required (../CHANGE_SNIPPET_CONTENT.md "Env vars"), checked before anything is sent:
#   AGENTS_MD_MATCHER_SOCKET         - unix socket of the process
#   AGENTS_MD_MATCHER_LOCK           - lock file of the process
#   AGENTS_MD_MATCHER_LOG            - log file of the process
#   AGENTS_MD_MATCHER_CONFIG         - config.json of agents_md, relative to the root of the repository
#   AGENTS_MD_MATCHER_KEEP_ALIVE_SEC - (integer) how long the process lives after the last request
#   AGENTS_MD_WORKDIR                - (absolute) base of relative AGENTS_MD_SNIPPETS_DIR / AGENTS_MD_PROJECTS_DIR /
#                                      AGENTS_MD_REPORTS_DIR
#   AGENTS_MD_SNIPPETS_DIR           - directory with snippets, relative one is resolved from
#                                      AGENTS_MD_WORKDIR - the same as express does (express/lib/snippetsDir.ts)
#   AGENTS_MD_PROJECTS_DIR           - directory with json files of projects, passed to the process as it is
#   AGENTS_MD_REPORTS_DIR            - directory of the reports of changed snippets, passed to the process as it is
#   TIMEOUT_SEC                      - (default 10) total time for the request, see ../matcher/request.sh
#
# NOTICE: env vars are read by the process only when it starts. When it already runs (started by express or by
#         an earlier call) it just answers - so a changed AGENTS_MD_MATCHER_KEEP_ALIVE_SEC needs "kill" first.
#
# Steps:
#   1. load .env (bash/exportsource.sh) and validate the env vars above (bash/require_non_empty_var.sh)
#   2. "status" / "kill": send to the socket with nc, print the answer, end
#   3. build json of the request: from arguments (key=value, --key value, --key), or take it from stdin
#   4. pass it to ../matcher/request.sh (starts the process when needed) and exit with its exit code
#      update_from_snippet: the answer is printed for a human and decides about the exit code (1c above)
#
# exit code: 0 - response with "ok":true (also when "data" has "error" - that is a valid answer of matcher),
#            1 - anything else
#            update_from_snippet: 0 - the md file has / would have the new body, 1 - anything else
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
require_non_empty_var "${0}" "AGENTS_MD_MATCHER_LOCK"
require_non_empty_var "${0}" "AGENTS_MD_MATCHER_LOG"
require_non_empty_var "${0}" "AGENTS_MD_MATCHER_CONFIG"
require_non_empty_var "${0}" "AGENTS_MD_SNIPPETS_DIR"
require_non_empty_var "${0}" "AGENTS_MD_PROJECTS_DIR"
require_non_empty_var "${0}" "AGENTS_MD_REPORTS_DIR"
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

# cmd of the request when it is given as the first argument ("" for json as an argument / on stdin)
CMD=""

# --json (only update_from_snippet): print the raw json of matcher instead of the text for a human
RAW="0"

# --old of update_from_snippet as it was given (relative stays relative): "diffs" of the report is next to it
OLD_GIVEN=""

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

  CMD="${1}"

  # cmd + arguments -> {"cmd":"...","key":value,...}
  JSON="$(jq -cn --arg cmd "${CMD}" '{cmd: $cmd}')"

  shift

  while [[ "${#}" != "0" ]]; do

    if [[ "${1}" == "--"* ]]; then

      # --key value, or --key alone (the last argument, or another --key follows): key=true
      KEY="${1#--}"

      if [[ "${#}" == "1" || "${2}" == "--"* ]]; then
        VALUE="true"

        shift
      else
        VALUE="${2}"

        shift 2
      fi

    elif [[ "${1}" == *"="* ]]; then

      KEY="${1%%=*}"
      VALUE="${1#*=}"

      shift
    else
      echo "${0} error: argument =>${1}< is not in the form key=value, --key value or --key" >&2
      exit 1
    fi

    if [[ -z "${KEY}" ]]; then
      echo "${0} error: argument with an empty name of the key, VALUE=>${VALUE}<" >&2
      exit 1
    fi

    if [[ "${CMD}" == "update_from_snippet" ]]; then

      # flag of this script, not a field of the request
      if [[ "${KEY}" == "json" ]]; then
        RAW="1"

        continue
      fi

      if [[ "${KEY}" == "old" ]]; then
        OLD_GIVEN="${VALUE}"
      fi

      # files next to the caller (old.md, new.md of a report): the process has another working directory
      if [[ ( "${KEY}" == "old" || "${KEY}" == "new" ) && "${VALUE}" != /* ]]; then
        VALUE="${_PWD}/${VALUE}"
      fi
    fi

    # value which is valid json goes as json, anything else as a string
    JSON="$(jq -c --arg k "${KEY}" --arg v "${VALUE}" '. + {($k): ($v | try fromjson catch $v)}' <<< "${JSON}")"

    if [[ "${?}" != "0" ]]; then
      echo "${0} error: can't add argument KEY=>${KEY}< VALUE=>${VALUE}< to the request (jq failed)" >&2
      exit 1
    fi
  done
fi

if [[ "${CMD}" != "update_from_snippet" || "${RAW}" == "1" ]]; then

  # request.sh validates the rest, starts the process when nobody listens on the socket and prints the response
  printf '%s\n' "${JSON}" | /bin/bash "${_ROOT}/pages/ai/xx/agents_md/matcher/request.sh"

  exit "${?}"
fi

# ---- update_from_snippet: the answer for a human + exit code (../CHANGE_SNIPPET_CONTENT.md)

RESPONSE="$(printf '%s\n' "${JSON}" | /bin/bash "${_ROOT}/pages/ai/xx/agents_md/matcher/request.sh")"

CODE="${?}"

if [[ "${CODE}" != "0" ]]; then
  echo "${0} error: request.sh failed with exit code >${CODE}<, RESPONSE=>${RESPONSE}<" >&2
  exit 1
fi

GRAY=$'\033[38;5;244m'
GREEN=$'\033[32m'
YELLOW=$'\033[33m'
RED=$'\033[31m'
RESET=$'\033[0m'

# first line: "<colour> <text of the line>", then the diff (when there is one)
TEXT="$(jq -r '
  .data as $d
  | ($d.md_file_abs // "" | if . == "" then "\($d.project // "") \($d.md_file // "")" else . end) as $path
  | ((($d.missing // []) | if length > 0 then ["missing: " + join(", ")] else [] end)
     + (($d.extra // []) | if length > 0 then ["extra: " + join(", ")] else [] end)
     + (($d.conflicts // []) | if length > 0 then ["conflicts: " + join(" + ")] else [] end)
     + (if $d.error then [$d.error] else [] end) | join(", ")) as $why
  | (if $d.similarity != null and $d.similarity < 100 then ", was not exact" else "" end) as $exact
  | if ($d.result // null) == null then
      "red error: \($d.error // "no answer from matcher")"
    elif $d.result == "replaced" and $d.dryrun then
      "yellow would be updated (\($d.similarity)%, lines \($d.start)-\($d.end)\($exact)): \($path)"
    elif $d.result == "replaced" then
      "green updated (\($d.similarity)%, lines \($d.start)-\($d.end)\($exact)): \($path)"
    elif $d.result == "already" then
      "green already updated: \($path)"
    elif $d.result == "not_found" then
      "red not found (best match \($d.similarity)%, required \($d.threshold)%): \($path)"
    elif $d.result == "not_in_sync" then
      "red not in sync (\($why)): \($path)"
    else
      "red error: \($path) - \($d.error // "unknown error")"
    end,
    (if $d.result == "replaced" and $d.diff then $d.diff else empty end)
' <<< "${RESPONSE}")"

if [[ "${?}" != "0" || -z "${TEXT}" ]]; then
  echo "${0} error: answer of matcher is not the expected json, RESPONSE=>${RESPONSE}<" >&2
  exit 1
fi

# first line: colour + text, the rest: the diff
FIRST="${TEXT%%$'\n'*}"

COLOUR="${FIRST%% *}"

case "${COLOUR}" in
  green) COLOUR="${GREEN}" ;;
  yellow) COLOUR="${YELLOW}" ;;
  *) COLOUR="${RED}" ;;
esac

echo "${COLOUR}${FIRST#* }${RESET}"

if [[ "${TEXT}" == *$'\n'* ]]; then
  echo "${TEXT#*$'\n'}"
fi

RESULT="$(jq -r '.data.result // ""' <<< "${RESPONSE}")"

# how to revert: the md file has the new body (it was replaced now or before) and the diff of that replace is kept
# in "diffs" next to --old. Not for a dry run which would replace: nothing was changed yet.
if [[ -n "${OLD_GIVEN}" && ( "${RESULT}" == "already" || ( "${RESULT}" == "replaced" && "$(jq -r '.data.dryrun' <<< "${RESPONSE}")" != "true" ) ) ]]; then

  # the same name matcher gives the file: [project]__[md file with "/" -> "__"].diff
  DIFF_NAME="$(jq -r '"\(.data.project)__\(.data.md_file | gsub("/"; "__")).diff"' <<< "${RESPONSE}")"

  # as --old was given: relative to pwd of the caller (old.md -> diffs/...), or absolute
  DIFF_DIR="$(dirname "${OLD_GIVEN}")/diffs"

  DIFF_DIR="${DIFF_DIR#./}"

  DIFF_FILE="${DIFF_DIR}/${DIFF_NAME}"

  # this script did cd to the root of the repository: the file is checked from where the caller is
  if [[ -f "$(cd "${_PWD}" && cd "${DIFF_DIR}" 2>/dev/null && pwd)/${DIFF_NAME}" ]]; then

    MD_FILE_ABS="$(jq -r '.data.md_file_abs' <<< "${RESPONSE}")"

    # single quotes: nothing in the paths is expanded by the shell the command is pasted to
    echo "${GRAY}  revert:  patch -R '${MD_FILE_ABS}' '${DIFF_FILE}'${RESET}"
  fi
fi

if [[ "${RESULT}" != "replaced" && "${RESULT}" != "already" ]]; then
  # the reason is in the line printed above
  exit 1
fi
