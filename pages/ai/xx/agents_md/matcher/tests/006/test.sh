#
# Test 006: cmd "search" - ranking of snippets against a query (description, body, tags, dir, priority)
# and errors of the query. Details: EXPLANATION.md
#
# usage (pwd doesn't matter):
#
#   /bin/bash pages/ai/xx/agents_md/matcher/tests/006/test.sh
#
#   # with explicit binary
#   MATCHER="/path/to/matcher" /bin/bash pages/ai/xx/agents_md/matcher/tests/006/test.sh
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

# "snippet" in the answer is relative to this directory: "css/nesting.md"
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

source "${_ROOT}/bash/test.sh" "${0}"

# ---- helpers (COMMAND is executed by eval in a subshell, so functions of this script are available in it)

# req <json of the request>
function req {
  printf '%s' "${1}" | /bin/bash "${_ROOT}/request.sh"
}

# search <json of the query>
function search {
  req "{\"cmd\":\"search\",\"query\":${1}}"
}

# ---- builders of the expected json, arguments: score, then scores of: description body tags dir [path, default null]

function scores {
  printf '"score":%s,"scores":{"description":%s,"body":%s,"tags":%s,"dir":%s,"path":%s},"projects":0' "${1}" "${2}" "${3}" "${4}" "${5}" "${6:-null}"
}

function strip {
  printf '{"snippet":"project/node_js/typescript/strip.md",%s,"description":"Node type stripping for typescript","created":"2025-06-10 12:50:40","tags":["node","typescript"]}' "$(scores "${@}")"
}

function tsconfig {
  printf '{"snippet":"typescript/tsconfig.md",%s,"description":"tsconfig rules for typescript projects","created":"2025-06-11 08:00:00","tags":["typescript","config"]}' "$(scores "${@}")"
}

function nesting {
  printf '{"snippet":"css/nesting.md",%s,"description":"Use native css nesting","created":null,"tags":["css"]}' "$(scores "${@}")"
}

function bash_md {
  printf '{"snippet":"bash.md",%s,"description":"Bash scripting rules","created":null,"tags":[]}' "$(scores "${@}")"
}

# distinct tags of all snippets + no invalid snippets, at the end of every answer
TAIL='"tags":["config","css","node","typescript"],"errors":[]'

# ok <elements of the list>
function ok {
  printf '{"ok":true,"data":{"list":[%s],%s}}' "${1}" "${TAIL}"
}

# failure <message>
function failure {
  printf '{"ok":true,"data":{"error":"%s","status":400,%s}}' "${1}" "${TAIL}"
}

# ---- tags: counting

COMMAND="search '{\"tags\":[\"typescript\"]}'"
EXPECTED_STDOUT="$(ok "$(strip 100 null null 100 null),$(tsconfig 100 null null 100 null),$(bash_md 0 null null 0 null),$(nesting 0 null null 0 null)")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "tags: both snippets with the tag, the same score -> sorted by path, others stay in the list after them with score 0"

COMMAND="search '{\"tags\":[\"node\",\" TypeScript \",\"node\"]}'"
EXPECTED_STDOUT="$(ok "$(strip 100 null null 100 null),$(tsconfig 50 null null 50 null),$(bash_md 0 null null 0 null),$(nesting 0 null null 0 null)")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "tags: 2 of 2 -> 100, 1 of 2 -> 50. Case and spaces don't matter, repeated tag counts once"

# ---- dir: counting

COMMAND="search '{\"dir\":[\"node_js\",\"typescript\"]}'"
EXPECTED_STDOUT="$(ok "$(strip 100 null null null 100),$(tsconfig 50 null null null 50),$(bash_md 0 null null null 0),$(nesting 0 null null null 0)")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "dir: project/node_js/typescript/ has both segments -> 100, typescript/ only one -> 50"

COMMAND="search '{\"dir\":[\"node_js/typescript\"]}'"
EXPECTED_STDOUT="$(ok "$(strip 100 null null null 100),$(tsconfig 50 null null null 50),$(bash_md 0 null null null 0),$(nesting 0 null null null 0)")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "dir: 'node_js/typescript' is the same as two segments"

COMMAND="search '{\"dir\":[\"strip.md\",\"bash.md\"]}'"
EXPECTED_STDOUT="$(ok "$(bash_md 0 null null null 0),$(nesting 0 null null null 0),$(strip 0 null null null 0),$(tsconfig 0 null null null 0)")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "dir: name of the file is not a directory - nothing found: all snippets with score 0, sorted by path"

# ---- description and body: fuzzy

COMMAND="search '{\"description\":\"typescript\"}'"
EXPECTED_STDOUT="$(ok "$(strip 100 100 null null null),$(tsconfig 100 100 null null null),$(bash_md 0 0 null null null),$(nesting 0 0 null null null)")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "description: exact word -> 100"

COMMAND="search '{\"description\":\"typscript nestin\"}'"
EXPECTED_STDOUT="$(ok "$(nesting 49 49 null null null),$(strip 45 45 null null null),$(tsconfig 45 45 null null null),$(bash_md 0 0 null null null)")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "description fuzzy: 'nestin' is part of 'nesting' (97), typo 'typscript' (90), each is half of the query"

