#
# Test 005: metadata section of a snippet (text + line of 3 or more dashes before the body): valid forms and errors.
# Details: EXPLANATION.md
#
# usage (pwd doesn't matter):
#
#   /bin/bash pages/ai/xx/agents_md/matcher/tests/005/test.sh
#
#   # with explicit binary
#   MATCHER="/path/to/matcher" /bin/bash pages/ai/xx/agents_md/matcher/tests/005/test.sh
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

# snippets generated here: formatters (prettier) would rewrite these forms of the metadata section
# (printf --: without it the format starting with "-" is taken as an option of printf)

# valid
printf -- 'description: no leading separator\ncreated: 2025-06-10 12:50:40\n---\n\nfirst rule\nsecond rule\n' > "${_DIR}/out.without_opening.md"
printf -- '-----\ndescription: long separators\n----------\nfirst rule\n' > "${_DIR}/out.long_dashes.md"
printf -- '\n  \n---\ndescription: empty lines first\n---\nfirst rule\n' > "${_DIR}/out.blank_before_opening.md"
printf -- '  ---  \ndescription: spaces around dashes\n ---\t\nfirst rule\n' > "${_DIR}/out.spaces_around_dashes.md"
printf -- '---\ndescription: dashes also in the body\n---\nsecond rule\n\n---\n\nthird rule\n' > "${_DIR}/out.dashes_in_body.md"
printf -- '---\nfirst rule\n---\nthird rule\n' > "${_DIR}/out.metadata_is_not_searched.md"

# not valid
printf -- 'first rule\nsecond rule\n' > "${_DIR}/out.no_separator.md"
printf -- 'description: two dashes\n--\nfirst rule\n' > "${_DIR}/out.two_dashes.md"
printf -- 'description: dashes with text\n--- x\nfirst rule\n' > "${_DIR}/out.dashes_with_text.md"
printf -- '---\nfirst rule\n' > "${_DIR}/out.only_opening.md"
printf -- '---\n---\nfirst rule\n' > "${_DIR}/out.no_text_before.md"
printf -- '---\ndescription: no body\n---\n\n  \n' > "${_DIR}/out.no_body.md"

source "${_ROOT}/bash/test.sh" "${0}"

# ---- valid forms

COMMAND="cd \"${_DIR}\" && set -o pipefail && printf 'snippets/with_opening.md\n' | \"${MATCHER}\" AGENTS.md | tee out.with_opening.json"
EXPECTED_STDOUT='{"md_file":"AGENTS.md","list":[{"snippet":"snippets/with_opening.md","similarity":100,"similarity_start":3,"similarity_end":4,"md_section_start":null,"md_section_end":null}],"tags":[]}'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "metadata between two separators: only the body is searched for, exact match in lines 3-4"

COMMAND="cd \"${_DIR}\" && set -o pipefail && printf 'out.without_opening.md\n' | \"${MATCHER}\" AGENTS.md | tee out.without_opening.json"
EXPECTED_STDOUT='{"md_file":"AGENTS.md","list":[{"snippet":"out.without_opening.md","similarity":100,"similarity_start":3,"similarity_end":4,"md_section_start":null,"md_section_end":null}],"tags":[]}'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "no leading separator: metadata text and one separator is enough"

COMMAND="cd \"${_DIR}\" && set -o pipefail && printf 'out.long_dashes.md\n' | \"${MATCHER}\" AGENTS.md | tee out.long_dashes.json"
EXPECTED_STDOUT='{"md_file":"AGENTS.md","list":[{"snippet":"out.long_dashes.md","similarity":100,"similarity_start":3,"similarity_end":3,"md_section_start":null,"md_section_end":null}],"tags":[]}'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "separators longer than 3 dashes (5 and 10)"

COMMAND="cd \"${_DIR}\" && set -o pipefail && printf 'out.blank_before_opening.md\n' | \"${MATCHER}\" AGENTS.md | tee out.blank_before_opening.json"
EXPECTED_STDOUT='{"md_file":"AGENTS.md","list":[{"snippet":"out.blank_before_opening.md","similarity":100,"similarity_start":3,"similarity_end":3,"md_section_start":null,"md_section_end":null}],"tags":[]}'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "empty lines before the leading separator: it is still the leading one"

COMMAND="cd \"${_DIR}\" && set -o pipefail && printf 'out.spaces_around_dashes.md\n' | \"${MATCHER}\" AGENTS.md | tee out.spaces_around_dashes.json"
EXPECTED_STDOUT='{"md_file":"AGENTS.md","list":[{"snippet":"out.spaces_around_dashes.md","similarity":100,"similarity_start":3,"similarity_end":3,"md_section_start":null,"md_section_end":null}],"tags":[]}'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "spaces and tab around the dashes of a separator are ignored"

