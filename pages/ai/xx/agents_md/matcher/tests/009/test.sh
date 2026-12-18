#
# Test 009: watcher (changes made in the snippets dir outside of matcher land in its state)
# and lifecycle of the process (one instance, cmd "stop", start on demand, idle stop). Details: EXPLANATION.md
#
# usage (pwd doesn't matter):
#
#   /bin/bash pages/ai/xx/agents_md/matcher/tests/009/test.sh
#
#   # with explicit binary
#   MATCHER="/path/to/matcher" /bin/bash pages/ai/xx/agents_md/matcher/tests/009/test.sh
#
# Env var MATCHER: path to the binary to test. Not defined -> taken from path.sh (compiles when binary is missing).
#
# The matcher process is started by the first request (request.sh) on socket out.sock of this directory
# and stops itself 3 sec after the last one. Its log: out.sock.log
#
# Slow test (~10 sec): it waits for the idle stop.
#
# Ephemeral files (gitignored in ../../.gitignore): out.* (out.snippets is the whole snippets dir of this test)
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

# directory of matcher
_ROOT="$(cd "${_DIR}/../.." && pwd)"

if [[ -z "${MATCHER}" ]]; then

  # path.sh prints path relative to pwd, absolute one is needed
  MATCHER="${_ROOT}/$(cd "${_ROOT}" && /bin/bash path.sh)"

  if [[ "${?}" != "0" ]]; then

    echo "${0} error: can't get path to the matcher binary, output of path.sh: >${MATCHER}<"

    exit 1
  fi
fi

export MATCHER

# cleaning procedure: remove ephemeral files left by the previous run (also the socket: new process for this run)
rm -rf "${_DIR}"/out.*

S="${_DIR}/out.snippets"

# the library starts empty, files are made by hand below (not through matcher)
mkdir -p "${S}"

_SNIPPETS="${S}"
export AGENTS_MD_MATCHER_SOCKET="${_DIR}/out.sock"
export AGENTS_MD_MATCHER_LOCK="${_DIR}/out.sock.lock"
export AGENTS_MD_MATCHER_LOG="${_DIR}/out.sock.log"
_CONFIG="${_DIR}/../config.json"

# shorter name for the checks below
SOCKET="${AGENTS_MD_MATCHER_SOCKET}"
export AGENTS_MD_MATCHER_KEEP_ALIVE_SEC="3"

# every AGENTS_MD_* env var is required by matcher and request.sh (../../../CHANGE_SNIPPET_CONTENT.md "Env vars").
# AGENTS_MD_WORKDIR: root of the repository - the working directory of the process (request.sh starts it there)
export AGENTS_MD_WORKDIR="$(cd "${_ROOT}/../../../../.." && pwd)"
_PROJECTS="${_DIR}/out.projects"
_REPORTS="${_DIR}/out.reports"

# AGENTS_MD_STORAGE: one data directory with a fixed layout, built from the paths above (../matcher_dir.sh)
source "${_DIR}/../matcher_dir.sh"
export AGENTS_MD_STORAGE="$(matcher_dir "${_DIR}/out.matcher_dir" "${_CONFIG}" "${_SNIPPETS}" "${_PROJECTS}" "${_REPORTS}")"

source "${_ROOT}/bash/test.sh" "${0}"

# ---- helpers (COMMAND is executed by eval in a subshell, so functions of this script are available in it)

# req <json of the request>
function req {
  printf '%s' "${1}" | /bin/bash "${_ROOT}/request.sh"
}

# req_until <json of the request> <expected answer>
# The watcher is asynchronous: repeats the request (max ~10 sec) until the answer is the expected one,
# prints the last answer. Repeated requests also keep the process alive.
function req_until {
  local I="0"
  local OUT=""

  while [[ "${I}" -lt "100" ]]; do

    OUT="$(req "${1}")"

    if [[ "${OUT}" == "${2}" ]]; then
      break
    fi

    sleep 0.1

    I="$((I + 1))"
  done

  printf '%s\n' "${OUT}"
}

# ---- builders of the expected json

NO_SCORE='"score":null,"scores":{"description":null,"body":null,"tags":null,"dir":null,"path":null},"projects":0'

# ---- watcher

COMMAND="req '{\"cmd\":\"tags\"}'"
EXPECTED_STDOUT='{"ok":true,"data":{"tags":[],"errors":[]}}'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "start: the process runs with an empty library. Everything below happens while it is running"

