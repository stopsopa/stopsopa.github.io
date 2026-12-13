#
# Test 003: cmd "match" - chunks of the md file: md_section_start / md_section_end and min_section_coverage.
# Details: EXPLANATION.md
#
# usage (pwd doesn't matter):
#
#   /bin/bash pages/ai/xx/agents_md/matcher/tests/003/test.sh
#
#   # with explicit binary
#   MATCHER="/path/to/matcher" /bin/bash pages/ai/xx/agents_md/matcher/tests/003/test.sh
#
# Env var MATCHER: path to the binary to test. Not defined -> request.sh takes it from path.sh
# (compiles when binary is missing).
#
# The matcher process is started by the first request (request.sh) on socket out.sock of this directory
# and stops itself 3 sec after the last one. Its log: out.sock.log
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

# item <snippet> <description> <similarity> <start> <end> <section start> <section end>
function item {
  printf '{"snippet":"%s","similarity":%s,"similarity_start":%s,"similarity_end":%s,"md_section_start":%s,"md_section_end":%s,"description":"%s","created":"2025-06-10 12:50:40","tags":[]}' \
    "${1}" "${3}" "${4}" "${5}" "${6}" "${7}" "${2}"
}

function preamble { item "preamble.md" "the line before the first header" "${@}"; }
function two_chunks { item "two_chunks.md" "end of chunk A and beginning of chunk B" "${@}"; }
function code { item "code.md" "code block of chunk B" "${@}"; }
function tilde { item "tilde.md" "tilde code block of chunk C" "${@}"; }
function a_and_b { item "a_and_b.md" "whole chunk A and chunk B without its last empty line" "${@}"; }
function c_header { item "c_header.md" "first 3 lines of chunk C" "${@}"; }
function d { item "d.md" "whole chunk D" "${@}"; }

# ok <elements of the list>
function ok {
  printf '{"ok":true,"data":{"md_file":"%s","list":[%s],"tags":[],"errors":[]}}' "${MD}" "${1}"
}

# ---- tests

COMMAND="match '[\"preamble.md\"]'"
EXPECTED_STDOUT="$(ok "$(preamble 100 1 1 1 2)")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "text before the first header is a chunk (1-2), 1 of 2 lines = exactly 50% -> included"

COMMAND="match '[\"preamble.md\"]' ',\"min_section_coverage\":51'"
EXPECTED_STDOUT="$(ok "$(preamble 100 1 1 null null)")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "the same with min_section_coverage 51: 50% is not enough -> no section, match is still reported"

COMMAND="match '[\"two_chunks.md\"]'"
EXPECTED_STDOUT="$(ok "$(two_chunks 100 5 11 3 7)")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "match over two chunks: A covered in 60% (included), B in 40% (excluded) -> section 3-7"

COMMAND="match '[\"two_chunks.md\"]' ',\"min_section_coverage\":40'"
EXPECTED_STDOUT="$(ok "$(two_chunks 100 5 11 3 17)")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "the same with min_section_coverage 40: both chunks included -> section 3-17"

COMMAND="match '[\"two_chunks.md\"]' ',\"min_section_coverage\":61'"
EXPECTED_STDOUT="$(ok "$(two_chunks 100 5 11 null null)")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "the same with min_section_coverage 61: no chunk is covered enough -> no section"

COMMAND="match '[\"two_chunks.md\"]' ',\"min_section_coverage\":0'"
EXPECTED_STDOUT="$(ok "$(two_chunks 100 5 11 3 17)")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "the same with min_section_coverage 0: only chunks touched by the match (3-17), not the whole file"

COMMAND="match '[\"code.md\"]'"
EXPECTED_STDOUT="$(ok "$(code 100 13 16 null null)")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "'# not a header' inside of a code block doesn't start a chunk (it would give section 14-17)"

COMMAND="match '[\"code.md\"]' ',\"min_section_coverage\":40'"
EXPECTED_STDOUT="$(ok "$(code 100 13 16 8 17)")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "code block belongs to chunk B (8-17): 4 of 10 lines, visible with min_section_coverage 40"

COMMAND="match '[\"tilde.md\"]'"
EXPECTED_STDOUT="$(ok "$(tilde 100 24 27 null null)")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "three backticks inside of a block opened with four don't close it, so '## also not a header' is not a header (it would give 26-28)"

COMMAND="match '[\"tilde.md\"]' ',\"min_section_coverage\":30'"
EXPECTED_STDOUT="$(ok "$(tilde 100 24 27 18 28)")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "four backticks block belongs to chunk C (18-28): 4 of 11 lines, visible with min_section_coverage 30"

COMMAND="match '[\"a_and_b.md\"]'"
EXPECTED_STDOUT="$(ok "$(a_and_b 100 3 16 3 17)")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "match covering two chunks: section from the first line of the first to the last line of the last one"

COMMAND="match '[\"c_header.md\"]'"
EXPECTED_STDOUT="$(ok "$(c_header 100 18 20 null null)")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "'#not a header either' (no space after #) doesn't start a chunk (it would give section 18-21)"

COMMAND="match '[\"c_header.md\"]' ',\"min_section_coverage\":27'"
EXPECTED_STDOUT="$(ok "$(c_header 100 18 20 18 28)")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "border: 3 of 11 lines = 27.27%, with min_section_coverage 27 chunk C is included"

COMMAND="match '[\"c_header.md\"]' ',\"min_section_coverage\":28'"
EXPECTED_STDOUT="$(ok "$(c_header 100 18 20 null null)")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "border: 3 of 11 lines = 27.27%, with min_section_coverage 28 chunk C is excluded"

COMMAND="match '[\"d.md\"]' ',\"min_section_coverage\":100'"
EXPECTED_STDOUT="$(ok "$(d 100 29 31 29 31)")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "last chunk of the file ends at the last line, fully covered -> included also with min_section_coverage 100"
