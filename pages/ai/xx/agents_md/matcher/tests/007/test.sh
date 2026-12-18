#
# Test 007: tags - "tags" line of the metadata section, cmd "tags" and "tags" at the end of every answer.
# Details: EXPLANATION.md
#
# usage (pwd doesn't matter):
#
#   /bin/bash pages/ai/xx/agents_md/matcher/tests/007/test.sh
#
#   # with explicit binary
#   MATCHER="/path/to/matcher" /bin/bash pages/ai/xx/agents_md/matcher/tests/007/test.sh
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

# "snippet" in the answer is relative to this directory: "group/b.md"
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

# AGENTS_MD_STORAGE: one data directory with a fixed layout, built from the paths above (../matcher_dir.sh)
source "${_DIR}/../matcher_dir.sh"
export AGENTS_MD_STORAGE="$(matcher_dir "${_DIR}/out.matcher_dir" "${_CONFIG}" "${_SNIPPETS}" "${_PROJECTS}" "${_REPORTS}")"

MD="${_DIR}/AGENTS.md"

source "${_ROOT}/bash/test.sh" "${0}"

# ---- helpers (COMMAND is executed by eval in a subshell, so functions of this script are available in it)

# req <json of the request>
function req {
  printf '%s' "${1}" | /bin/bash "${_ROOT}/request.sh"
}

# req + message of the yaml parser (in brackets, at the end of the only error) is cut off: it is not ours
function req_without_parser_message {
  req "${1}" | sed -E 's/(out\.invalid_yaml\.md) \(.*\)"\]/\1"]/'
}

# ---- builders of the expected json

TAGS='"tags":["alpha","beta","delta","epsilon","gamma","node.js","zeta"]'

NO_SCORE='"score":null,"scores":{"description":null,"body":null,"tags":null,"dir":null,"path":null},"projects":0'

# ---- tests

COMMAND="req '{\"cmd\":\"tags\"}'"
EXPECTED_STDOUT="{\"ok\":true,\"data\":{${TAGS},\"errors\":[]}}"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "cmd tags: distinct, sorted, lowercase tags of all snippets ('tag' key works too, empty elements ignored)"

COMMAND="req '{\"cmd\":\"search\",\"query\":{}}'"
EXPECTED_STDOUT="{\"ok\":true,\"data\":{\"list\":[{\"snippet\":\"a.md\",${NO_SCORE},\"description\":\"first\",\"created\":null,\"tags\":[\"beta\",\"alpha\"]},{\"snippet\":\"c.md\",${NO_SCORE},\"description\":\"third\",\"created\":null,\"tags\":[]},{\"snippet\":\"group/b.md\",${NO_SCORE},\"description\":\"second\",\"created\":null,\"tags\":[\"gamma\",\"alpha\"]},{\"snippet\":\"inline.md\",${NO_SCORE},\"description\":\"yaml inline list\",\"created\":null,\"tags\":[\"epsilon\",\"zeta\"]},{\"snippet\":\"yaml.md\",${NO_SCORE},\"description\":\"yaml list: quoted, with a colon\",\"created\":\"2025-06-10 12:50:40\",\"tags\":[\"delta\",\"node.js\"]}],${TAGS},\"errors\":[]}}"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "metadata is yaml: one line of tags, block and flow sequence, quoted value with a colon, comment. Tags of a snippet: lowercase, distinct, in the order of the file"

COMMAND="req '{\"cmd\":\"match\",\"file\":\"${MD}\",\"snippets\":[\"a.md\",\"group/b.md\"]}'"
EXPECTED_STDOUT="{\"ok\":true,\"data\":{\"md_file\":\"${MD}\",\"list\":[{\"snippet\":\"a.md\",\"similarity\":100,\"similarity_start\":3,\"similarity_end\":3,\"description\":\"first\",\"created\":null,\"tags\":[\"beta\",\"alpha\"]},{\"snippet\":\"group/b.md\",\"similarity\":0,\"similarity_start\":null,\"similarity_end\":null,\"description\":\"second\",\"created\":null,\"tags\":[\"gamma\",\"alpha\"]}],${TAGS},\"errors\":[]}}"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "matching: tags of every snippet in its element, top level 'tags' are tags of the whole library (not only of 'snippets')"

COMMAND="req '{\"cmd\":\"search\",\"query\":{\"tags\":[\"GAMMA\"]}}'"
# snippets without the tag: in the list too, after the found one, sorted by path
ZERO='"score":0,"scores":{"description":null,"body":null,"tags":0,"dir":null,"path":null},"projects":0'
EXPECTED_STDOUT="{\"ok\":true,\"data\":{\"list\":[{\"snippet\":\"group/b.md\",\"score\":100,\"scores\":{\"description\":null,\"body\":null,\"tags\":100,\"dir\":null,\"path\":null},\"projects\":0,\"description\":\"second\",\"created\":null,\"tags\":[\"gamma\",\"alpha\"]},{\"snippet\":\"a.md\",${ZERO},\"description\":\"first\",\"created\":null,\"tags\":[\"beta\",\"alpha\"]},{\"snippet\":\"c.md\",${ZERO},\"description\":\"third\",\"created\":null,\"tags\":[]},{\"snippet\":\"inline.md\",${ZERO},\"description\":\"yaml inline list\",\"created\":null,\"tags\":[\"epsilon\",\"zeta\"]},{\"snippet\":\"yaml.md\",${ZERO},\"description\":\"yaml list: quoted, with a colon\",\"created\":\"2025-06-10 12:50:40\",\"tags\":[\"delta\",\"node.js\"]}],${TAGS},\"errors\":[]}}"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "search: top level 'tags' are all tags, not only of the found snippets"

# generated here: formatters (prettier) refuse a file with broken front matter
printf -- '---\ndescription: broken: yaml\ntags: [a\n---\n\nbody\n' > "${_DIR}/snippets/out.invalid_yaml.md"

COMMAND="req_without_parser_message '{\"cmd\":\"sync\"}'"
EXPECTED_STDOUT="{\"ok\":true,\"data\":{${TAGS},\"errors\":[\"snippet has invalid yaml in the metadata section: out.invalid_yaml.md\"]}}"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "metadata which is not a valid yaml: snippet is skipped and reported in 'errors', tags of the others stay"