printf -- '---\ndescription: a\ntags: one\n---\n\nbody a\n' > "${S}/a.md"

E='{"ok":true,"data":{"tags":["one"],"errors":[]}}'
COMMAND="req_until '{\"cmd\":\"tags\"}' '${E}'"
EXPECTED_STDOUT="${E}"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "new file written by hand lands in the state"

mkdir -p "${S}/new/deep"
printf -- '---\ndescription: b\ntags: two\n---\n\nbody b\n' > "${S}/new/deep/b.md"

E='{"ok":true,"data":{"tags":["one","two"],"errors":[]}}'
COMMAND="req_until '{\"cmd\":\"tags\"}' '${E}'"
EXPECTED_STDOUT="${E}"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "new directories and a file in them"

mv "${S}/new" "${S}/moved"

E="{\"ok\":true,\"data\":{\"list\":[{\"snippet\":\"a.md\",${NO_SCORE},\"description\":\"a\",\"created\":null,\"tags\":[\"one\"]},{\"snippet\":\"moved/deep/b.md\",${NO_SCORE},\"description\":\"b\",\"created\":null,\"tags\":[\"two\"]}],\"tags\":[\"one\",\"two\"],\"errors\":[]}}"
COMMAND="req_until '{\"cmd\":\"search\",\"query\":{}}' '${E}'"
EXPECTED_STDOUT="${E}"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "directory renamed: its file is known under the new path only"

mv "${S}/a.md" "${S}/moved/a2.md"

E="{\"ok\":true,\"data\":{\"list\":[{\"snippet\":\"moved/a2.md\",${NO_SCORE},\"description\":\"a\",\"created\":null,\"tags\":[\"one\"]},{\"snippet\":\"moved/deep/b.md\",${NO_SCORE},\"description\":\"b\",\"created\":null,\"tags\":[\"two\"]}],\"tags\":[\"one\",\"two\"],\"errors\":[]}}"
COMMAND="req_until '{\"cmd\":\"search\",\"query\":{}}' '${E}'"
EXPECTED_STDOUT="${E}"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "file moved to another directory"

printf 'no metadata here\n' > "${S}/moved/a2.md"

E='{"ok":true,"data":{"tags":["two"],"errors":["snippet has no metadata section (some text and then a line of 3 or more dashes is required before the body): moved/a2.md"]}}'
COMMAND="req_until '{\"cmd\":\"tags\"}' '${E}'"
EXPECTED_STDOUT="${E}"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "file edited into an invalid snippet: its tag is gone, the problem is in 'errors'"

COMMAND="grep -c 'error: snippet has no metadata section' '${SOCKET}.log'"
EXPECTED_STDOUT="1"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "the same problem is in the log of the process"

rm -rf "${S}/moved"

E='{"ok":true,"data":{"tags":[],"errors":[]}}'
COMMAND="req_until '{\"cmd\":\"tags\"}' '${E}'"
EXPECTED_STDOUT="${E}"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "directory removed with everything in it: nothing left in the state, also no error"

# ---- lifecycle

COMMAND="req '{\"cmd\":\"tags\"}' > /dev/null; \"${MATCHER}\" 2> /dev/null; echo \"exit code \${?}\""
EXPECTED_STDOUT="exit code 0"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "second instance started by hand while the first one runs: lock is taken, it exits at once with 0"

COMMAND="req '{\"cmd\":\"stop\"}'"
EXPECTED_STDOUT='{"ok":true,"data":{"tags":[],"errors":[]}}'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "cmd stop is answered like any other request"

COMMAND="sleep 1; if [[ -e '${SOCKET}' ]]; then echo 'socket exists'; else echo 'socket removed'; fi"
EXPECTED_STDOUT="socket removed"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "... and then the process stops: its socket file is removed"

COMMAND="req '{\"cmd\":\"tags\"}' && grep -c 'listening on socket' '${SOCKET}.log'"
EXPECTED_STDOUT='{"ok":true,"data":{"tags":[],"errors":[]}}
2'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "next request starts the process again (second 'listening' line in the log), nothing is lost"

COMMAND="sleep 5; if [[ -e '${SOCKET}' ]]; then echo 'socket exists'; else echo 'socket removed'; fi; grep -c 'idle for 3 sec' '${SOCKET}.log'"
EXPECTED_STDOUT="socket removed
1"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "AGENTS_MD_MATCHER_KEEP_ALIVE_SEC (3) without requests: the process stops itself"
