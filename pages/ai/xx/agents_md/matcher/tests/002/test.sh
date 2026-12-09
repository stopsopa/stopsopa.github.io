#
# Test 002: not exact matches (Sellers on lines): value of similarity, found range, --min-similarity.
# Details: EXPLANATION.md
#
# usage (pwd doesn't matter):
#
#   /bin/bash pages/ai/xx/agents_md/matcher/tests/002/test.sh
#
#   # with explicit binary
#   MATCHER="/path/to/matcher" /bin/bash pages/ai/xx/agents_md/matcher/tests/002/test.sh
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

# snippet generated here: formatters (prettier) would remove the whitespace from the end of lines
# (printf --: without it the format starting with "-" is taken as an option of printf)
printf -- '---\ndescription: trailing whitespace\n---\nalways use double brackets  \nquote every variable\t\n' > "${_DIR}/out.trailing_whitespace.md"

source "${_ROOT}/bash/test.sh" "${0}"

COMMAND="cd \"${_DIR}\" && set -o pipefail && printf 'snippets/line_missing_in_md.md\n' | \"${MATCHER}\" AGENTS.md | tee out.line_missing_in_md.json"
EXPECTED_STDOUT='{"md_file":"AGENTS.md","list":[{"snippet":"snippets/line_missing_in_md.md","similarity":80,"similarity_start":5,"similarity_end":8,"md_section_start":3,"md_section_end":9}],"tags":[]}'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "snippet has 5 lines, md has only 4 of them: distance 1 of 5 -> 80"

COMMAND="cd \"${_DIR}\" && set -o pipefail && printf 'snippets/line_extra_in_md.md\n' | \"${MATCHER}\" AGENTS.md | tee out.line_extra_in_md.json"
EXPECTED_STDOUT='{"md_file":"AGENTS.md","list":[{"snippet":"snippets/line_extra_in_md.md","similarity":66,"similarity_start":5,"similarity_end":8,"md_section_start":3,"md_section_end":9}],"tags":[]}'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "md has one extra line inside of the snippet: distance 1 of 3 -> 66, the extra line is part of the range"

COMMAND="cd \"${_DIR}\" && set -o pipefail && printf 'snippets/line_changed.md\n' | \"${MATCHER}\" AGENTS.md | tee out.line_changed.json"
EXPECTED_STDOUT='{"md_file":"AGENTS.md","list":[{"snippet":"snippets/line_changed.md","similarity":98,"similarity_start":5,"similarity_end":7,"md_section_start":null,"md_section_end":null}],"tags":[]}'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "one character added in one line: 98. Match covers 3 of 7 lines of the chunk (42%) -> no section"

COMMAND="cd \"${_DIR}\" && set -o pipefail && printf 'snippets/line_changed.md\n' | \"${MATCHER}\" --min-section-coverage 40 AGENTS.md | tee out.line_changed_coverage_40.json"
EXPECTED_STDOUT='{"md_file":"AGENTS.md","list":[{"snippet":"snippets/line_changed.md","similarity":98,"similarity_start":5,"similarity_end":7,"md_section_start":3,"md_section_end":9}],"tags":[]}'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "the same with --min-section-coverage 40: 42% is enough -> section 3-9"

COMMAND="cd \"${_DIR}\" && set -o pipefail && printf 'out.trailing_whitespace.md\n' | \"${MATCHER}\" AGENTS.md | tee out.trailing_whitespace.json"
EXPECTED_STDOUT='{"md_file":"AGENTS.md","list":[{"snippet":"out.trailing_whitespace.md","similarity":99,"similarity_start":5,"similarity_end":6,"md_section_start":null,"md_section_end":null}],"tags":[]}'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "difference only in whitespace at the end of lines: 99, because 100 is only for the exact substring"

