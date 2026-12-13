#
# Test 001: cmd "match" - exact matches (similarity 100) and format of the answer. Details: EXPLANATION.md
#
# usage (pwd doesn't matter):
#
#   /bin/bash pages/ai/xx/agents_md/matcher/tests/001/test.sh
#
#   # with explicit binary
#   MATCHER="/path/to/matcher" /bin/bash pages/ai/xx/agents_md/matcher/tests/001/test.sh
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

# snippets generated here: formatters (prettier) would remove what is special about them
# (printf --: without it the format starting with "-" is taken as an option of printf)
printf -- '---\ndescription: padded\n---\n\n\n## CSS\n\nuse only css\nuse nesting in css\n\n\n' > "${_DIR}/snippets/out.padded.md"
printf -- '---\r\ndescription: crlf\r\n---\r\n## CSS\r\n\r\nuse only css\r\n' > "${_DIR}/snippets/out.crlf.md"
printf -- '---\ndescription: no new line\n---\nuse only css' > "${_DIR}/snippets/out.no_new_line.md"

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

# item <snippet> <description> <created as json> <similarity> <start> <end> <section start> <section end>
function item {
  printf '{"snippet":"%s","similarity":%s,"similarity_start":%s,"similarity_end":%s,"md_section_start":%s,"md_section_end":%s,"description":"%s","created":%s,"tags":[]}' \
    "${1}" "${4}" "${5}" "${6}" "${7}" "${8}" "${2}" "${3}"
}

CREATED='"2025-06-10 12:50:40"'

function css { item "css.md" "first 4 lines of chunk CSS" "${CREATED}" "${@}"; }
function twice { item "twice.md" "line which is in AGENTS.md in two places" "${CREATED}" "${@}"; }
function part_of_line { item "part_of_line.md" "text from the middle of one line" "${CREATED}" "${@}"; }
function mid_line { item "mid_line.md" "end of one line and beginning of the next one" "${CREATED}" "${@}"; }
function whole { item "whole.md" "copy of the whole AGENTS.md of this test" "${CREATED}" "${@}"; }
function padded { item "out.padded.md" "padded" "null" "${@}"; }
function crlf { item "out.crlf.md" "crlf" "null" "${@}"; }
function no_new_line { item "out.no_new_line.md" "no new line" "null" "${@}"; }

# ok <elements of the list>
function ok {
  printf '{"ok":true,"data":{"md_file":"%s","list":[%s],"tags":[],"errors":[]}}' "${MD}" "${1}"
}

# ---- tests

COMMAND="match '[\"css.md\"]'"
EXPECTED_STDOUT="$(ok "$(css 100 5 8 5 10)")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "exact snippet: lines 5-8, covers 66% of chunk CSS -> section 5-10"

COMMAND="match '[\"twice.md\"]'"
EXPECTED_STDOUT="$(ok "$(twice 100 9 9 null null)")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "text present in two places: first one wins (line 9, not 15), 1 of 6 lines of the chunk -> no section"

COMMAND="match '[\"part_of_line.md\"]'"
EXPECTED_STDOUT="$(ok "$(part_of_line 100 8 8 null null)")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "substring from the middle of a line is an exact match too"

COMMAND="match '[\"mid_line.md\"]'"
EXPECTED_STDOUT="$(ok "$(mid_line 100 7 8 null null)")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "two lines snippet starting in the middle of line 7 and ending in the middle of line 8"

COMMAND="match '[\"whole.md\"]'"
EXPECTED_STDOUT="$(ok "$(whole 100 1 15 1 15)")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "snippet = the whole md file: all three chunks selected"

COMMAND="match '[\"out.padded.md\"]'"
EXPECTED_STDOUT="$(ok "$(padded 100 5 8 5 10)")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "empty lines at the beginning and at the end of the snippet are ignored"

COMMAND="match '[\"out.crlf.md\"]'"
EXPECTED_STDOUT="$(ok "$(crlf 100 5 7 5 10)")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "snippet with windows line endings, 3 of 6 lines of the chunk = exactly 50% -> chunk included"

COMMAND="match '[\"out.no_new_line.md\"]'"
EXPECTED_STDOUT="$(ok "$(no_new_line 100 7 7 null null)")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "snippet without new line at the end"

COMMAND="match '[\"twice.md\",\"css.md\",\"twice.md\"]'"
EXPECTED_STDOUT="$(ok "$(twice 100 9 9 null null),$(css 100 5 8 5 10),$(twice 100 9 9 null null)")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "'snippets' given: list in that order, the same snippet given twice is reported twice"

COMMAND="match '[]'"
EXPECTED_STDOUT="$(ok "")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "empty 'snippets' is valid: empty list in the answer"

COMMAND="match '[\"   css.md   \"]'"
EXPECTED_STDOUT="$(ok "$(css 100 5 8 5 10)")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "spaces around a path in 'snippets' are trimmed"

COMMAND="match '[\"css.md\"]' ',\"min_similarity\":60,\"min_section_coverage\":60'"
EXPECTED_STDOUT="$(ok "$(css 100 5 8 5 10)")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "min_similarity and min_section_coverage given in the request"

COMMAND="req '{\"cmd\":\"match\",\"file\":\"${MD}\"}'"
EXPECTED_STDOUT="$(ok "$(css 100 5 8 5 10),$(mid_line 100 7 8 null null),$(crlf 100 5 7 5 10),$(no_new_line 100 7 7 null null),$(padded 100 5 8 5 10),$(part_of_line 100 8 8 null null),$(twice 100 9 9 null null),$(whole 100 1 15 1 15)")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "no 'snippets': all snippets of the directory, sorted by path"
