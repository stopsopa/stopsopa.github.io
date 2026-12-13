#
# Test 004: errors - invalid snippets in the library don't stop anything (they are listed in "errors" of every
# answer), wrong requests are answered with "error" + "status", broken json with "ok":false.
# Details: EXPLANATION.md
#
# usage (pwd doesn't matter):
#
#   /bin/bash pages/ai/xx/agents_md/matcher/tests/004/test.sh
#
#   # with explicit binary
#   MATCHER="/path/to/matcher" /bin/bash pages/ai/xx/agents_md/matcher/tests/004/test.sh
#
# Env var MATCHER: path to the binary to test. Not defined -> request.sh takes it from path.sh
# (compiles when binary is missing).
#
# The matcher process is started by the first request (request.sh) on socket out.sock of this directory
# and stops itself 3 sec after the last one. Its log: out.sock.log
#
# Ephemeral files (gitignored in ../../.gitignore): out.* and snippets/out.*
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
rm -rf "${_DIR}"/out.* "${_DIR}"/snippets/out.*

export AGENTS_MD_SNIPPETS_DIR="${_DIR}/snippets"
export AGENTS_MD_MATCHER_SOCKET="${_DIR}/out.sock"
export AGENTS_MD_MATCHER_LOCK="${_DIR}/out.sock.lock"
export AGENTS_MD_MATCHER_LOG="${_DIR}/out.sock.log"
export AGENTS_MD_MATCHER_CONFIG="${_DIR}/../config.json"
export AGENTS_MD_MATCHER_KEEP_ALIVE_SEC="3"

# every AGENTS_MD_* env var is required by matcher and request.sh (../../../CHANGE_SNIPPET_CONTENT.md "Env vars").
# AGENTS_MD_WORKDIR: root of the repository - the working directory of the process (request.sh starts it there)
export AGENTS_MD_WORKDIR="$(cd "${_ROOT}/../../../../.." && pwd)"
export AGENTS_MD_PROJECTS_DIR="${_DIR}/out.projects"
export AGENTS_MD_REPORTS_DIR="${_DIR}/out.reports"

MD="${_DIR}/AGENTS.md"

# snippet generated here: formatters (prettier) would turn it into a really empty file
printf ' \n\t\n  \n' > "${_DIR}/snippets/out.whitespace.md"

source "${_ROOT}/bash/test.sh" "${0}"

# ---- helpers (COMMAND is executed by eval in a subshell, so functions of this script are available in it)

# req <json of the request>
function req {
  printf '%s' "${1}" | /bin/bash "${_ROOT}/request.sh"
}

# match <path of the md file> <json array of snippets> [more fields of the request, starting with ","]
function match {
  req "{\"cmd\":\"match\",\"file\":\"${1}\",\"snippets\":${2}${3}}"
}

# ---- builders of the expected json

# two invalid files of the library (snippets/empty.md has 0 bytes), present in every answer
TAIL='"tags":[],"errors":["snippet is empty: empty.md","snippet is empty: out.whitespace.md"]'

OK_ITEM='{"snippet":"ok.md","similarity":100,"similarity_start":3,"similarity_end":3,"md_section_start":null,"md_section_end":null,"description":"valid snippet","created":"2025-06-10 12:50:40","tags":[]}'

# failure <message> - answer to a request which can't be executed
function failure {
  printf '{"ok":true,"data":{"error":"%s","status":400,%s}}' "${1}" "${TAIL}"
}

# ---- invalid snippets in the library

COMMAND="req '{\"cmd\":\"tags\"}'"
EXPECTED_STDOUT="{\"ok\":true,\"data\":{${TAIL}}}"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "empty file (0 bytes) and file with only spaces, tabs and new lines: both reported in 'errors'"

COMMAND="match '${MD}' '[\"ok.md\"]'"
EXPECTED_STDOUT="{\"ok\":true,\"data\":{\"md_file\":\"${MD}\",\"list\":[${OK_ITEM}],${TAIL}}}"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "valid snippet is matched as usual, invalid ones don't stop anything"

COMMAND="req '{\"cmd\":\"match\",\"file\":\"${MD}\"}'"
EXPECTED_STDOUT="{\"ok\":true,\"data\":{\"md_file\":\"${MD}\",\"list\":[${OK_ITEM}],${TAIL}}}"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "all snippets: invalid ones are skipped"

