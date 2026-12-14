#
# Test 010: cmd "projects_search" - fuzzy ranking of projects kept in memory against a query
# (name, project_dir, md_files, snippets, priority) and errors of the query. Details: EXPLANATION.md
#
# usage (pwd doesn't matter):
#
#   /bin/bash pages/ai/xx/agents_md/matcher/tests/010/test.sh
#
#   # with explicit binary
#   MATCHER="/path/to/matcher" /bin/bash pages/ai/xx/agents_md/matcher/tests/010/test.sh
#
# Env var MATCHER: path to the binary to test. Not defined -> request.sh takes it from path.sh
# (compiles when binary is missing).
#
# The matcher process is started by the first request (request.sh) on socket out.sock of this directory
# and stops itself 3 sec after the last one. Its log: out.sock.log
#
# Projects: json files of projects/ of this directory (AGENTS_MD_STORAGE/projects). The library of snippets is not
# needed by this cmd: an empty directory out.snippets is created only because matcher requires one.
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

# empty library of snippets (git doesn't keep empty directories, so it is made here)
mkdir -p "${_DIR}/out.snippets"

_SNIPPETS="${_DIR}/out.snippets"
_PROJECTS="${_DIR}/projects"
export AGENTS_MD_MATCHER_SOCKET="${_DIR}/out.sock"
export AGENTS_MD_MATCHER_LOCK="${_DIR}/out.sock.lock"
export AGENTS_MD_MATCHER_LOG="${_DIR}/out.sock.log"
_CONFIG="${_DIR}/../config.json"
export AGENTS_MD_MATCHER_KEEP_ALIVE_SEC="3"

# every AGENTS_MD_* env var is required by matcher and request.sh (../../../CHANGE_SNIPPET_CONTENT.md "Env vars").
# AGENTS_MD_WORKDIR: root of the repository - the working directory of the process (request.sh starts it there)
export AGENTS_MD_WORKDIR="$(cd "${_ROOT}/../../../../.." && pwd)"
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
  req "{\"cmd\":\"projects_search\",\"query\":${1}}"
}

# ---- builders of the expected json, arguments: score, then scores of: name project_dir md_files snippets

function scores {
  printf '"score":%s,"scores":{"name":%s,"project_dir":%s,"md_files":%s,"snippets":%s}' "${1}" "${2}" "${3}" "${4}" "${5}"
}

function play {
  printf '{"name":"github.com:stopsopa__play-app.git",%s,"project_dir":"STOPSOPA__play-app/STOPSOPA__play-app","md_files":[{"md_file":"AGENTS.md","snippets":["context/grug.md"]}],"error":null}' "$(scores "${@}")"
}

function web {
  printf '{"name":"github.com:stopsopa__web.git",%s,"project_dir":"SPECIAL_web/SPECIAL_web","md_files":[{"md_file":"AGENTS.md","snippets":["css/nesting.md"]},{"md_file":"CLAUDE.md","snippets":[]}],"error":null}' "$(scores "${@}")"
}

# invalid json file of a project: only its name can be searched
function broken {
  printf '{"name":"broken",%s,"project_dir":null,"md_files":[],"error":"project >broken< - invalid json file: '"'"'project_dir'"'"' is required"}' "$(scores "${@}")"
}

# empty library of snippets: no tags, no invalid snippets, at the end of every answer
TAIL='"tags":[],"errors":[]'

# ok <elements of the list>
function ok {
  printf '{"ok":true,"data":{"list":[%s],%s}}' "${1}" "${TAIL}"
}

# failure <message>
function failure {
  printf '{"ok":true,"data":{"error":"%s","status":400,%s}}' "${1}" "${TAIL}"
}

# ---- one criterion

COMMAND="search '{\"name\":\"app\"}'"
EXPECTED_STDOUT="$(ok "$(play 100 100 null null null),$(broken 0 0 null null null),$(web 0 0 null null null)")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "name: exact word -> 100, others stay in the list after it with score 0, sorted by name"

COMMAND="search '{\"name\":\"stopsopa web\"}'"
EXPECTED_STDOUT="$(ok "$(web 88 88 null null null),$(play 46 46 null null null),$(broken 0 0 null null null)")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "name fuzzy: both words are parts of 'stopsopa__web' (92, 85), only 'stopsopa' is a part of 'stopsopa__play' (91, 0)"

COMMAND="search '{\"project_dir\":\"SPECIAL\"}'"
EXPECTED_STDOUT="$(ok "$(web 93 null 93 null null),$(broken 0 null 0 null null),$(play 0 null 0 null null)")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "project_dir: part of 'special_web' (0.8 + 0.2 * 7/11), case doesn't matter. Invalid project has no directory: 0"

COMMAND="search '{\"md_files\":\"claude\"}'"
EXPECTED_STDOUT="$(ok "$(web 100 null null 100 null),$(broken 0 null null 0 null),$(play 0 null null 0 null)")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "md_files: the project with CLAUDE.md first"

COMMAND="search '{\"md_files\":\"cluade\"}'"
EXPECTED_STDOUT="$(ok "$(web 67 null null 67 null),$(broken 0 null null 0 null),$(play 0 null null 0 null)")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "md_files fuzzy: typo 'cluade' (levenshtein 2 of 6 -> 67)"

COMMAND="search '{\"snippets\":\"grug\"}'"
EXPECTED_STDOUT="$(ok "$(play 100 null null null 100),$(broken 0 null null null 0),$(web 0 null null null 0)")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "snippets: the project whose md file lists context/grug.md"

# ---- priority

COMMAND="search '{\"name\":\"app\",\"md_files\":\"claude\"}'"
EXPECTED_STDOUT="$(ok "$(play 67 100 null 0 null),$(web 33 0 null 100 null),$(broken 0 0 null 0 null)")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "no priority: default order, name (weight 2) before md_files (weight 1): (100*2 + 0*1) / 3 = 67"

COMMAND="search '{\"name\":\"app\",\"md_files\":\"claude\",\"priority\":[\"md_files\"]}'"
EXPECTED_STDOUT="$(ok "$(web 67 0 null 100 null),$(play 33 100 null 0 null),$(broken 0 0 null 0 null)")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "priority [md_files]: the same query, now md_files weighs more - the order is reversed"

# ---- no criteria

ALL="$(broken null null null null null),$(play null null null null null),$(web null null null null null)"

COMMAND="search '{\"name\":\"  \",\"snippets\":null,\"priority\":[\"snippets\"]}'"
EXPECTED_STDOUT="$(ok "${ALL}")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "nothing to search for (empty values): all projects, score null, sorted by name"

COMMAND="req '{\"cmd\":\"projects_search\"}'"
EXPECTED_STDOUT="$(ok "${ALL}")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "no 'query' at all is the same as an empty query"

# ---- errors

COMMAND="search '{\"nam\":\"x\",\"priority\":[\"dir\",\"name\",\"name\"],\"snippets\":[\"a\"]}'"
EXPECTED_STDOUT="$(failure "projects search query: unknown key 'nam' (allowed: name, project_dir, md_files, snippets, snippets_list, priority); projects search query: 'priority' has unknown element 'dir' (allowed: name, project_dir, md_files, snippets); projects search query: 'priority' has 'name' more than once; projects search query: 'snippets' has to be a string, got array")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "wrong query: all problems listed (typo in a key, wrong priority, wrong type)"

COMMAND="search '[]'"
EXPECTED_STDOUT="$(failure "projects search query: json has to be an object, got array")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "query is a json, but not an object"
