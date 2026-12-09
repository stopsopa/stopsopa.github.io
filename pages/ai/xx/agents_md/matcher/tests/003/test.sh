#
# Test 003: chunks of the md file: md_section_start / md_section_end and --min-section-coverage.
# Details: EXPLANATION.md
#
# usage (pwd doesn't matter):
#
#   /bin/bash pages/ai/xx/agents_md/matcher/tests/003/test.sh
#
#   # with explicit binary
#   MATCHER="/path/to/matcher" /bin/bash pages/ai/xx/agents_md/matcher/tests/003/test.sh
#
# Env var MATCHER: path to the binary to test. Not defined -> taken from path.sh (compiles when binary is missing).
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

if [[ -z "${MATCHER}" ]]; then

  # path.sh prints path relative to pwd, absolute one is needed (tests "cd" to this directory)
  MATCHER="${_ROOT}/$(cd "${_ROOT}" && /bin/bash path.sh)"

  if [[ "${?}" != "0" ]]; then

    echo "${0} error: can't get path to the matcher binary, output of path.sh: >${MATCHER}<"

    exit 1
  fi
fi

# cleaning procedure: remove ephemeral files left by the previous run
rm -f "${_DIR}"/out.*

# snippets are given as paths relative to this directory ("snippets/css.md"), the same form is expected in the output
export AGENTS_MD_SNIPPETS_DIR="${_DIR}"

source "${_ROOT}/bash/test.sh" "${0}"

COMMAND="cd \"${_DIR}\" && set -o pipefail && printf 'snippets/preamble.md\n' | \"${MATCHER}\" AGENTS.md | tee out.preamble.json"
EXPECTED_STDOUT='{"md_file":"AGENTS.md","list":[{"snippet":"snippets/preamble.md","similarity":100,"similarity_start":1,"similarity_end":1,"md_section_start":1,"md_section_end":2}],"tags":[]}'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "text before the first header is a chunk (1-2), 1 of 2 lines = exactly 50% -> included"

COMMAND="cd \"${_DIR}\" && set -o pipefail && printf 'snippets/preamble.md\n' | \"${MATCHER}\" --min-section-coverage 51 AGENTS.md | tee out.preamble_51.json"
EXPECTED_STDOUT='{"md_file":"AGENTS.md","list":[{"snippet":"snippets/preamble.md","similarity":100,"similarity_start":1,"similarity_end":1,"md_section_start":null,"md_section_end":null}],"tags":[]}'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "the same with --min-section-coverage 51: 50% is not enough -> no section, match is still reported"

COMMAND="cd \"${_DIR}\" && set -o pipefail && printf 'snippets/two_chunks.md\n' | \"${MATCHER}\" AGENTS.md | tee out.two_chunks.json"
EXPECTED_STDOUT='{"md_file":"AGENTS.md","list":[{"snippet":"snippets/two_chunks.md","similarity":100,"similarity_start":5,"similarity_end":11,"md_section_start":3,"md_section_end":7}],"tags":[]}'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "match over two chunks: A covered in 60% (included), B in 40% (excluded) -> section 3-7"

COMMAND="cd \"${_DIR}\" && set -o pipefail && printf 'snippets/two_chunks.md\n' | \"${MATCHER}\" --min-section-coverage 40 AGENTS.md | tee out.two_chunks_40.json"
EXPECTED_STDOUT='{"md_file":"AGENTS.md","list":[{"snippet":"snippets/two_chunks.md","similarity":100,"similarity_start":5,"similarity_end":11,"md_section_start":3,"md_section_end":17}],"tags":[]}'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "the same with --min-section-coverage 40: both chunks included -> section 3-17"

COMMAND="cd \"${_DIR}\" && set -o pipefail && printf 'snippets/two_chunks.md\n' | \"${MATCHER}\" --min-section-coverage 61 AGENTS.md | tee out.two_chunks_61.json"
EXPECTED_STDOUT='{"md_file":"AGENTS.md","list":[{"snippet":"snippets/two_chunks.md","similarity":100,"similarity_start":5,"similarity_end":11,"md_section_start":null,"md_section_end":null}],"tags":[]}'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "the same with --min-section-coverage 61: no chunk is covered enough -> no section"

COMMAND="cd \"${_DIR}\" && set -o pipefail && printf 'snippets/two_chunks.md\n' | \"${MATCHER}\" --min-section-coverage 0 AGENTS.md | tee out.two_chunks_0.json"
EXPECTED_STDOUT='{"md_file":"AGENTS.md","list":[{"snippet":"snippets/two_chunks.md","similarity":100,"similarity_start":5,"similarity_end":11,"md_section_start":3,"md_section_end":17}],"tags":[]}'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "the same with --min-section-coverage 0: only chunks touched by the match (3-17), not the whole file"

