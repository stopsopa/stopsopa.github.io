#
# Test 002: cmd "match" - not exact matches (Sellers on lines): value of similarity, found range, min_similarity.
# Details: EXPLANATION.md
#
# usage (pwd doesn't matter):
#
#   /bin/bash pages/ai/xx/agents_md/matcher/tests/002/test.sh
#
#   # with explicit binary
#   MATCHER="/path/to/matcher" /bin/bash pages/ai/xx/agents_md/matcher/tests/002/test.sh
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

_SNIPPETS="${_DIR}/snippets"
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

MD="${_DIR}/AGENTS.md"

# snippet generated here: formatters (prettier) would remove the whitespace from the end of lines
# (printf --: without it the format starting with "-" is taken as an option of printf)
printf -- '---\ndescription: trailing whitespace\n---\nalways use double brackets  \nquote every variable\t\n' > "${_DIR}/snippets/out.trailing_whitespace.md"

source "${_ROOT}/bash/test.sh" "${0}"

# ---- helpers (COMMAND is executed by eval in a subshell, so functions of this script are available in it)

# req <json of the request>
function req {
  printf '%s' "${1}" | /bin/bash "${_ROOT}/request.sh"
}

# match <json array of snippets> [more fields of the request, starting with ","]
function match {
  req "{\"cmd\":\"match\",\"file\":\"${MD}\",\"snippets\":${1}${2}}"
}

# ---- builders of the expected json

# item <snippet> <description> <created as json> <similarity> <start> <end>
function item {
  printf '{"snippet":"%s","similarity":%s,"similarity_start":%s,"similarity_end":%s,"description":"%s","created":%s,"tags":[]}' \
    "${1}" "${4}" "${5}" "${6}" "${2}" "${3}"
}

CREATED='"2025-06-10 12:50:40"'

function line_missing_in_md { item "line_missing_in_md.md" "5 lines, the third one is not in AGENTS.md" "${CREATED}" "${@}"; }
function line_extra_in_md { item "line_extra_in_md.md" "3 lines, AGENTS.md has one more line between the first and the second" "${CREATED}" "${@}"; }
function line_changed { item "line_changed.md" "3 lines, the second one has one character more than in AGENTS.md" "${CREATED}" "${@}"; }
function not_there { item "not_there.md" "nothing similar is in AGENTS.md" "${CREATED}" "${@}"; }
function one_of_four { item "one_of_four.md" "4 lines, only the first one is in AGENTS.md" "${CREATED}" "${@}"; }
function trailing_whitespace { item "out.trailing_whitespace.md" "trailing whitespace" "null" "${@}"; }

# ok <elements of the list>
function ok {
  printf '{"ok":true,"data":{"md_file":"%s","list":[%s],"tags":[],"errors":[]}}' "${MD}" "${1}"
}

# ---- tests

COMMAND="match '[\"line_missing_in_md.md\"]'"
EXPECTED_STDOUT="$(ok "$(line_missing_in_md 80 5 8)")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "snippet has 5 lines, md has only 4 of them: distance 1 of 5 -> 80"

COMMAND="match '[\"line_extra_in_md.md\"]'"
EXPECTED_STDOUT="$(ok "$(line_extra_in_md 66 5 8)")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "md has one extra line inside of the snippet: distance 1 of 3 -> 66, the extra line is part of the range"

COMMAND="match '[\"line_changed.md\"]'"
EXPECTED_STDOUT="$(ok "$(line_changed 98 5 7)")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "one character added in one line: 98"

COMMAND="match '[\"out.trailing_whitespace.md\"]'"
EXPECTED_STDOUT="$(ok "$(trailing_whitespace 99 5 6)")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "difference only in whitespace at the end of lines: 99, because 100 is only for the exact substring"

COMMAND="match '[\"not_there.md\"]'"
EXPECTED_STDOUT="$(ok "$(not_there 0 null null)")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "snippet which is not in the md file at all: 0 and no positions, still a valid answer"

COMMAND="match '[\"not_there.md\"]' ',\"min_similarity\":0'"
EXPECTED_STDOUT="$(ok "$(not_there 0 null null)")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "the same with min_similarity 0: still no positions, no line of the md file was matched"

COMMAND="match '[\"one_of_four.md\"]'"
EXPECTED_STDOUT="$(ok "$(one_of_four 25 null null)")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "1 line of 4 is in the md file: 25 is below default min_similarity 50 -> similarity stays, positions are null"

COMMAND="match '[\"one_of_four.md\"]' ',\"min_similarity\":25'"
EXPECTED_STDOUT="$(ok "$(one_of_four 25 5 5)")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "the same with min_similarity 25: found, range is only the one matching line"

COMMAND="match '[\"line_missing_in_md.md\"]' ',\"min_similarity\":80'"
EXPECTED_STDOUT="$(ok "$(line_missing_in_md 80 5 8)")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "border: similarity 80 with min_similarity 80 is found"

COMMAND="match '[\"line_missing_in_md.md\"]' ',\"min_similarity\":81'"
EXPECTED_STDOUT="$(ok "$(line_missing_in_md 80 null null)")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "border: similarity 80 with min_similarity 81 is not found"

COMMAND="match '[\"line_changed.md\",\"not_there.md\",\"line_missing_in_md.md\"]'"
EXPECTED_STDOUT="$(ok "$(line_changed 98 5 7),$(not_there 0 null null),$(line_missing_in_md 80 5 8)")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "found and not found snippets in one request: every snippet judged separately"
