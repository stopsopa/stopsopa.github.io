#
# Test 008: cmd "create", "get", "update" (also move), "delete" - files written by matcher and its state in memory
# (visible as "tags" of every answer and in search) always in sync. Details: EXPLANATION.md
#
# usage (pwd doesn't matter):
#
#   /bin/bash pages/ai/xx/agents_md/matcher/tests/008/test.sh
#
#   # with explicit binary
#   MATCHER="/path/to/matcher" /bin/bash pages/ai/xx/agents_md/matcher/tests/008/test.sh
#
# Env var MATCHER: path to the binary to test. Not defined -> request.sh takes it from path.sh
# (compiles when binary is missing).
#
# The matcher process is started by the first request (request.sh) on socket out.sock of this directory
# and stops itself 3 sec after the last one. Its log: out.sock.log
#
# Ephemeral files (gitignored in ../../.gitignore): out.* (out.snippets is the whole snippets dir of this test,
# out.projects the directory with json files of projects - written here, rewritten by matcher on a move)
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

# the library starts empty, everything in it is created through matcher
mkdir -p "${_DIR}/out.snippets"

# projects for "update with new_file": matcher has to replace the old path of the moved snippet in their "snippets"
mkdir -p "${_DIR}/out.projects"

# lists the snippet which will be moved, in two md files (in the second one also the new path: no duplicate after)
printf '%s' '{"project_dir":"/tmp/a","md_files":[{"md_file":"AGENTS.md","snippets":["first.md","dir/sub/one.md","last.md"]},{"md_file":"CLAUDE.md","snippets":["other/two.md","dir/sub/one.md"]},{"md_file":"EMPTY.md","snippets":[]}]}' > "${_DIR}/out.projects/github.com:a__lists.git.json"

# doesn't list it: the file has to stay byte for byte as it is (not reformatted)
printf '%s' '{"project_dir":"/tmp/b","md_files":[{"md_file":"AGENTS.md","snippets":["first.md"]}]}' > "${_DIR}/out.projects/github.com:b__other.git.json"

_SNIPPETS="${_DIR}/out.snippets"
_PROJECTS="${_DIR}/out.projects"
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

# ---- builders of the expected json

# failure <status> <message> <json of tags>
function failure {
  printf '{"ok":true,"data":{"error":"%s","status":%s,"tags":%s,"errors":[]}}' "${2}" "${1}" "${3}"
}

# ---- empty library

COMMAND="req '{\"cmd\":\"tags\"}'"
EXPECTED_STDOUT='{"ok":true,"data":{"tags":[],"errors":[]}}'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "empty snippets dir is valid"

# ---- create ("created" given only to have a fixed value in the test, normally it is generated)

ONE='"meta":{"description":"Rule: use css","created":"2025-01-02 03:04:05","tags":["css","node"],"relative_path":"dir/sub/one.md"},"body":"first line\nsecond line"'

COMMAND="req '{\"cmd\":\"create\",\"file\":\"dir/sub/one.md\",\"created\":\"2025-01-02 03:04:05\",\"meta\":{\"description\":\"Rule: use css\",\"tags\":[\"CSS\",\" node \",\"css\"]},\"body\":\"\\n\\nfirst line\\nsecond line\\n\\n\"}'"
EXPECTED_STDOUT="{\"ok\":true,\"data\":{${ONE},\"tags\":[\"css\",\"node\"],\"errors\":[]}}"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "create: missing directories are created, tags normalised, body without empty lines around, 'tags' of the answer already have the new ones"

COMMAND="cat '${_DIR}/out.snippets/dir/sub/one.md'"
EXPECTED_STDOUT='---
description: "Rule: use css"
created: 2025-01-02 03:04:05
tags: css, node
---

first line
second line'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "created file: leading separator, value with ': ' is quoted (valid yaml), tags in one line"

COMMAND="req '{\"cmd\":\"get\",\"file\":\"dir/sub/one.md\"}'"
EXPECTED_STDOUT="{\"ok\":true,\"data\":{${ONE},\"tags\":[\"css\",\"node\"],\"errors\":[]}}"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "get: the same form as the answer of create, quoted description is read back without quotes"

COMMAND="req '{\"cmd\":\"create\",\"file\":\"dir/sub/one.md\",\"meta\":{\"description\":\"again\"},\"body\":\"x\"}'"
EXPECTED_STDOUT="$(failure 409 "snippet already exists" '["css","node"]')"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "create: file already exists -> 409"

COMMAND="req '{\"cmd\":\"create\",\"file\":\"../x.md\",\"meta\":{\"description\":\"up\"},\"body\":\"x\"}'"
EXPECTED_STDOUT="$(failure 400 "'file' can't contain empty, '.' or '..' segments" '["css","node"]')"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "create: going up in directories is refused"

COMMAND="req '{\"cmd\":\"create\",\"file\":\"x.txt\",\"meta\":{\"description\":\"txt\"},\"body\":\"x\"}'"
EXPECTED_STDOUT="$(failure 400 "'file' has to end with .md" '["css","node"]')"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "create: only *.md"

COMMAND="req '{\"cmd\":\"create\",\"file\":\"x.md\",\"meta\":{},\"body\":\"x\"}'"
EXPECTED_STDOUT="$(failure 400 "'meta.description' is required" '["css","node"]')"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "create: description is mandatory"

COMMAND="req '{\"cmd\":\"create\",\"file\":\"x.md\",\"meta\":{\"description\":\"d\",\"tags\":[\"a,b\"]},\"body\":\"x\"}'"
EXPECTED_STDOUT="$(failure 400 "'meta.tags' - tag can't contain ',' or new line" '["css","node"]')"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "create: ',' in a tag is refused (it separates tags in the file)"