COMMAND="search '{\"description\":\"BASH\"}'"
EXPECTED_STDOUT="$(ok "$(bash_md 100 100 null null null),$(nesting 0 0 null null null),$(strip 0 0 null null null),$(tsconfig 0 0 null null null)")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "description: case doesn't matter, 'descripton' key in the snippet is read as description"

COMMAND="search '{\"description\":\"noxx\"}'"
EXPECTED_STDOUT="$(ok "$(bash_md 0 0 null null null),$(nesting 0 0 null null null),$(strip 0 0 null null null),$(tsconfig 0 0 null null null)")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "description: 'noxx' vs 'node' - 2 of 4 letters differ (0.5) reaches the limit: different words, not a typo"

COMMAND="search '{\"body\":\"strict\"}'"
EXPECTED_STDOUT="$(ok "$(tsconfig 100 null 100 null null),$(bash_md 0 null 0 null null),$(nesting 0 null 0 null null),$(strip 0 null 0 null null)")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "body: word present only in the body of one snippet - that one first, the rest with score 0"

# ---- path: fuzzy, against the whole path (directories + file name)

COMMAND="search '{\"path\":\"nesting.md\"}'"
EXPECTED_STDOUT="$(ok "$(nesting 100 null null null null 100),$(bash_md 50 null null null null 50),$(strip 50 null null null null 50),$(tsconfig 50 null null null null 50)")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "path: file name is part of the path - 'nesting' and 'md' -> 100, only 'md' -> 50"

COMMAND="search '{\"path\":\"css/nest\"}'"
EXPECTED_STDOUT="$(ok "$(nesting 96 null null null null 96),$(bash_md 0 null null null null 0),$(strip 0 null null null null 0),$(tsconfig 0 null null null null 0)")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "path: directory + part of the file name ('nest' in 'nesting': 91) -> (100 + 91) / 2 = 96"

COMMAND="search '{\"path\":\"t\"}'"
EXPECTED_STDOUT="$(ok "$(strip 100 null null null null 100),$(tsconfig 97 null null null null 97),$(nesting 83 null null null null 83),$(bash_md 0 null null null null 0)")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "path: every occurrence counts - 't' in project, typescript, strip (100) is above 't' in typescript, tsconfig (97) and in nesting only (83)"

# ---- priority

COMMAND="search '{\"tags\":[\"css\"],\"dir\":[\"typescript\"]}'"
EXPECTED_STDOUT="$(ok "$(nesting 67 null null 100 0),$(strip 33 null null 0 100),$(tsconfig 33 null null 0 100),$(bash_md 0 null null 0 0)")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "no priority: default order, tags (weight 2) before dir (weight 1): (100*2 + 0*1) / 3 = 67"

COMMAND="search '{\"tags\":[\"css\"],\"dir\":[\"typescript\"],\"priority\":[\"dir\"]}'"
EXPECTED_STDOUT="$(ok "$(strip 67 null null 0 100),$(tsconfig 67 null null 0 100),$(nesting 33 null null 100 0),$(bash_md 0 null null 0 0)")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "priority [dir]: the same query, now dir weighs more - the order is reversed"

COMMAND="search \"\$(cat '${_DIR}/query.json')\""
EXPECTED_STDOUT="$(ok "$(strip 100 null null 100 100),$(tsconfig 17 null null 50 0),$(bash_md 0 null null 0 0),$(nesting 0 null null 0 0)")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "query from a file with formatted json (new lines are removed by the bridge), priority [dir, tags]: (0*2 + 50*1) / 3 = 17"

# ---- no criteria

ALL="$(bash_md null null null null null),$(nesting null null null null null),$(strip null null null null null),$(tsconfig null null null null null)"

COMMAND="search '{\"description\":\"  \",\"tags\":[],\"dir\":null,\"priority\":[\"body\"]}'"
EXPECTED_STDOUT="$(ok "${ALL}")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "nothing to search for (empty values): all snippets, score null, sorted by path"

COMMAND="req '{\"cmd\":\"search\"}'"
EXPECTED_STDOUT="$(ok "${ALL}")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "no 'query' at all is the same as an empty query"

# ---- errors

COMMAND="search '{\"descriptoin\":\"x\",\"priority\":[\"tag\",\"dir\",\"dir\"],\"tags\":\"css\",\"dir\":[1]}'"
EXPECTED_STDOUT="$(failure "search query: unknown key 'descriptoin' (allowed: description, body, tags, dir, path, priority); search query: 'priority' has unknown element 'tag' (allowed: description, body, tags, dir, path); search query: 'priority' has 'dir' more than once; search query: 'tags' has to be an array of strings, got string; search query: 'dir' has to be an array of strings, it has number inside")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "wrong query: all problems listed (typo in a key, wrong priority, wrong types)"

COMMAND="search '[]'"
EXPECTED_STDOUT="$(failure "search query: json has to be an object, got array")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "query is a json, but not an object"

COMMAND="search '{\"tags\":['"
EXPECTED_STDOUT='{"ok":false,"error":"invalid json"}'
EXPECTED_STDERR=""
EXPECTED_CODE="1"
test "query is not a valid json: the whole request is not a valid json"
