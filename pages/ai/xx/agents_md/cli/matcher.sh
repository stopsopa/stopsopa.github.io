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
#   #       - the answer is printed for a human: one coloured line with the result. The diff is not printed:
#   #         under the line there is the path of the file with it and the command which reverts the md file
#   #         (--json: raw json of matcher instead, as for every other cmd)
#   #       - exit code (update.sh of a report counts on it, the full list is at the very end of this script):
#   #           0 - only "replaced" (md file changed by this run / --remove: snippet removed / --dryrun: would
#   #               be) and "already" (nothing to do: new body is there / --remove: snippet is not in the md file)
#   #           1 - everything else: directory of the project or the md file doesn't exist, another repository
#   #               there, can't be read / written, not registered, not in sync, not found, any error
#   #     Safe to call again: the second call answers "already updated" and writes nothing.
#   #       - under "updated" / "already updated", when the diff of that replace is there
#   #         (diffs/[project]__[md file].diff next to --old, a patch file written by the real replace):
#   #           diff:    'diffs/github.com:stopsopa__play-app.git__AGENTS.md.diff'
#   #           revert:  cd '/abs/reports/2026-12-13_10-15-02_css__nesting'
#   #                    patch -R '/abs/play-app/AGENTS.md' 'diffs/github.com:stopsopa__play-app.git__AGENTS.md.diff'
#   #         ("cd" to the directory the relative path of the diff starts in: update.sh can be called from anywhere)
#   #         under "would be updated" (dry run): where the diff will be saved by the real run
#   #       - the directory of the project doesn't exist (the repository is not cloned on this machine), or
#   #         another git repository is there (its remote "origin" is not the repository of the project):
#   #         a block instead of one line of an error - urls of the repository (ssh and https), the directory it
#   #         is expected in, the md file waiting for the update, "git clone ..." to paste. Exit code 1: run the
#   #         same command again when the repository is there
#   #         The path of the diff is relative to pwd when --old was given relative (as in update.sh of a report).
#   #       - --remove instead of --new (report of a DELETED snippet, ../CHANGE_SNIPPET_CONTENT.md "Delete of
#   #         a snippet"): the body of --old is removed from the md file. Lines: "would be removed" (dry run),
#   #         "removed", "already removed" (the body is not in the md file). The rest as above
#   cd /abs/reports/2026-12-13_10-15-02_css__nesting__deleted
#   /bin/bash /abs/pages/ai/xx/agents_md/cli/matcher.sh update_from_snippet \
#     --snippet css/nesting.md --project github.com:stopsopa__play-app.git --md_file AGENTS.md --old old.md --remove --dryrun
#       # would be removed (100%, lines 12-18): /abs/play-app/AGENTS.md    Nothing is written
#
#   cd /abs/reports/2026-12-13_10-15-02_css__nesting
#   /bin/bash /abs/pages/ai/xx/agents_md/cli/matcher.sh update_from_snippet \
#     --snippet css/nesting.md --project github.com:stopsopa__play-app.git --md_file AGENTS.md --old old.md --new new.md --dryrun
#       # would be updated (91%, lines 12-18): /abs/play-app/AGENTS.md    Nothing is written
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
#   # 3b. template engine of the binary (../matcher/src/render.rs): json data on stdin -> rendered text on stdout.
#   #     Not a request: the binary is called directly (no process, no socket, no .env), relative path of the
#   #     template is relative to pwd. Examples of templates: templates/*.tpl + *.md next to them
#   echo '{"word":"abcdefg"}' | /bin/bash pages/ai/xx/agents_md/cli/matcher.sh --template pages/ai/xx/agents_md/cli/templates/letters.tpl
#   cat data.json | /bin/bash pages/ai/xx/agents_md/cli/matcher.sh --template /abs/update_sh.tpl > update.sh
#   #     error of the template (syntax, undefined variable ...) with its line: stderr, exit 1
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

