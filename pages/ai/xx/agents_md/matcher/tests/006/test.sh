#
# Test 006: --search - ranking of snippets against a query (description, body, tags, dir, priority)
# and errors of the query. Details: EXPLANATION.md
#
# usage (pwd doesn't matter):
#
#   /bin/bash pages/ai/xx/agents_md/matcher/tests/006/test.sh
#
#   # with explicit binary
#   MATCHER="/path/to/matcher" /bin/bash pages/ai/xx/agents_md/matcher/tests/006/test.sh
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

# "snippet" in the output is relative to this directory: "css/nesting.md"
export AGENTS_MD_SNIPPETS_DIR="${_DIR}/snippets"

source "${_ROOT}/bash/test.sh" "${0}"

# ---- builders of the expected json, arguments: score, then scores of: description body tags dir

function scores {
  printf '"score":%s,"scores":{"description":%s,"body":%s,"tags":%s,"dir":%s}' "${1}" "${2}" "${3}" "${4}" "${5}"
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

# distinct tags of all snippets, printed with every result
TAGS='"tags":["config","css","node","typescript"]'

# list of snippets on stdin, as find gives it (order of the output can't depend on it)
FIND="cd \"${_DIR}\" && set -o pipefail && find snippets -type f -name '*.md'"

# ---- tags: counting

COMMAND="${FIND} | \"${MATCHER}\" --search <(printf '%s' '{\"tags\":[\"typescript\"]}') | tee out.tags_one.json"
EXPECTED_STDOUT="{\"list\":[$(strip 100 null null 100 null),$(tsconfig 100 null null 100 null)],${TAGS}}"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "tags, query through <(...): both snippets with the tag, the same score -> sorted by path, others dropped"

COMMAND="${FIND} | \"${MATCHER}\" --search <(printf '%s' '{\"tags\":[\"node\",\" TypeScript \",\"node\"]}') | tee out.tags_two.json"
EXPECTED_STDOUT="{\"list\":[$(strip 100 null null 100 null),$(tsconfig 50 null null 50 null)],${TAGS}}"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "tags: 2 of 2 -> 100, 1 of 2 -> 50. Case and spaces don't matter, repeated tag counts once"

# ---- dir: counting

COMMAND="${FIND} | \"${MATCHER}\" --search <(printf '%s' '{\"dir\":[\"node_js\",\"typescript\"]}') | tee out.dir.json"
EXPECTED_STDOUT="{\"list\":[$(strip 100 null null null 100),$(tsconfig 50 null null null 50)],${TAGS}}"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "dir: project/node_js/typescript/ has both segments -> 100, typescript/ only one -> 50"

COMMAND="${FIND} | \"${MATCHER}\" --search <(printf '%s' '{\"dir\":[\"node_js/typescript\"]}') | tee out.dir_slash.json"
EXPECTED_STDOUT="{\"list\":[$(strip 100 null null null 100),$(tsconfig 50 null null null 50)],${TAGS}}"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "dir: 'node_js/typescript' is the same as two segments"

COMMAND="${FIND} | \"${MATCHER}\" --search <(printf '%s' '{\"dir\":[\"strip.md\",\"bash.md\"]}') | tee out.dir_file.json"
EXPECTED_STDOUT="{\"list\":[],${TAGS}}"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "dir: name of the file is not a directory - nothing found, empty list is a valid result"

# ---- description and body: fuzzy

COMMAND="${FIND} | \"${MATCHER}\" --search <(printf '%s' '{\"description\":\"typescript\"}') | tee out.description.json"
EXPECTED_STDOUT="{\"list\":[$(strip 100 100 null null null),$(tsconfig 100 100 null null null)],${TAGS}}"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "description: exact word -> 100"

COMMAND="${FIND} | \"${MATCHER}\" --search <(printf '%s' '{\"description\":\"typscript nestin\"}') | tee out.description_fuzzy.json"
EXPECTED_STDOUT="{\"list\":[$(nesting 49 49 null null null),$(strip 45 45 null null null),$(tsconfig 45 45 null null null)],${TAGS}}"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "description fuzzy: 'nestin' is part of 'nesting' (97), typo 'typscript' (90), each is half of the query"

COMMAND="${FIND} | \"${MATCHER}\" --search <(printf '%s' '{\"description\":\"BASH\"}') | tee out.description_typo_key.json"
EXPECTED_STDOUT="{\"list\":[$(bash_md 100 100 null null null)],${TAGS}}"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "description: case doesn't matter, 'descripton' key in the snippet is read as description"

COMMAND="${FIND} | \"${MATCHER}\" --search <(printf '%s' '{\"body\":\"strict\"}') | tee out.body.json"
EXPECTED_STDOUT="{\"list\":[$(tsconfig 100 null 100 null null)],${TAGS}}"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "body: word present only in the body of one snippet"

# ---- priority

COMMAND="${FIND} | \"${MATCHER}\" --search <(printf '%s' '{\"tags\":[\"css\"],\"dir\":[\"typescript\"]}') | tee out.priority_default.json"
EXPECTED_STDOUT="{\"list\":[$(nesting 67 null null 100 0),$(strip 33 null null 0 100),$(tsconfig 33 null null 0 100)],${TAGS}}"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "no priority: default order, tags (weight 2) before dir (weight 1): (100*2 + 0*1) / 3 = 67"

COMMAND="${FIND} | \"${MATCHER}\" --search <(printf '%s' '{\"tags\":[\"css\"],\"dir\":[\"typescript\"],\"priority\":[\"dir\"]}') | tee out.priority_dir.json"
EXPECTED_STDOUT="{\"list\":[$(strip 67 null null 0 100),$(tsconfig 67 null null 0 100),$(nesting 33 null null 100 0)],${TAGS}}"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "priority [dir]: the same query, now dir weighs more - the order is reversed"

COMMAND="${FIND} | \"${MATCHER}\" --search query.json | tee out.file.json"
EXPECTED_STDOUT="{\"list\":[$(strip 100 null null 100 100),$(tsconfig 17 null null 50 0)],${TAGS}}"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "query from a regular file (formatted json), priority [dir, tags]: (0*2 + 50*1) / 3 = 17"

# ---- no criteria

COMMAND="${FIND} | \"${MATCHER}\" --search <(printf '%s' '{\"description\":\"  \",\"tags\":[],\"dir\":null,\"priority\":[\"body\"]}') | tee out.empty_query.json"
EXPECTED_STDOUT="{\"list\":[$(bash_md null null null null null),$(nesting null null null null null),$(strip null null null null null),$(tsconfig null null null null null)],${TAGS}}"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "nothing to search for (empty values): all snippets, score null, sorted by path"

COMMAND="cd \"${_DIR}\" && set -o pipefail && printf '' | \"${MATCHER}\" --search <(printf '%s' '{}') | tee out.empty_list.json"
EXPECTED_STDOUT='{"list":[],"tags":[]}'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "empty list on stdin is valid"

# ---- errors

COMMAND="${FIND} | \"${MATCHER}\" --search <(printf '%s' '{\"descriptoin\":\"x\",\"priority\":[\"tag\",\"dir\",\"dir\"],\"tags\":\"css\",\"dir\":[1]}')"
EXPECTED_STDOUT=""
EXPECTED_STDERR="matcher error: 5 problems found:
  search query: unknown key 'descriptoin' (allowed: description, body, tags, dir, priority)
  search query: 'priority' has unknown element 'tag' (allowed: description, body, tags, dir)
  search query: 'priority' has 'dir' more than once
  search query: 'tags' has to be an array of strings, got string
  search query: 'dir' has to be an array of strings, it has number inside"
EXPECTED_CODE="1"
test "wrong query: all problems listed (typo in a key, wrong priority, wrong types)"

COMMAND="${FIND} | \"${MATCHER}\" --search <(printf '%s' '{\"tags\":[')"
EXPECTED_STDOUT=""
EXPECTED_STDERR="matcher error: 1 problem found:
  search query: invalid json: unexpected end of json at character 10"
EXPECTED_CODE="1"
test "query is not a valid json"

COMMAND="${FIND} | \"${MATCHER}\" --search <(printf '%s' '[]')"
EXPECTED_STDOUT=""
EXPECTED_STDERR="matcher error: 1 problem found:
  search query: json has to be an object, got array"
EXPECTED_CODE="1"
test "query is a json, but not an object"

COMMAND="${FIND} | \"${MATCHER}\" --search out.not_existing.json"
EXPECTED_STDOUT=""
EXPECTED_STDERR="matcher error: 1 problem found:
  search query can't be read: out.not_existing.json (No such file or directory (os error 2))"
EXPECTED_CODE="1"
test "file with the query doesn't exist"

COMMAND="${FIND} | \"${MATCHER}\" --search"
EXPECTED_STDOUT=""
EXPECTED_STDERR="matcher error: 1 problem found:
  --search needs a path to the file with json of the query, got: nothing"
EXPECTED_CODE="1"
test "--search without the file"

COMMAND="${FIND} | \"${MATCHER}\" --search query.json AGENTS.md"
EXPECTED_STDOUT=""
EXPECTED_STDERR="matcher error: 1 problem found:
  --search and --tags don't take the md file, unexpected argument: AGENTS.md"
EXPECTED_CODE="1"
test "--search doesn't take the md file"

COMMAND="${FIND} | \"${MATCHER}\" --search query.json --tags"
EXPECTED_STDOUT=""
EXPECTED_STDERR="matcher error: 1 problem found:
  --search and --tags can't be used together"
EXPECTED_CODE="1"
test "--search together with --tags"