COMMAND="match '${MD}' '[\"empty.md\",\"ok.md\"]'"
EXPECTED_STDOUT="{\"ok\":true,\"data\":{\"md_file\":\"${MD}\",\"list\":[${OK_ITEM}],${TAIL}}}"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "invalid snippet named in 'snippets' is skipped too (it is in 'errors')"

# ---- snippets of the request

COMMAND="match '${MD}' '[\"ok.md\",\"missing.md\"]'"
EXPECTED_STDOUT="$(failure "snippet doesn't exist: missing.md")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "one snippet of 'snippets' doesn't exist: no list at all, also for the snippet which is fine"

COMMAND="match '${MD}' '[\"missing.md\",\"snippets\",7]'"
EXPECTED_STDOUT="$(failure "snippet doesn't exist: missing.md; snippet doesn't exist: snippets; 'snippets' has to be an array of strings, it has number inside")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "three wrong elements of 'snippets': all problems listed at once"

COMMAND="match '${MD}' '\"ok.md\"'"
EXPECTED_STDOUT="$(failure "'snippets' has to be an array of strings, got string")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "'snippets' is not an array"

# ---- md file

COMMAND="match '${_DIR}/MISSING.md' '[\"ok.md\"]'"
EXPECTED_STDOUT="$(failure "md file doesn't exist: ${_DIR}/MISSING.md")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "md file doesn't exist"

COMMAND="match '${_DIR}/snippets/empty.md' '[\"ok.md\"]'"
EXPECTED_STDOUT="$(failure "md file is empty: ${_DIR}/snippets/empty.md")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "md file is empty"

COMMAND="match '${_DIR}/snippets' '[\"ok.md\"]'"
EXPECTED_STDOUT="$(failure "md file is not a file: ${_DIR}/snippets")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "md file is a directory"

COMMAND="match '${_DIR}/MISSING.md' '[\"missing.md\"]'"
EXPECTED_STDOUT="$(failure "md file doesn't exist: ${_DIR}/MISSING.md; snippet doesn't exist: missing.md")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "wrong md file and wrong snippet: both listed"

COMMAND="req '{\"cmd\":\"match\"}'"
EXPECTED_STDOUT="$(failure "'file' is required (path to the md file)")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "no md file given"

# ---- options

COMMAND="match '${MD}' '[\"ok.md\"]' ',\"min_similarity\":\"abc\"'"
EXPECTED_STDOUT="$(failure "'min_similarity' needs an integer 0-100")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "min_similarity is not a number"

COMMAND="match '${MD}' '[\"ok.md\"]' ',\"min_similarity\":101'"
EXPECTED_STDOUT="$(failure "'min_similarity' needs an integer 0-100")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "min_similarity over 100"

COMMAND="match '${MD}' '[\"ok.md\"]' ',\"min_section_coverage\":-1'"
EXPECTED_STDOUT="$(failure "'min_section_coverage' needs an integer 0-100")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "min_section_coverage below 0"

COMMAND="match '${MD}' '[\"ok.md\"]' ',\"min_section_coverage\":50.5'"
EXPECTED_STDOUT="$(failure "'min_section_coverage' needs an integer 0-100")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "min_section_coverage is not an integer"

# ---- request itself

COMMAND="req '{\"cmd\":\"foo\"}'"
EXPECTED_STDOUT="$(failure "unknown cmd 'foo' (allowed: match, compare, update_from_snippet, projects, project, projects_search, snippets, search, dirs, tags, get, create, update, delete, sync, stop)")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "unknown cmd"

COMMAND="req '{}'"
EXPECTED_STDOUT="$(failure "'cmd' is required (allowed: match, compare, update_from_snippet, projects, project, projects_search, snippets, search, dirs, tags, get, create, update, delete, sync, stop)")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "no cmd"

COMMAND="req '[1,2]'"
EXPECTED_STDOUT="$(failure "request has to be a json object with 'cmd', got array")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "request is a json, but not an object"

COMMAND="req '{\"cmd\":'"
EXPECTED_STDOUT='{"ok":false,"error":"invalid json"}'
EXPECTED_STDERR=""
EXPECTED_CODE="1"
test "request is not a valid json: error of the protocol, exit code 1 of request.sh"

# ---- sanity: the process is still alive and fine after all of the above

COMMAND="match '${MD}' '[\"ok.md\"]'"
EXPECTED_STDOUT="{\"ok\":true,\"data\":{\"md_file\":\"${MD}\",\"list\":[${OK_ITEM}],${TAIL}}}"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "sanity check: valid request after all wrong ones gives a result"