# --template: template engine of the binary (3b above), it needs nothing from .env - straight to the binary
if [[ "${1}" == "--template" ]]; then

  if [[ -t 0 ]]; then
    echo "${0} error: --template expects json data on stdin: echo '{...}' | ${0} --template <path>" >&2
    exit 1
  fi

  exec "${_DIR}/../matcher/target/release/matcher" "${@}"
fi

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
CYAN=$'\033[36m'
BOLD=$'\033[1m'
RESET=$'\033[0m'

# one line: "<colour> <text of the line>". The diff itself is not printed (it can be long): under the line there
# is the path of the file with it and the command which reverts the md file with it, see below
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
    elif $d.result == "replaced" and $d.remove and $d.dryrun then
      "yellow would be removed (\($d.similarity)%, lines \($d.start)-\($d.end)\($exact)): \($path)"
    elif $d.result == "replaced" and $d.remove then
      "green removed (\($d.similarity)%, lines \($d.start)-\($d.end)\($exact)): \($path)"
    elif $d.result == "already" and $d.remove then
      "green already removed (snippet is not in the md file, best match \($d.similarity)%, required \($d.threshold)%): \($path)"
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
    elif $d.failed == "directory" then
      "red not cloned here: \($d.project) - directory of the project doesn\u0027t exist"
    elif $d.failed == "git" then
      "red another repository in the directory of \($d.project)"
    else
      "red error: \($path) - \($d.error // "unknown error")"
    end
' <<< "${RESPONSE}")"

if [[ "${?}" != "0" || -z "${TEXT}" ]]; then
  echo "${0} error: answer of matcher is not the expected json, RESPONSE=>${RESPONSE}<" >&2
  exit 1
fi

COLOUR="${TEXT%% *}"

case "${COLOUR}" in
  green) COLOUR="${GREEN}" ;;
  yellow) COLOUR="${YELLOW}" ;;
  *) COLOUR="${RED}" ;;
esac

echo "${COLOUR}${TEXT#* }${RESET}"

RESULT="$(jq -r '.data.result // ""' <<< "${RESPONSE}")"

FAILED_CHECK="$(jq -r '.data.failed // ""' <<< "${RESPONSE}")"

# The repository of the project is not where it should be: the directory doesn't exist (not cloned on this
# machine), or another repository is there. Nothing can be done now, so instead of one line of an error: what is
# expected where, and that the same command will do the job once the repository is there.
if [[ "${FAILED_CHECK}" == "directory" || "${FAILED_CHECK}" == "git" ]]; then

  PROJECT="$(jq -r '.data.project' <<< "${RESPONSE}")"

  PROJECT_DIR="$(jq -r '.data.project_dir_abs' <<< "${RESPONSE}")"

  MD_FILE_ABS="$(jq -r '.data.md_file_abs' <<< "${RESPONSE}")"

  # name of a project -> urls of its repository: github.com:owner__repo.git
  #   -> git@github.com:owner/repo.git, https://github.com/owner/repo.git
  GIT_HOST="${PROJECT%%:*}"

  GIT_PATH="${PROJECT#*:}"

  GIT_PATH="${GIT_PATH//__//}"

  GIT_SSH="git@${GIT_HOST}:${GIT_PATH}"

  GIT_HTTPS="https://${GIT_HOST}/${GIT_PATH}"

  if [[ "${FAILED_CHECK}" == "directory" ]]; then

    cat <<EEE
  ${BOLD}repository:${RESET}   ${CYAN}${GIT_SSH}${RESET}
                ${CYAN}${GIT_HTTPS}${RESET}
  ${BOLD}expected in:${RESET}  ${YELLOW}${PROJECT_DIR}${RESET}
  ${BOLD}to update:${RESET}    ${MD_FILE_ABS}
  ${GRAY}bring the repository there and run this script again - it will update the file then:
    git clone '${GIT_SSH}' '${PROJECT_DIR}'${RESET}