COMMAND="cd \"${_DIR}\" && set -o pipefail && printf 'snippets/code.md\n' | \"${MATCHER}\" AGENTS.md | tee out.code.json"
EXPECTED_STDOUT='{"md_file":"AGENTS.md","list":[{"snippet":"snippets/code.md","similarity":100,"similarity_start":13,"similarity_end":16,"md_section_start":null,"md_section_end":null}],"tags":[]}'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "'# not a header' inside of a code block doesn't start a chunk (it would give section 14-17)"

COMMAND="cd \"${_DIR}\" && set -o pipefail && printf 'snippets/code.md\n' | \"${MATCHER}\" --min-section-coverage 40 AGENTS.md | tee out.code_40.json"
EXPECTED_STDOUT='{"md_file":"AGENTS.md","list":[{"snippet":"snippets/code.md","similarity":100,"similarity_start":13,"similarity_end":16,"md_section_start":8,"md_section_end":17}],"tags":[]}'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "code block belongs to chunk B (8-17): 4 of 10 lines, visible with --min-section-coverage 40"

COMMAND="cd \"${_DIR}\" && set -o pipefail && printf 'snippets/tilde.md\n' | \"${MATCHER}\" AGENTS.md | tee out.tilde.json"
EXPECTED_STDOUT='{"md_file":"AGENTS.md","list":[{"snippet":"snippets/tilde.md","similarity":100,"similarity_start":24,"similarity_end":27,"md_section_start":null,"md_section_end":null}],"tags":[]}'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "three backticks inside of ~~~ block don't close it, so '## also not a header' is not a header (it would give 26-28)"

COMMAND="cd \"${_DIR}\" && set -o pipefail && printf 'snippets/tilde.md\n' | \"${MATCHER}\" --min-section-coverage 30 AGENTS.md | tee out.tilde_30.json"
EXPECTED_STDOUT='{"md_file":"AGENTS.md","list":[{"snippet":"snippets/tilde.md","similarity":100,"similarity_start":24,"similarity_end":27,"md_section_start":18,"md_section_end":28}],"tags":[]}'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "~~~ block belongs to chunk C (18-28): 4 of 11 lines, visible with --min-section-coverage 30"

COMMAND="cd \"${_DIR}\" && set -o pipefail && printf 'snippets/a_and_b.md\n' | \"${MATCHER}\" AGENTS.md | tee out.a_and_b.json"
EXPECTED_STDOUT='{"md_file":"AGENTS.md","list":[{"snippet":"snippets/a_and_b.md","similarity":100,"similarity_start":3,"similarity_end":16,"md_section_start":3,"md_section_end":17}],"tags":[]}'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "match covering two chunks: section from the first line of the first to the last line of the last one"

COMMAND="cd \"${_DIR}\" && set -o pipefail && printf 'snippets/c_header.md\n' | \"${MATCHER}\" AGENTS.md | tee out.c_header.json"
EXPECTED_STDOUT='{"md_file":"AGENTS.md","list":[{"snippet":"snippets/c_header.md","similarity":100,"similarity_start":18,"similarity_end":20,"md_section_start":null,"md_section_end":null}],"tags":[]}'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "'#not a header either' (no space after #) doesn't start a chunk (it would give section 18-21)"

COMMAND="cd \"${_DIR}\" && set -o pipefail && printf 'snippets/c_header.md\n' | \"${MATCHER}\" --min-section-coverage 27 AGENTS.md | tee out.c_header_27.json"
EXPECTED_STDOUT='{"md_file":"AGENTS.md","list":[{"snippet":"snippets/c_header.md","similarity":100,"similarity_start":18,"similarity_end":20,"md_section_start":18,"md_section_end":28}],"tags":[]}'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "border: 3 of 11 lines = 27.27%, with --min-section-coverage 27 chunk C is included"

COMMAND="cd \"${_DIR}\" && set -o pipefail && printf 'snippets/c_header.md\n' | \"${MATCHER}\" --min-section-coverage 28 AGENTS.md | tee out.c_header_28.json"
EXPECTED_STDOUT='{"md_file":"AGENTS.md","list":[{"snippet":"snippets/c_header.md","similarity":100,"similarity_start":18,"similarity_end":20,"md_section_start":null,"md_section_end":null}],"tags":[]}'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "border: 3 of 11 lines = 27.27%, with --min-section-coverage 28 chunk C is excluded"

COMMAND="cd \"${_DIR}\" && set -o pipefail && printf 'snippets/d.md\n' | \"${MATCHER}\" --min-section-coverage 100 AGENTS.md | tee out.d_100.json"
EXPECTED_STDOUT='{"md_file":"AGENTS.md","list":[{"snippet":"snippets/d.md","similarity":100,"similarity_start":29,"similarity_end":31,"md_section_start":29,"md_section_end":31}],"tags":[]}'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "last chunk of the file ends at the last line, fully covered -> included also with --min-section-coverage 100"
