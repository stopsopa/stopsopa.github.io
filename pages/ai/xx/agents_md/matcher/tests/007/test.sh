#
# Test 007: tags - "tags" line of the metadata section, --tags mode and "tags" in the output of matching.
# Details: EXPLANATION.md
#
# usage (pwd doesn't matter):
#
#   /bin/bash pages/ai/xx/agents_md/matcher/tests/007/test.sh
#
#   # with explicit binary
#   MATCHER="/path/to/matcher" /bin/bash pages/ai/xx/agents_md/matcher/tests/007/test.sh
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

# "snippet" in the output is relative to this directory: "group/b.md"
export AGENTS_MD_SNIPPETS_DIR="${_DIR}/snippets"

source "${_ROOT}/bash/test.sh" "${0}"

COMMAND="cd \"${_DIR}\" && set -o pipefail && find snippets -type f -name '*.md' | \"${MATCHER}\" --tags | tee out.tags.json"
EXPECTED_STDOUT='{"tags":["alpha","beta","delta","epsilon","gamma","node.js","zeta"]}'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "--tags: distinct, sorted, lowercase tags of all snippets ('tag' key works too, empty elements ignored)"

COMMAND="cd \"${_DIR}\" && set -o pipefail && printf 'snippets/yaml.md\nsnippets/inline.md\n' | \"${MATCHER}\" --search <(printf '%s' '{}') | tee out.yaml.json"
EXPECTED_STDOUT='{"list":[{"snippet":"inline.md","score":null,"scores":{"description":null,"body":null,"tags":null,"dir":null},"description":"yaml inline list","created":null,"tags":["epsilon","zeta"]},{"snippet":"yaml.md","score":null,"scores":{"description":null,"body":null,"tags":null,"dir":null},"description":"yaml list: quoted, with a colon","created":"2025-06-10 12:50:40","tags":["delta","node.js"]}],"tags":["delta","epsilon","node.js","zeta"]}'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "metadata is yaml: block and flow sequence of tags, quoted value with a colon, comment"

# generated here: formatters (prettier) refuse a file with broken front matter
printf -- '---\ndescription: broken: yaml\ntags: [a\n---\n\nbody\n' > "${_DIR}/out.invalid_yaml.md"

COMMAND="cd \"${_DIR}\" && printf 'snippets/a.md\nout.invalid_yaml.md\n' | AGENTS_MD_SNIPPETS_DIR=\"${_DIR}\" \"${MATCHER}\" --tags 2>&1 | sed -E 's/ \\(.*\\)$//'"
EXPECTED_STDOUT="matcher error: 1 problem found:
  snippet has invalid yaml in the metadata section: out.invalid_yaml.md"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "metadata which is not a valid yaml is an error (message of the yaml parser in brackets is cut off here)"

COMMAND="cd \"${_DIR}\" && set -o pipefail && printf 'snippets/c.md\n' | \"${MATCHER}\" --tags | tee out.no_tags.json"
EXPECTED_STDOUT='{"tags":[]}'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "--tags: only snippets from stdin are read - snippet without tags gives empty list"

COMMAND="cd \"${_DIR}\" && set -o pipefail && printf '' | \"${MATCHER}\" --tags | tee out.empty_list.json"
EXPECTED_STDOUT='{"tags":[]}'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "--tags: empty list on stdin is valid"

COMMAND="cd \"${_DIR}\" && set -o pipefail && printf 'snippets/a.md\nsnippets/group/b.md\n' | \"${MATCHER}\" AGENTS.md | tee out.match.json"
EXPECTED_STDOUT='{"md_file":"AGENTS.md","list":[{"snippet":"a.md","similarity":100,"similarity_start":3,"similarity_end":3,"md_section_start":null,"md_section_end":null},{"snippet":"group/b.md","similarity":0,"similarity_start":null,"similarity_end":null,"md_section_start":null,"md_section_end":null}],"tags":["alpha","beta","gamma"]}'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "matching: 'tags' of all snippets from stdin are printed next to 'list' (also of not found snippets)"

COMMAND="cd \"${_DIR}\" && set -o pipefail && find snippets -type f -name '*.md' | \"${MATCHER}\" --search <(printf '%s' '{\"tags\":[\"GAMMA\"]}') | tee out.search.json"
EXPECTED_STDOUT='{"list":[{"snippet":"group/b.md","score":100,"scores":{"description":null,"body":null,"tags":100,"dir":null},"description":"second","created":null,"tags":["gamma","alpha"]}],"tags":["alpha","beta","delta","epsilon","gamma","node.js","zeta"]}'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "search: tags of a snippet are lowercase, distinct, in the order of the file; top level 'tags' are all tags"

COMMAND="cd \"${_DIR}\" && find snippets -type f -name '*.md' | \"${MATCHER}\" --tags AGENTS.md"
EXPECTED_STDOUT=""
EXPECTED_STDERR="matcher error: 1 problem found:
  --search and --tags don't take the md file, unexpected argument: AGENTS.md"
EXPECTED_CODE="1"
test "--tags doesn't take the md file"

COMMAND="cd \"${_DIR}\" && printf 'snippets/a.md\nsnippets/missing.md\n' | \"${MATCHER}\" --tags"
EXPECTED_STDOUT=""
EXPECTED_STDERR="matcher error: 1 problem found:
  snippet doesn't exist: snippets/missing.md"
EXPECTED_CODE="1"
test "--tags: snippets are validated the same way as in matching"