COMMAND="req '{\"cmd\":\"create\",\"file\":\"x.md\",\"meta\":{\"description\":\"d\"},\"body\":\"  \"}'"
EXPECTED_STDOUT="$(failure 400 "'body' is required" '["css","node"]')"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "create: body is mandatory"

# ---- update

COMMAND="req '{\"cmd\":\"update\",\"file\":\"dir/sub/one.md\",\"meta\":{\"description\":\"plain\"},\"body\":\"new body\"}'"
EXPECTED_STDOUT='{"ok":true,"data":{"meta":{"description":"plain","created":"2025-01-02 03:04:05","tags":["css","node"],"relative_path":"dir/sub/one.md"},"body":"new body","tags":["css","node"],"errors":[]}}'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "update in place: new description and body, 'created' kept, tags not sent -> tags of the file kept"

COMMAND="req '{\"cmd\":\"update\",\"file\":\"dir/sub/one.md\",\"new_file\":\"other/two.md\",\"meta\":{\"description\":\"plain\",\"tags\":[]},\"body\":\"new body\"}'"
EXPECTED_STDOUT='{"ok":true,"data":{"meta":{"description":"plain","created":"2025-01-02 03:04:05","tags":[],"relative_path":"other/two.md"},"body":"new body","projects":[{"name":"github.com:a__lists.git","error":null}],"tags":[],"errors":[]}}'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "update with new_file = move, tags [] removes them: 'tags' of the answer are empty at once, 'projects' which listed it"

COMMAND="cat '${_DIR}/out.projects/github.com:a__lists.git.json'"
EXPECTED_STDOUT='{
  "project_dir": "/tmp/a",
  "md_files": [
    {
      "md_file": "AGENTS.md",
      "snippets": [
        "first.md",
        "other/two.md",
        "last.md"
      ]
    },
    {
      "md_file": "CLAUDE.md",
      "snippets": [
        "other/two.md"
      ]
    },
    {
      "md_file": "EMPTY.md",
      "snippets": []
    }
  ]
}'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "after the move: json file of the project which listed the snippet has the new path (in place, no duplicate)"

COMMAND="cat '${_DIR}/out.projects/github.com:b__other.git.json'"
EXPECTED_STDOUT='{"project_dir":"/tmp/b","md_files":[{"md_file":"AGENTS.md","snippets":["first.md"]}]}'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "after the move: json file of a project which didn't list the snippet is not touched"

# all projects as matcher has them in memory, with their "snippets"
COMMAND="req '{\"cmd\":\"projects_search\",\"query\":{}}' | grep -o 'dir/sub/one.md\|other/two.md' | sort -u"
EXPECTED_STDOUT='other/two.md'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "after the move: memory of matcher has the new path in the project, the old one is gone (projects_search)"

COMMAND="cd '${_DIR}/out.snippets' && find . | sort"
EXPECTED_STDOUT='.
./other
./other/two.md'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "after the move: old file is gone together with directories left empty"

COMMAND="cat '${_DIR}/out.snippets/other/two.md'"
EXPECTED_STDOUT='---
description: plain
created: 2025-01-02 03:04:05
---

new body'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "moved file: no 'tags' line when there are no tags"

COMMAND="req '{\"cmd\":\"search\",\"query\":{}}'"
EXPECTED_STDOUT='{"ok":true,"data":{"list":[{"snippet":"other/two.md","score":null,"scores":{"description":null,"body":null,"tags":null,"dir":null,"path":null},"projects":0,"description":"plain","created":"2025-01-02 03:04:05","tags":[]}],"tags":[],"errors":[]}}'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "state in memory after the move: only the new path is known"

COMMAND="req '{\"cmd\":\"get\",\"file\":\"dir/sub/one.md\"}'"
EXPECTED_STDOUT="$(failure 404 "snippet not found" '[]')"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "get of the old path -> 404"

COMMAND="req '{\"cmd\":\"update\",\"file\":\"dir/sub/one.md\",\"meta\":{\"description\":\"d\"},\"body\":\"x\"}'"
EXPECTED_STDOUT="$(failure 404 "snippet not found" '[]')"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "update of a snippet which doesn't exist -> 404"

COMMAND="req '{\"cmd\":\"create\",\"file\":\"other/three.md\",\"created\":\"2025-01-02 03:04:05\",\"meta\":{\"description\":\"third\",\"tags\":[\"x\"]},\"body\":\"3\"}' > /dev/null; req '{\"cmd\":\"update\",\"file\":\"other/two.md\",\"new_file\":\"other/three.md\",\"meta\":{\"description\":\"plain\"},\"body\":\"new body\"}'"
EXPECTED_STDOUT="$(failure 409 "snippet already exists" '["x"]')"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "move to a path which is taken -> 409, nothing is changed"

# ---- delete

COMMAND="req '{\"cmd\":\"delete\",\"file\":\"other/three.md\"}'"
EXPECTED_STDOUT='{"ok":true,"data":{"deleted":"other/three.md","tags":[],"errors":[]}}'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "delete: tag of the deleted snippet is gone from 'tags' at once"

COMMAND="req '{\"cmd\":\"delete\",\"file\":\"other/two.md\"}' && cd '${_DIR}/out.snippets' && find . | sort"
EXPECTED_STDOUT='{"ok":true,"data":{"deleted":"other/two.md","tags":[],"errors":[]}}
.'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "delete of the last snippet of a directory: the directory is removed too, never the snippets dir itself"

COMMAND="req '{\"cmd\":\"delete\",\"file\":\"other/two.md\"}'"
EXPECTED_STDOUT="$(failure 404 "snippet not found" '[]')"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "delete again -> 404"
