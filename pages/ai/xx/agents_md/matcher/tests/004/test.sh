#
# Test 004: errors: exit code 1, clear message on stderr, nothing on stdout. Details: EXPLANATION.md
#
# usage (pwd doesn't matter):
#
#   /bin/bash pages/ai/xx/agents_md/matcher/tests/004/test.sh
#
#   # with explicit binary
#   MATCHER="/path/to/matcher" /bin/bash pages/ai/xx/agents_md/matcher/tests/004/test.sh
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

# snippet generated here: formatters (prettier) would turn it into a really empty file
printf ' \n\t\n  \n' > "${_DIR}/out.whitespace.md"

source "${_ROOT}/bash/test.sh" "${0}"

# ---- snippets

COMMAND="cd \"${_DIR}\" && set -o pipefail && printf 'snippets/ok.md\nsnippets/missing.md\n' | \"${MATCHER}\" AGENTS.md | tee out.snippet_missing.json"
EXPECTED_STDOUT=""
EXPECTED_STDERR="matcher error: 1 problem found:
  snippet doesn't exist: snippets/missing.md"
EXPECTED_CODE="1"
test "one snippet doesn't exist: no result at all, also for the snippet which is fine"

COMMAND="cd \"${_DIR}\" && set -o pipefail && printf 'snippets/empty.md\n' | \"${MATCHER}\" AGENTS.md | tee out.snippet_empty.json"
EXPECTED_STDOUT=""
EXPECTED_STDERR="matcher error: 1 problem found:
  snippet is empty: snippets/empty.md"
EXPECTED_CODE="1"
test "snippet is an empty file (0 bytes)"

COMMAND="cd \"${_DIR}\" && set -o pipefail && printf 'out.whitespace.md\n' | \"${MATCHER}\" AGENTS.md | tee out.snippet_whitespace.json"
EXPECTED_STDOUT=""
EXPECTED_STDERR="matcher error: 1 problem found:
  snippet is empty: out.whitespace.md"
EXPECTED_CODE="1"
test "snippet with only spaces, tabs and new lines is empty too"

COMMAND="cd \"${_DIR}\" && set -o pipefail && printf 'snippets\n' | \"${MATCHER}\" AGENTS.md | tee out.snippet_directory.json"
EXPECTED_STDOUT=""
EXPECTED_STDERR="matcher error: 1 problem found:
  snippet is not a file: snippets"
EXPECTED_CODE="1"
test "path of a snippet is a directory"

COMMAND="cd \"${_DIR}\" && set -o pipefail && printf 'snippets/missing.md\nsnippets/ok.md\nsnippets/empty.md\nsnippets\n' | \"${MATCHER}\" AGENTS.md | tee out.snippet_many.json"
EXPECTED_STDOUT=""
EXPECTED_STDERR="matcher error: 3 problems found:
  snippet doesn't exist: snippets/missing.md
  snippet is empty: snippets/empty.md
  snippet is not a file: snippets"
EXPECTED_CODE="1"
test "three wrong snippets: all listed at once, in the order of stdin"

# ---- md file

COMMAND="cd \"${_DIR}\" && set -o pipefail && printf 'snippets/ok.md\n' | \"${MATCHER}\" MISSING.md | tee out.md_missing.json"
EXPECTED_STDOUT=""
EXPECTED_STDERR="matcher error: 1 problem found:
  md file doesn't exist: MISSING.md"
EXPECTED_CODE="1"
test "md file doesn't exist"

COMMAND="cd \"${_DIR}\" && set -o pipefail && printf 'snippets/ok.md\n' | \"${MATCHER}\" snippets/empty.md | tee out.md_empty.json"
EXPECTED_STDOUT=""
EXPECTED_STDERR="matcher error: 1 problem found:
  md file is empty: snippets/empty.md"
EXPECTED_CODE="1"
test "md file is empty"

COMMAND="cd \"${_DIR}\" && set -o pipefail && printf 'snippets/ok.md\n' | \"${MATCHER}\" snippets | tee out.md_directory.json"
EXPECTED_STDOUT=""
EXPECTED_STDERR="matcher error: 1 problem found:
  md file is not a file: snippets"
