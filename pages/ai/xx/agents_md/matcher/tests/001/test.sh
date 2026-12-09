#
# Test 001: exact matches (similarity 100) and format of the output. Details: EXPLANATION.md
#
# usage (pwd doesn't matter):
#
#   /bin/bash pages/ai/xx/agents_md/matcher/tests/001/test.sh
#
#   # with explicit binary
#   MATCHER="/path/to/matcher" /bin/bash pages/ai/xx/agents_md/matcher/tests/001/test.sh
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

# snippets generated here: formatters (prettier) would remove what is special about them
# (printf --: without it the format starting with "-" is taken as an option of printf)
printf -- '---\ndescription: padded\n---\n\n\n## CSS\n\nuse only css\nuse nesting in css\n\n\n' > "${_DIR}/out.padded.md"
printf -- '---\r\ndescription: crlf\r\n---\r\n## CSS\r\n\r\nuse only css\r\n' > "${_DIR}/out.crlf.md"
printf -- '---\ndescription: no new line\n---\nuse only css' > "${_DIR}/out.no_new_line.md"

source "${_ROOT}/bash/test.sh" "${0}"

COMMAND="cd \"${_DIR}\" && set -o pipefail && printf 'snippets/css.md\n' | \"${MATCHER}\" AGENTS.md | tee out.css.json"
EXPECTED_STDOUT='{"md_file":"AGENTS.md","list":[{"snippet":"snippets/css.md","similarity":100,"similarity_start":5,"similarity_end":8,"md_section_start":5,"md_section_end":10}],"tags":[]}'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "exact snippet: lines 5-8, covers 66% of chunk CSS -> section 5-10"

COMMAND="cd \"${_DIR}\" && set -o pipefail && printf 'snippets/twice.md\n' | \"${MATCHER}\" AGENTS.md | tee out.twice.json"
EXPECTED_STDOUT='{"md_file":"AGENTS.md","list":[{"snippet":"snippets/twice.md","similarity":100,"similarity_start":9,"similarity_end":9,"md_section_start":null,"md_section_end":null}],"tags":[]}'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "text present in two places: first one wins (line 9, not 15), 1 of 6 lines of the chunk -> no section"

COMMAND="cd \"${_DIR}\" && set -o pipefail && printf 'snippets/part_of_line.md\n' | \"${MATCHER}\" AGENTS.md | tee out.part_of_line.json"
EXPECTED_STDOUT='{"md_file":"AGENTS.md","list":[{"snippet":"snippets/part_of_line.md","similarity":100,"similarity_start":8,"similarity_end":8,"md_section_start":null,"md_section_end":null}],"tags":[]}'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "substring from the middle of a line is an exact match too"

COMMAND="cd \"${_DIR}\" && set -o pipefail && printf 'snippets/mid_line.md\n' | \"${MATCHER}\" AGENTS.md | tee out.mid_line.json"
EXPECTED_STDOUT='{"md_file":"AGENTS.md","list":[{"snippet":"snippets/mid_line.md","similarity":100,"similarity_start":7,"similarity_end":8,"md_section_start":null,"md_section_end":null}],"tags":[]}'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "two lines snippet starting in the middle of line 7 and ending in the middle of line 8"

COMMAND="cd \"${_DIR}\" && set -o pipefail && printf 'snippets/whole.md\n' | \"${MATCHER}\" AGENTS.md | tee out.whole.json"
EXPECTED_STDOUT='{"md_file":"AGENTS.md","list":[{"snippet":"snippets/whole.md","similarity":100,"similarity_start":1,"similarity_end":15,"md_section_start":1,"md_section_end":15}],"tags":[]}'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "snippet = the whole md file: all three chunks selected"

COMMAND="cd \"${_DIR}\" && set -o pipefail && printf 'out.padded.md\n' | \"${MATCHER}\" AGENTS.md | tee out.padded.json"
EXPECTED_STDOUT='{"md_file":"AGENTS.md","list":[{"snippet":"out.padded.md","similarity":100,"similarity_start":5,"similarity_end":8,"md_section_start":5,"md_section_end":10}],"tags":[]}'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "empty lines at the beginning and at the end of the snippet are ignored"

COMMAND="cd \"${_DIR}\" && set -o pipefail && printf 'out.crlf.md\n' | \"${MATCHER}\" AGENTS.md | tee out.crlf.json"
EXPECTED_STDOUT='{"md_file":"AGENTS.md","list":[{"snippet":"out.crlf.md","similarity":100,"similarity_start":5,"similarity_end":7,"md_section_start":5,"md_section_end":10}],"tags":[]}'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "snippet with windows line endings, 3 of 6 lines of the chunk = exactly 50% -> chunk included"

COMMAND="cd \"${_DIR}\" && set -o pipefail && printf 'out.no_new_line.md\n' | \"${MATCHER}\" AGENTS.md | tee out.no_new_line.json"
EXPECTED_STDOUT='{"md_file":"AGENTS.md","list":[{"snippet":"out.no_new_line.md","similarity":100,"similarity_start":7,"similarity_end":7,"md_section_start":null,"md_section_end":null}],"tags":[]}'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "snippet without new line at the end"

COMMAND="cd \"${_DIR}\" && set -o pipefail && printf 'snippets/twice.md\nsnippets/css.md\nsnippets/twice.md\n' | \"${MATCHER}\" AGENTS.md | tee out.order.json"
EXPECTED_STDOUT='{"md_file":"AGENTS.md","list":[{"snippet":"snippets/twice.md","similarity":100,"similarity_start":9,"similarity_end":9,"md_section_start":null,"md_section_end":null},{"snippet":"snippets/css.md","similarity":100,"similarity_start":5,"similarity_end":8,"md_section_start":5,"md_section_end":10},{"snippet":"snippets/twice.md","similarity":100,"similarity_start":9,"similarity_end":9,"md_section_start":null,"md_section_end":null}],"tags":[]}'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "many snippets: list in the order of stdin, the same snippet given twice is reported twice"

COMMAND="cd \"${_DIR}\" && set -o pipefail && printf '' | \"${MATCHER}\" AGENTS.md | tee out.empty_list.json"
EXPECTED_STDOUT='{"md_file":"AGENTS.md","list":[],"tags":[]}'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "empty list on stdin is valid: empty list in the output"

COMMAND="cd \"${_DIR}\" && set -o pipefail && printf '\n   snippets/css.md   \n\n\n' | \"${MATCHER}\" AGENTS.md | tee out.spaces_in_list.json"
EXPECTED_STDOUT='{"md_file":"AGENTS.md","list":[{"snippet":"snippets/css.md","similarity":100,"similarity_start":5,"similarity_end":8,"md_section_start":5,"md_section_end":10}],"tags":[]}'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "empty lines on stdin are ignored, spaces around the path are trimmed"

COMMAND="cd \"${_DIR}\" && set -o pipefail && printf 'snippets/css.md\n' | \"${MATCHER}\" ./AGENTS.md --min-similarity 60 --min-section-coverage 60 | tee out.arguments.json"
EXPECTED_STDOUT='{"md_file":"./AGENTS.md","list":[{"snippet":"snippets/css.md","similarity":100,"similarity_start":5,"similarity_end":8,"md_section_start":5,"md_section_end":10}],"tags":[]}'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "md_file is printed exactly as given, options can stand after the path"
