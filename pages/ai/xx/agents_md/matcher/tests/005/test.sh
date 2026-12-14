#
# Test 005: metadata section of a snippet (text + line of 3 or more dashes before the body): valid forms and
# invalid ones (reported in "errors"). Details: EXPLANATION.md
#
# usage (pwd doesn't matter):
#
#   /bin/bash pages/ai/xx/agents_md/matcher/tests/005/test.sh
#
#   # with explicit binary
#   MATCHER="/path/to/matcher" /bin/bash pages/ai/xx/agents_md/matcher/tests/005/test.sh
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

# AGENTS_MD_MATCHER_DIR: one data directory with a fixed layout, built from the paths above (../matcher_dir.sh)
source "${_DIR}/../matcher_dir.sh"
export AGENTS_MD_MATCHER_DIR="$(matcher_dir "${_DIR}/out.matcher_dir" "${_CONFIG}" "${_SNIPPETS}" "${_PROJECTS}" "${_REPORTS}")"

MD="${_DIR}/AGENTS.md"

S="${_DIR}/snippets"

# snippets generated here: formatters (prettier) would rewrite these forms of the metadata section
# (printf --: without it the format starting with "-" is taken as an option of printf)

# valid, the not valid ones are generated in the second part of this script
printf -- 'description: no leading separator\ncreated: 2025-06-10 12:50:40\n---\n\nfirst rule\nsecond rule\n' > "${S}/out.without_opening.md"
printf -- '-----\ndescription: long separators\n----------\nfirst rule\n' > "${S}/out.long_dashes.md"
printf -- '\n  \n---\ndescription: empty lines first\n---\nfirst rule\n' > "${S}/out.blank_before_opening.md"
printf -- '  ---  \ndescription: spaces around dashes\n ---\t\nfirst rule\n' > "${S}/out.spaces_around_dashes.md"
printf -- '---\ndescription: dashes also in the body\n---\nsecond rule\n\n---\n\nthird rule\n' > "${S}/out.dashes_in_body.md"
printf -- '---\nfirst rule\n---\nthird rule\n' > "${S}/out.metadata_is_not_searched.md"

source "${_ROOT}/bash/test.sh" "${0}"

# ---- helpers (COMMAND is executed by eval in a subshell, so functions of this script are available in it)

# req <json of the request>
function req {
  printf '%s' "${1}" | /bin/bash "${_ROOT}/request.sh"
}

# match <json array of snippets>
function match {
  req "{\"cmd\":\"match\",\"file\":\"${MD}\",\"snippets\":${1}}"
}

# ---- builders of the expected json

# item <snippet> <description as json> <created as json> <similarity> <start> <end>
function item {
  printf '{"snippet":"%s","similarity":%s,"similarity_start":%s,"similarity_end":%s,"description":%s,"created":%s,"tags":[]}' \
    "${1}" "${4}" "${5}" "${6}" "${2}" "${3}"
}

CREATED='"2025-06-10 12:50:40"'

WITH_OPENING="$(item "with_opening.md" '"metadata between two separators, the standard form"' "${CREATED}" 100 3 4)"

# ok <elements of the list> [json of errors]
function ok {
  printf '{"ok":true,"data":{"md_file":"%s","list":[%s],"tags":[],"errors":%s}}' "${MD}" "${1}" "${2:-[]}"
}

# ---- valid forms

COMMAND="match '[\"with_opening.md\"]'"
EXPECTED_STDOUT="$(ok "${WITH_OPENING}")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "metadata between two separators: only the body is searched for, exact match in lines 3-4"

COMMAND="match '[\"out.without_opening.md\"]'"
EXPECTED_STDOUT="$(ok "$(item "out.without_opening.md" '"no leading separator"' "${CREATED}" 100 3 4)")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "no leading separator: metadata text and one separator is enough"

COMMAND="match '[\"out.long_dashes.md\"]'"
EXPECTED_STDOUT="$(ok "$(item "out.long_dashes.md" '"long separators"' null 100 3 3)")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "separators longer than 3 dashes (5 and 10)"

COMMAND="match '[\"out.blank_before_opening.md\"]'"
EXPECTED_STDOUT="$(ok "$(item "out.blank_before_opening.md" '"empty lines first"' null 100 3 3)")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "empty lines before the leading separator: it is still the leading one"

COMMAND="match '[\"out.spaces_around_dashes.md\"]'"
EXPECTED_STDOUT="$(ok "$(item "out.spaces_around_dashes.md" '"spaces around dashes"' null 100 3 3)")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "spaces and tab around the dashes of a separator are ignored"

COMMAND="match '[\"out.dashes_in_body.md\"]'"
EXPECTED_STDOUT="$(ok "$(item "out.dashes_in_body.md" '"dashes also in the body"' null 100 4 8)")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "dashes in the body are part of the body: only the first separator after the metadata cuts (match 4-8)"

COMMAND="match '[\"out.metadata_is_not_searched.md\"]'"
EXPECTED_STDOUT="$(ok "$(item "out.metadata_is_not_searched.md" null null 100 8 8)")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "metadata 'first rule' (not a mapping: no description) is in the md file in line 3, but only the body 'third rule' is searched for: line 8"

# ---- not valid forms: generated now, cmd "sync" makes sure the process has read them (not waiting for the watcher)

printf -- 'first rule\nsecond rule\n' > "${S}/out.no_separator.md"
printf -- 'description: two dashes\n--\nfirst rule\n' > "${S}/out.two_dashes.md"
printf -- 'description: dashes with text\n--- x\nfirst rule\n' > "${S}/out.dashes_with_text.md"
printf -- '---\nfirst rule\n' > "${S}/out.only_opening.md"
printf -- '---\n---\nfirst rule\n' > "${S}/out.no_text_before.md"
printf -- '---\ndescription: no body\n---\n\n  \n' > "${S}/out.no_body.md"

NO_METADATA="snippet has no metadata section (some text and then a line of 3 or more dashes is required before the body)"

# sorted by path
ERRORS="[\"${NO_METADATA}: out.dashes_with_text.md\",\"snippet has no body after the metadata section: out.no_body.md\",\"${NO_METADATA}: out.no_separator.md\",\"${NO_METADATA}: out.no_text_before.md\",\"${NO_METADATA}: out.only_opening.md\",\"${NO_METADATA}: out.two_dashes.md\"]"

COMMAND="req '{\"cmd\":\"sync\"}'"
EXPECTED_STDOUT="{\"ok\":true,\"data\":{\"tags\":[],\"errors\":${ERRORS}}}"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "no separator, two dashes, '--- x', only the leading separator, nothing between separators, no body: all in 'errors', sorted by path"

COMMAND="match '[\"with_opening.md\",\"out.no_separator.md\",\"out.no_body.md\"]'"
EXPECTED_STDOUT="$(ok "${WITH_OPENING}" "${ERRORS}")"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "six wrong snippets and valid ones: valid ones still work, wrong ones are skipped"