EXPECTED_CODE="1"
test "md file is a directory"

COMMAND="cd \"${_DIR}\" && set -o pipefail && printf 'snippets/missing.md\n' | \"${MATCHER}\" MISSING.md | tee out.md_and_snippet.json"
EXPECTED_STDOUT=""
EXPECTED_STDERR="matcher error: 2 problems found:
  md file doesn't exist: MISSING.md
  snippet doesn't exist: snippets/missing.md"
EXPECTED_CODE="1"
test "wrong md file and wrong snippet: both listed"

# ---- arguments

COMMAND="cd \"${_DIR}\" && set -o pipefail && printf 'snippets/ok.md\n' | \"${MATCHER}\" | tee out.no_argument.json"
EXPECTED_STDOUT=""
EXPECTED_STDERR="matcher error: 1 problem found:
  expected exactly one argument (path to the md file), got 0"
EXPECTED_CODE="1"
test "no md file given"

COMMAND="cd \"${_DIR}\" && set -o pipefail && printf 'snippets/ok.md\n' | \"${MATCHER}\" AGENTS.md AGENTS.md | tee out.two_arguments.json"
EXPECTED_STDOUT=""
EXPECTED_STDERR="matcher error: 1 problem found:
  expected exactly one argument (path to the md file), got 2"
EXPECTED_CODE="1"
test "two md files given"

COMMAND="cd \"${_DIR}\" && set -o pipefail && printf 'snippets/ok.md\n' | \"${MATCHER}\" --foo AGENTS.md | tee out.unknown_option.json"
EXPECTED_STDOUT=""
EXPECTED_STDERR="matcher error: 1 problem found:
  unknown option: --foo"
EXPECTED_CODE="1"
test "unknown option"

COMMAND="cd \"${_DIR}\" && set -o pipefail && printf 'snippets/ok.md\n' | \"${MATCHER}\" AGENTS.md --min-similarity abc | tee out.min_similarity_abc.json"
EXPECTED_STDOUT=""
EXPECTED_STDERR="matcher error: 1 problem found:
  --min-similarity needs an integer 0-100, got: abc"
EXPECTED_CODE="1"
test "--min-similarity is not a number"

COMMAND="cd \"${_DIR}\" && set -o pipefail && printf 'snippets/ok.md\n' | \"${MATCHER}\" AGENTS.md --min-similarity 101 | tee out.min_similarity_101.json"
EXPECTED_STDOUT=""
EXPECTED_STDERR="matcher error: 1 problem found:
  --min-similarity needs an integer 0-100, got: 101"
EXPECTED_CODE="1"
test "--min-similarity over 100"

COMMAND="cd \"${_DIR}\" && set -o pipefail && printf 'snippets/ok.md\n' | \"${MATCHER}\" AGENTS.md --min-section-coverage -1 | tee out.min_section_coverage_negative.json"
EXPECTED_STDOUT=""
EXPECTED_STDERR="matcher error: 1 problem found:
  --min-section-coverage needs an integer 0-100, got: -1"
EXPECTED_CODE="1"
test "--min-section-coverage below 0"

COMMAND="cd \"${_DIR}\" && set -o pipefail && printf 'snippets/ok.md\n' | \"${MATCHER}\" AGENTS.md --min-section-coverage | tee out.min_section_coverage_no_value.json"
EXPECTED_STDOUT=""
EXPECTED_STDERR="matcher error: 1 problem found:
  --min-section-coverage needs an integer 0-100, got: nothing"
EXPECTED_CODE="1"
test "--min-section-coverage without a value"

# ---- sanity: the same fixed files without any problem

COMMAND="cd \"${_DIR}\" && set -o pipefail && printf 'snippets/ok.md\n' | \"${MATCHER}\" AGENTS.md | tee out.ok.json"
EXPECTED_STDOUT='{"md_file":"AGENTS.md","list":[{"snippet":"snippets/ok.md","similarity":100,"similarity_start":3,"similarity_end":3,"md_section_start":null,"md_section_end":null}],"tags":[]}'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "sanity check: the valid files of this directory give a result and exit code 0"