COMMAND="cd \"${_DIR}\" && set -o pipefail && printf 'out.dashes_in_body.md\n' | \"${MATCHER}\" AGENTS.md | tee out.dashes_in_body.json"
EXPECTED_STDOUT='{"md_file":"AGENTS.md","list":[{"snippet":"out.dashes_in_body.md","similarity":100,"similarity_start":4,"similarity_end":8,"md_section_start":1,"md_section_end":8}],"tags":[]}'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "dashes in the body are part of the body: only the first separator after the metadata cuts (match 4-8)"

COMMAND="cd \"${_DIR}\" && set -o pipefail && printf 'out.metadata_is_not_searched.md\n' | \"${MATCHER}\" AGENTS.md | tee out.metadata_is_not_searched.json"
EXPECTED_STDOUT='{"md_file":"AGENTS.md","list":[{"snippet":"out.metadata_is_not_searched.md","similarity":100,"similarity_start":8,"similarity_end":8,"md_section_start":null,"md_section_end":null}],"tags":[]}'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "metadata 'first rule' is in the md file in line 3, but only the body 'third rule' is searched for: line 8"

# ---- errors

COMMAND="cd \"${_DIR}\" && set -o pipefail && printf 'out.no_separator.md\n' | \"${MATCHER}\" AGENTS.md | tee out.no_separator.json"
EXPECTED_STDOUT=""
EXPECTED_STDERR="matcher error: 1 problem found:
  snippet has no metadata section (some text and then a line of 3 or more dashes is required before the body): out.no_separator.md"
EXPECTED_CODE="1"
test "snippet without any separator"

COMMAND="cd \"${_DIR}\" && set -o pipefail && printf 'out.two_dashes.md\n' | \"${MATCHER}\" AGENTS.md | tee out.two_dashes.json"
EXPECTED_STDOUT=""
EXPECTED_STDERR="matcher error: 1 problem found:
  snippet has no metadata section (some text and then a line of 3 or more dashes is required before the body): out.two_dashes.md"
EXPECTED_CODE="1"
test "two dashes are not a separator: 3 or more are required"

COMMAND="cd \"${_DIR}\" && set -o pipefail && printf 'out.dashes_with_text.md\n' | \"${MATCHER}\" AGENTS.md | tee out.dashes_with_text.json"
EXPECTED_STDOUT=""
EXPECTED_STDERR="matcher error: 1 problem found:
  snippet has no metadata section (some text and then a line of 3 or more dashes is required before the body): out.dashes_with_text.md"
EXPECTED_CODE="1"
test "line '--- x' is not a separator: only dashes are allowed in it"

COMMAND="cd \"${_DIR}\" && set -o pipefail && printf 'out.only_opening.md\n' | \"${MATCHER}\" AGENTS.md | tee out.only_opening.json"
EXPECTED_STDOUT=""
EXPECTED_STDERR="matcher error: 1 problem found:
  snippet has no metadata section (some text and then a line of 3 or more dashes is required before the body): out.only_opening.md"
EXPECTED_CODE="1"
test "only the leading separator: there is no text followed by a separator"

COMMAND="cd \"${_DIR}\" && set -o pipefail && printf 'out.no_text_before.md\n' | \"${MATCHER}\" AGENTS.md | tee out.no_text_before.json"
EXPECTED_STDOUT=""
EXPECTED_STDERR="matcher error: 1 problem found:
  snippet has no metadata section (some text and then a line of 3 or more dashes is required before the body): out.no_text_before.md"
EXPECTED_CODE="1"
test "two separators with nothing between them: metadata needs some text"

COMMAND="cd \"${_DIR}\" && set -o pipefail && printf 'out.no_body.md\n' | \"${MATCHER}\" AGENTS.md | tee out.no_body.json"
EXPECTED_STDOUT=""
EXPECTED_STDERR="matcher error: 1 problem found:
  snippet has no body after the metadata section: out.no_body.md"
EXPECTED_CODE="1"
test "metadata is fine but nothing follows it"

COMMAND="cd \"${_DIR}\" && set -o pipefail && printf 'out.no_separator.md\nsnippets/with_opening.md\nout.no_body.md\nout.two_dashes.md\n' | \"${MATCHER}\" AGENTS.md | tee out.many.json"
EXPECTED_STDOUT=""
EXPECTED_STDERR="matcher error: 3 problems found:
  snippet has no metadata section (some text and then a line of 3 or more dashes is required before the body): out.no_separator.md
  snippet has no body after the metadata section: out.no_body.md
  snippet has no metadata section (some text and then a line of 3 or more dashes is required before the body): out.two_dashes.md"
EXPECTED_CODE="1"
test "three wrong snippets and one valid: all problems listed at once, no result"