EEE
  else

    GIT_REMOTE="$(jq -r '.data.git_remote // "not a git repository, or it has no remote origin"' <<< "${RESPONSE}")"

    cat <<EEE
  ${BOLD}directory:${RESET}    ${YELLOW}${PROJECT_DIR}${RESET}
  ${BOLD}found there:${RESET}  ${RED}${GIT_REMOTE}${RESET}
  ${BOLD}expected:${RESET}     ${CYAN}${GIT_SSH}${RESET}
                ${CYAN}${GIT_HTTPS}${RESET}
  ${BOLD}to update:${RESET}    ${MD_FILE_ABS}
  ${GRAY}nothing was touched. Put the repository of the project there (or fix "project_dir" of the project)
  and run this script again - it will update the file then${RESET}
EEE
  fi
fi

DRYRUN_ANSWER="$(jq -r '.data.dryrun' <<< "${RESPONSE}")"

# The diff of a replace is a file: "diffs" next to --old, written by matcher when it really replaces
# ([project]__[md file with "/" -> "__"].diff, a patch file: "--- path", "+++ path", "@@ ... @@", - and + lines).
# Instead of printing the diff, under the line of the result:
#   replaced now / replaced before ("already") and the file is there:
#       diff:    diffs/github.com:a__b.git__AGENTS.md.diff
#       revert:  cd '/abs/reports/2026-12-13_10-15-02_css__nesting'
#                patch -R '/abs/AGENTS.md' 'diffs/github.com:a__b.git__AGENTS.md.diff'
#   dry run which would replace: where the diff will be once it is done (nothing to revert yet)
# Paths of the diff as --old was given: relative to pwd of the caller (old.md -> diffs/...), or absolute.
if [[ -n "${OLD_GIVEN}" && ( "${RESULT}" == "already" || "${RESULT}" == "replaced" ) ]]; then

  DIFF_NAME="$(jq -r '"\(.data.project)__\(.data.md_file | gsub("/"; "__")).diff"' <<< "${RESPONSE}")"

  DIFF_DIR="$(dirname "${OLD_GIVEN}")/diffs"

  DIFF_DIR="${DIFF_DIR#./}"

  DIFF_FILE="${DIFF_DIR}/${DIFF_NAME}"

  MD_FILE_ABS="$(jq -r '.data.md_file_abs' <<< "${RESPONSE}")"

  if [[ "${RESULT}" == "replaced" && "${DRYRUN_ANSWER}" == "true" ]]; then

    echo "${GRAY}  diff:    nothing was changed yet. The real run (--force) saves it to '${DIFF_FILE}' and prints how to revert${RESET}"

  # this script did cd to the root of the repository: the file is checked from where the caller is
  elif [[ -f "$(cd "${_PWD}" && cd "${DIFF_DIR}" 2>/dev/null && pwd)/${DIFF_NAME}" ]]; then

    # absolute directory the relative path of the diff starts in (directory of the report): update.sh can be
    # called from anywhere, so the revert is given with "cd" there first - then it works wherever it is pasted
    REPORT_DIR="$(cd "${_PWD}" && cd "$(dirname "${OLD_GIVEN}")" 2>/dev/null && pwd)"

    # single quotes: nothing in the paths is expanded by the shell the command is pasted to
    cat <<EEE
${GRAY}  diff:    '${DIFF_FILE}'
  revert:  cd '${REPORT_DIR}'
           patch -R '${MD_FILE_ABS}' '${DIFF_FILE}'${RESET}
EEE
  fi
fi

# Exit code of update_from_snippet - update.sh of a report counts on it (its function "update" returns it):
#   0 - only two results of matcher:
#         "replaced" - the md file was changed by this run: new body put in / with --remove: snippet removed
#                      (with --dryrun: it would be - nothing wrong was found)
#         "already"  - nothing to do: the md file already has the new body / with --remove: the snippet is not
#                      in that md file at all
#   1 - anything else, the reason is in the line printed above: directory of the project doesn't exist (not
#       cloned here), another repository in it, md file doesn't exist / can't be read / can't be written,
#       project not registered, project not in sync, snippet not found (update mode), writing failed,
#       wrong request, no answer from matcher
if [[ "${RESULT}" == "replaced" || "${RESULT}" == "already" ]]; then
  exit 0
fi

exit 1
