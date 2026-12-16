#
# Test 013: cmd "project_delete" and "project_restore" - a deleted project keeps its json file with the lists of
# snippets ("deleted": true) and disappears from memory, restore brings it back. Details: EXPLANATION.md
#
# usage (pwd doesn't matter):
#
#   /bin/bash pages/ai/xx/agents_md/matcher/tests/013/test.sh
#
#   # with explicit binary
#   MATCHER="/path/to/matcher" /bin/bash pages/ai/xx/agents_md/matcher/tests/013/test.sh
#
# Env var MATCHER: path to the binary to test. Not defined -> request.sh takes it from path.sh
# (compiles when binary is missing).
#
# The matcher process is started by the first request (request.sh) on socket out.sock of this directory
# and stops itself 3 sec after the last one. Its log: out.sock.log
#
# Ephemeral files (gitignored in ../../.gitignore): out.* (out.repo is the directory of the project)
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

mkdir -p "${_DIR}/out.snippets" "${_DIR}/out.projects" "${_DIR}/out.repo"

printf '%s' '{"similarity_threshold_percentage":77}' > "${_DIR}/out.config.json"

printf '%s' '---
description: one
---

alpha one
beta two
gamma three' > "${_DIR}/out.snippets/one.md"

# the md file: one line of its own + the text of the snippet
_MD="${_DIR}/out.repo/AGENTS.md"
printf '%s' '# My own line

alpha one
beta two
gamma three
' > "${_MD}"

_NAME="github.com:a__b.git"
_JSON="${_DIR}/out.projects/${_NAME}.json"

# gone.md is not in the library: it has to survive delete + restore too
cat > "${_JSON}" <<EEE
{
  "project_dir": "${_DIR}/out.repo",
  "md_files": [
    {
      "md_file": "AGENTS.md",
      "snippets": [
        "one.md",
        "gone.md"
      ]
    }
  ]
}
EEE

cp "${_JSON}" "${_DIR}/out.before.json"

_SNIPPETS="${_DIR}/out.snippets"
export AGENTS_MD_MATCHER_SOCKET="${_DIR}/out.sock"
export AGENTS_MD_MATCHER_LOCK="${_DIR}/out.sock.lock"
export AGENTS_MD_MATCHER_LOG="${_DIR}/out.sock.log"
_CONFIG="${_DIR}/out.config.json"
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

TAIL='"tags":[],"errors":[]'

# answer <fields of the answer>
function answer {
  printf '{"ok":true,"data":{%s,%s}}' "${1}" "${TAIL}"
}

# count: number of projects matcher has in memory
function count {
  req '{"cmd":"projects"}' | jq '.data.projects | length'
}

# t <label> <command> <expected stdout>
function t {
  COMMAND="${2}"
  EXPECTED_STDOUT="${3}"
  EXPECTED_STDERR=""
  EXPECTED_CODE="0"
  test "${1}"
}

DELETE="req '{\"cmd\":\"project_delete\",\"name\":\"${_NAME}\"}'"
DRYRUN="req '{\"cmd\":\"project_delete\",\"name\":\"${_NAME}\",\"dryrun\":true}'"
RESTORE="req '{\"cmd\":\"project_restore\",\"name\":\"${_NAME}\"}'"

# ---- text of a snippet is still in the md file

t "dry run: snippets which are still in md files" "${DRYRUN}" \
  "$(answer "\"name\":\"${_NAME}\",\"dryrun\":true,\"deleted\":false,\"remaining\":[{\"md_file\":\"AGENTS.md\",\"snippets\":[\"one.md\"]}]")"

t "delete is refused with 409, the json file is not touched" "${DELETE} && cmp '${_JSON}' '${_DIR}/out.before.json'" \
  "$(answer "\"error\":\"project can't be deleted, text of snippets is still in its md files - AGENTS.md: one.md\",\"status\":409")"

# ---- only lines which belong to no snippet are left

printf '%s' '# My own line
' > "${_MD}"

t "delete: done" "${DELETE}" "$(answer "\"name\":\"${_NAME}\",\"dryrun\":false,\"deleted\":true,\"remaining\":[]")"

t "the json file stays: flag added, lists of snippets kept, also the one which is not in the library" \
  "jq -c '[.deleted, .md_files[0].snippets]' '${_JSON}'" '[true,["one.md","gone.md"]]'

t "not in memory anymore" "count" "0"

t "cmd sync reads the directory again: still skipped" "req '{\"cmd\":\"sync\"}' > /dev/null; count" "0"

t "cmd project: 404" "req '{\"cmd\":\"project\",\"name\":\"${_NAME}\"}'" \
  "$(answer "\"error\":\"project not found: ${_NAME}\",\"status\":404")"

t "delete again: the same answer" "${DELETE}" "$(answer "\"name\":\"${_NAME}\",\"dryrun\":false,\"deleted\":true,\"remaining\":[]")"

# ---- restore

t "restore: the json file is byte for byte as before the delete" "${RESTORE} && cmp '${_JSON}' '${_DIR}/out.before.json'" \
  "$(answer "\"name\":\"${_NAME}\",\"restored\":true")"

t "back in memory" "count" "1"

t "restore of a project which is not deleted: nothing happens" "${RESTORE}" "$(answer "\"name\":\"${_NAME}\",\"restored\":false")"

t "restore with project_dir: the directory is replaced" \
  "${DELETE} > /dev/null; req '{\"cmd\":\"project_restore\",\"name\":\"${_NAME}\",\"project_dir\":\"other/dir\"}' > /dev/null; jq -c '[.project_dir, .deleted]' '${_JSON}'" \
  '["other/dir",null]'

t "no such project: 404" "req '{\"cmd\":\"project_restore\",\"name\":\"github.com:x__y.git\"}'" \
  "$(answer "\"error\":\"project not found: github.com:x__y.git\",\"status\":404")"