COMMAND="cd \"${_DIR}\" && set -o pipefail && printf 'snippets/not_there.md\n' | \"${MATCHER}\" AGENTS.md | tee out.not_there.json"
EXPECTED_STDOUT='{"md_file":"AGENTS.md","list":[{"snippet":"snippets/not_there.md","similarity":0,"similarity_start":null,"similarity_end":null,"md_section_start":null,"md_section_end":null}],"tags":[]}'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "snippet which is not in the md file at all: 0 and no positions, exit code still 0"

COMMAND="cd \"${_DIR}\" && set -o pipefail && printf 'snippets/not_there.md\n' | \"${MATCHER}\" --min-similarity 0 AGENTS.md | tee out.not_there_min_0.json"
EXPECTED_STDOUT='{"md_file":"AGENTS.md","list":[{"snippet":"snippets/not_there.md","similarity":0,"similarity_start":null,"similarity_end":null,"md_section_start":null,"md_section_end":null}],"tags":[]}'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "the same with --min-similarity 0: still no positions, no line of the md file was matched"

COMMAND="cd \"${_DIR}\" && set -o pipefail && printf 'snippets/one_of_four.md\n' | \"${MATCHER}\" AGENTS.md | tee out.one_of_four.json"
EXPECTED_STDOUT='{"md_file":"AGENTS.md","list":[{"snippet":"snippets/one_of_four.md","similarity":25,"similarity_start":null,"similarity_end":null,"md_section_start":null,"md_section_end":null}],"tags":[]}'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "1 line of 4 is in the md file: 25 is below default --min-similarity 50 -> similarity stays, positions are null"

COMMAND="cd \"${_DIR}\" && set -o pipefail && printf 'snippets/one_of_four.md\n' | \"${MATCHER}\" --min-similarity 25 AGENTS.md | tee out.one_of_four_min_25.json"
EXPECTED_STDOUT='{"md_file":"AGENTS.md","list":[{"snippet":"snippets/one_of_four.md","similarity":25,"similarity_start":5,"similarity_end":5,"md_section_start":null,"md_section_end":null}],"tags":[]}'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "the same with --min-similarity 25: found, range is only the one matching line"

COMMAND="cd \"${_DIR}\" && set -o pipefail && printf 'snippets/line_missing_in_md.md\n' | \"${MATCHER}\" --min-similarity 80 AGENTS.md | tee out.min_80.json"
EXPECTED_STDOUT='{"md_file":"AGENTS.md","list":[{"snippet":"snippets/line_missing_in_md.md","similarity":80,"similarity_start":5,"similarity_end":8,"md_section_start":3,"md_section_end":9}],"tags":[]}'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "border: similarity 80 with --min-similarity 80 is found"

COMMAND="cd \"${_DIR}\" && set -o pipefail && printf 'snippets/line_missing_in_md.md\n' | \"${MATCHER}\" --min-similarity 81 AGENTS.md | tee out.min_81.json"
EXPECTED_STDOUT='{"md_file":"AGENTS.md","list":[{"snippet":"snippets/line_missing_in_md.md","similarity":80,"similarity_start":null,"similarity_end":null,"md_section_start":null,"md_section_end":null}],"tags":[]}'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "border: similarity 80 with --min-similarity 81 is not found"

COMMAND="cd \"${_DIR}\" && set -o pipefail && printf 'snippets/line_changed.md\nsnippets/not_there.md\nsnippets/line_missing_in_md.md\n' | \"${MATCHER}\" AGENTS.md | tee out.all.json"
EXPECTED_STDOUT='{"md_file":"AGENTS.md","list":[{"snippet":"snippets/line_changed.md","similarity":98,"similarity_start":5,"similarity_end":7,"md_section_start":null,"md_section_end":null},{"snippet":"snippets/not_there.md","similarity":0,"similarity_start":null,"similarity_end":null,"md_section_start":null,"md_section_end":null},{"snippet":"snippets/line_missing_in_md.md","similarity":80,"similarity_start":5,"similarity_end":8,"md_section_start":3,"md_section_end":9}],"tags":[]}'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "found and not found snippets in one call: every snippet judged separately"
