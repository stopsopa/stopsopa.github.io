#
# Test 011: cmd "compare" - how much a text changed (old vs new), scored by the algorithm of cmd "match"
# (exact substring = 100, otherwise Sellers on lines), and errors of the request. Details: EXPLANATION.md
#
# usage (pwd doesn't matter):
#
#   /bin/bash pages/ai/xx/agents_md/matcher/tests/011/test.sh
#
#   # with explicit binary
#   MATCHER="/path/to/matcher" /bin/bash pages/ai/xx/agents_md/matcher/tests/011/test.sh
#
# Env var MATCHER: path to the binary to test. Not defined -> request.sh takes it from path.sh
# (compiles when binary is missing).
#
# The matcher process is started by the first request (request.sh) on socket out.sock of this directory
# and stops itself 3 sec after the last one. Its log: out.sock.log
#
# The library of snippets is not needed by this cmd: an empty directory out.snippets is created only because
# matcher requires one.
#
# Ephemeral files (gitignored in ../../.gitignore): out.*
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

# cleaning procedure: remove ephemeral files left by the previous run (also the socket: new process for this run)
rm -rf "${_DIR}"/out.*

# empty library of snippets (git doesn't keep empty directories, so it is made here)
mkdir -p "${_DIR}/out.snippets"

_SNIPPETS="${_DIR}/out.snippets"
export AGENTS_MD_MATCHER_SOCKET="${_DIR}/out.sock"
export AGENTS_MD_MATCHER_LOCK="${_DIR}/out.sock.lock"
export AGENTS_MD_MATCHER_LOG="${_DIR}/out.sock.log"
_CONFIG="${_DIR}/../config.json"
export AGENTS_MD_MATCHER_KEEP_ALIVE_SEC="3"

# every AGENTS_MD_* env var is required by matcher and request.sh (../../../CHANGE_SNIPPET_CONTENT.md "Env vars").
# AGENTS_MD_WORKDIR: root of the repository - the working directory of the process (request.sh starts it there)
export AGENTS_MD_WORKDIR="$(cd "${_ROOT}/../../../../.." && pwd)"
_PROJECTS="${_DIR}/out.projects"
_REPORTS="${_DIR}/out.reports"

# AGENTS_MD_MATCHER_DIR: one data directory with a fixed layout, built from the paths above (../matcher_dir.sh)
source "${_DIR}/../matcher_dir.sh"
export AGENTS_MD_MATCHER_DIR="$(matcher_dir "${_DIR}/out.matcher_dir" "${_CONFIG}" "${_SNIPPETS}" "${_PROJECTS}" "${_REPORTS}")"

source "${_ROOT}/bash/test.sh" "${0}"

# ---- helpers (COMMAND is executed by eval in a subshell, so functions of this script are available in it)

# req <json of the request>
function req {
  printf '%s' "${1}" | /bin/bash "${_ROOT}/request.sh"
}

# compare <json string: old> <json string: new>
function compare {
  req "{\"cmd\":\"compare\",\"old\":${1},\"new\":${2}}"
}

# empty library of snippets: no tags, no invalid snippets, at the end of every answer
TAIL='"tags":[],"errors":[]'

# ok <similarity> <new_in_old> <old_in_new>
function ok {
  printf '{"ok":true,"data":{"similarity":%s,"new_in_old":%s,"old_in_new":%s,%s}}' "${1}" "${2}" "${3}" "${TAIL}"
}

# failure <message>
function failure {
  printf '{"ok":true,"data":{"error":"%s","status":400,%s}}' "${1}" "${TAIL}"
}

# ---- nothing changed

COMMAND="compare '\"alpha\\nbeta\\ngamma\\ndelta\"' '\"alpha\\nbeta\\ngamma\\ndelta\"'"
EXPECTED_STDOUT="$(ok 100 100 100)"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "the same text: 100"

COMMAND="compare '\"alpha\\nbeta\"' '\"\\n\\nalpha\\nbeta\\n\\n\"'"
EXPECTED_STDOUT="$(ok 100 100 100)"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "empty lines at the beginning and at the end don't count (like in the body of a snippet): 100"

# ---- changed

COMMAND="compare '\"alpha\\nbeta\\ngamma\\ndelta\"' '\"alpha\\nbeta\"'"
EXPECTED_STDOUT="$(ok 50 100 50)"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "lines removed from the end: new is still an exact part of old (100), half of old is missing in new (50)"

COMMAND="compare '\"alpha\\nbeta\"' '\"alpha\\nbeta\\ngamma\\ndelta\"'"
EXPECTED_STDOUT="$(ok 50 50 100)"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "lines added at the end: the other way round"

COMMAND="compare '\"one\\ntwo\\nthree\\nfour\"' '\"one\\ntwo\\nthree\\ncompletely different and much longer line\"'"
EXPECTED_STDOUT="$(ok 75 75 75)"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "one of four lines replaced with a different line: 75"

COMMAND="compare '\"aaaaaaaaaa\\nbbbbbbbbbb\"' '\"aaaaaaaaaa\\nbbbbbbbbbc\"'"
EXPECTED_STDOUT="$(ok 95 95 95)"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "one of 10 characters changed in one of two lines: cost 0.1 of 2 lines -> 95"

COMMAND="compare '\"alpha\\nbeta\"' '\" \\n\"'"
EXPECTED_STDOUT="$(ok 0 0 0)"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "everything removed (only whitespace left): 0"

# ---- errors

COMMAND="req '{\"cmd\":\"compare\",\"new\":5}'"
EXPECTED_STDOUT="$(failure "'old' is required (string); 'new' has to be a string, got number")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "wrong request: all problems listed (no 'old', 'new' is not a string)"
