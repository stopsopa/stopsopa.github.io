#
# Test 012: a changed body of a snippet goes to md files of projects which list it
# (../../../CHANGE_SNIPPET_CONTENT.md): cmd "update_from_snippet" (one md file of one project) and cmd "update"
# with "propagate" ("dryrun" / true) with its report and journal. Then the same for a deleted snippet: cmd "delete"
# with "propagate" and cmd "update_from_snippet" with "remove". Details: EXPLANATION.md
#
# usage (pwd doesn't matter):
#
#   /bin/bash pages/ai/xx/agents_md/matcher/tests/012/test.sh
#
#   # with explicit binary
#   MATCHER="/path/to/matcher" /bin/bash pages/ai/xx/agents_md/matcher/tests/012/test.sh
#
# Env var MATCHER: path to the binary to test. Not defined -> request.sh takes it from path.sh
# (compiles when binary is missing).
#
# The matcher process is started by the first request (request.sh) on socket out.sock of this directory
# and stops itself 3 sec after the last one. Its log: out.sock.log
#
# Everything is generated here before the first request: the library (out.snippets), two projects (out.projects),
# the directory of one of them with its md file (out.work/p1) - the other project (p2) is "not cloned", its
# directory doesn't exist. config.json of this directory has similarity_threshold_percentage (77).
#
# Not tested here: update.sh of a report is only checked for syntax (bash -n). Running it calls
# ../../../cli/matcher.sh, which loads .env of the repository and talks to the real matcher process.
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

mkdir -p "${_DIR}/out.snippets/css" "${_DIR}/out.projects" "${_DIR}/out.work/p1" "${_DIR}/out.bodies"

# md file of project p1
MD="${_DIR}/out.work/p1/AGENTS.md"

# md file with the snippet in its original form (4 lines), lines 3-6
function reset_md {
  printf '# Title\n\nline one\nline two\nline three\nline four\n\n# Other\ntext\n' > "${MD}"
}

reset_md

# matcher updates an md file only in a directory which is a git repository of the project (remote "origin")
git -C "${_DIR}/out.work/p1" init --quiet
git -C "${_DIR}/out.work/p1" remote add origin "git@github.com:t/p1.git"

# p3: its directory exists, but it is a clone of another repository
mkdir -p "${_DIR}/out.work/p3"
printf '# Title\n\nline one\nline two\nline three\nline four\n' > "${_DIR}/out.work/p3/AGENTS.md"
git -C "${_DIR}/out.work/p3" init --quiet
git -C "${_DIR}/out.work/p3" remote add origin "https://github.com/somebody/else.git"

printf -- '---\ndescription: test snippet\ncreated: 2025-01-01 00:00:00\n---\n\nline one\nline two\nline three\nline four\n' > "${_DIR}/out.snippets/css/a.md"

# empty directories left in the library by something else than matcher: removed when the process starts
# (not the ones with a file inside, not the hidden ones)
mkdir -p "${_DIR}/out.snippets/empty/deep/deeper" "${_DIR}/out.snippets/css/empty" "${_DIR}/out.snippets/.hidden/dir" "${_DIR}/out.snippets/kept"
printf 'not a snippet\n' > "${_DIR}/out.snippets/kept/file.txt"

# p1: cloned, lists the snippet. p2: lists it too, its directory doesn't exist
printf '%s' "{\"project_dir\":\"${_DIR}/out.work/p1\",\"md_files\":[{\"md_file\":\"AGENTS.md\",\"snippets\":[\"css/a.md\"]}]}" > "${_DIR}/out.projects/github.com:t__p1.git.json"
printf '%s' "{\"project_dir\":\"${_DIR}/out.work/p2\",\"md_files\":[{\"md_file\":\"AGENTS.md\",\"snippets\":[\"css/a.md\"]}]}" > "${_DIR}/out.projects/github.com:t__p2.git.json"
printf '%s' "{\"project_dir\":\"${_DIR}/out.work/p3\",\"md_files\":[{\"md_file\":\"AGENTS.md\",\"snippets\":[\"css/a.md\"]}]}" > "${_DIR}/out.projects/github.com:t__p3.git.json"

# bodies for update_from_snippet (old.md / new.md of a report)
B="${_DIR}/out.bodies"

printf 'line one\nline two\nline three\nline four\n' > "${B}/four.md"
printf 'line one\nline two\nline three\nline four\nline five\n' > "${B}/five.md"
printf 'line one\nline two\n' > "${B}/two.md"
printf 'something\ncompletely different\nwhich is not there\n' > "${B}/other.md"

_SNIPPETS="${_DIR}/out.snippets"
_PROJECTS="${_DIR}/out.projects"
_REPORTS="${_DIR}/out.reports"
export AGENTS_MD_WORKDIR="${_DIR}"
export AGENTS_MD_MATCHER_SOCKET="${_DIR}/out.sock"
export AGENTS_MD_MATCHER_LOCK="${_DIR}/out.sock.lock"
export AGENTS_MD_MATCHER_LOG="${_DIR}/out.sock.log"
_CONFIG="${_DIR}/config.json"

# AGENTS_MD_MATCHER_DIR: one data directory with a fixed layout, built from the paths above (../matcher_dir.sh)
source "${_DIR}/../matcher_dir.sh"
export AGENTS_MD_MATCHER_DIR="$(matcher_dir "${_DIR}/out.matcher_dir" "${_CONFIG}" "${_SNIPPETS}" "${_PROJECTS}" "${_REPORTS}")"
export AGENTS_MD_MATCHER_KEEP_ALIVE_SEC="3"

source "${_ROOT}/bash/test.sh" "${0}"

# ---- helpers (COMMAND is executed by eval in a subshell, so functions of this script are available in it)

# req <json of the request>
function req {
  printf '%s' "${1}" | /bin/bash "${_ROOT}/request.sh"
}

# ufs <project> <md_file> <snippet> <old body file> <new body file> <dryrun: true|false>
# -> the fields of the answer which matter, one line of json
function ufs {
  req "{\"cmd\":\"update_from_snippet\",\"project\":\"${1}\",\"md_file\":\"${2}\",\"snippet\":\"${3}\",\"old\":\"${B}/${4}\",\"new\":\"${B}/${5}\",\"dryrun\":${6}}" \
    | jq -c '.data | {dryrun, result, similarity, start, end}'
}

# save <propagate: "dryrun"|true> <body as json string> -> the fields of the answer which matter
function save {
  req "{\"cmd\":\"update\",\"file\":\"css/a.md\",\"meta\":{\"description\":\"test snippet\"},\"body\":${2},\"propagate\":${1}}" \
    | jq -c '.data | {dryrun, results: [.md_files[] | "\(.project) \(.result)"], report: (if .report == null then null else (.report | test("/out.reports/[0-9_-]+_css__a/update.sh$")) end)}'
}

P1="github.com:t__p1.git"

FIVE='"line one\nline two\nline three\nline four\nline five"'

# ---- empty directories of the library

COMMAND="req '{\"cmd\":\"tags\"}' > /dev/null && cd '${_DIR}/out.snippets' && find . -type d | sort"
EXPECTED_STDOUT='.
./.hidden
./.hidden/dir
./css
./kept'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "start of the process: empty directories of the snippets dir are gone (any depth), hidden ones and not empty ones stay"

COMMAND="mkdir -p '${_DIR}/out.snippets/again/deep' && req '{\"cmd\":\"sync\"}' > /dev/null && cd '${_DIR}/out.snippets' && find . -type d | sort"
EXPECTED_STDOUT='.
./.hidden
./.hidden/dir
./css
./kept'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "cmd sync: empty directories made in the meantime are removed too"

# ---- update_from_snippet: lines added at the end

COMMAND="ufs ${P1} AGENTS.md css/a.md four.md five.md true && cat '${MD}'"
EXPECTED_STDOUT='{"dryrun":true,"result":"replaced","similarity":100,"start":3,"end":6}
# Title

line one
line two
line three
line four

# Other
text'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "dry run: the old body is found (lines 3-6), it would be replaced - the md file is not changed"

COMMAND="ufs ${P1} AGENTS.md css/a.md four.md five.md false && cat '${MD}'"
EXPECTED_STDOUT='{"dryrun":false,"result":"replaced","similarity":100,"start":3,"end":6}
# Title

line one
line two
line three
line four
line five

# Other
text'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "real run: lines 3-6 replaced with the new body, the rest of the md file untouched"

COMMAND="ufs ${P1} AGENTS.md css/a.md four.md five.md false && cat '${MD}'"
EXPECTED_STDOUT='{"dryrun":false,"result":"already","similarity":100,"start":3,"end":7}
# Title

line one
line two
line three
line four
line five

# Other
text'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "the same call again: already (the old body is still a part of the new one - line five is not added twice)"

COMMAND="ls '${B}/diffs'"
EXPECTED_STDOUT="${P1}__AGENTS.md.diff"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "diff of the replace is kept in 'diffs' next to the file with the old body, one file (dry run and 'already' wrote nothing)"

# ---- update_from_snippet: lines removed at the end

COMMAND="ufs ${P1} AGENTS.md css/a.md five.md two.md true"
EXPECTED_STDOUT='{"dryrun":true,"result":"replaced","similarity":100,"start":3,"end":7}'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "lines removed: the new body is a part of the old one, both are found - the longer (old) one is there, so replace"

COMMAND="ufs ${P1} AGENTS.md css/a.md five.md two.md false && ufs ${P1} AGENTS.md css/a.md five.md two.md false && cat '${MD}'"
EXPECTED_STDOUT='{"dryrun":false,"result":"replaced","similarity":100,"start":3,"end":7}
{"dryrun":false,"result":"already","similarity":100,"start":3,"end":4}
# Title

line one
line two

# Other
text'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "lines removed, real run twice: replaced, then already"

# ---- update_from_snippet: can't be done

COMMAND="ufs ${P1} AGENTS.md css/a.md other.md five.md false && cat '${MD}'"
EXPECTED_STDOUT='{"dryrun":false,"result":"not_found","similarity":0,"start":null,"end":null}
# Title

line one
line two

# Other
text'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "old body which is not in the md file: not_found, nothing is written"

COMMAND="ufs github.com:t__p2.git AGENTS.md css/a.md four.md five.md false | jq -c '{result}'"
EXPECTED_STDOUT='{"result":"error"}'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "project whose directory doesn't exist (not cloned): error"

COMMAND="req '{\"cmd\":\"update_from_snippet\",\"project\":\"github.com:t__nope.git\",\"md_file\":\"AGENTS.md\",\"snippet\":\"css/a.md\",\"old\":\"${B}/four.md\",\"new\":\"${B}/five.md\"}' | jq -c '.data | {result, error}'"
EXPECTED_STDOUT='{"result":"error","error":"project >github.com:t__nope.git< doesn'"'"'t exist: no github.com:t__nope.git.json in AGENTS_MD_MATCHER_DIR/projects"}'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "project which is not registered: error"

COMMAND="req '{\"cmd\":\"update_from_snippet\",\"project\":\"${P1}\",\"md_file\":\"CLAUDE.md\",\"snippet\":\"css/a.md\",\"old\":\"${B}/four.md\",\"new\":\"${B}/five.md\"}' | jq -c '.data | {result, error}'"
EXPECTED_STDOUT='{"result":"error","error":"project >github.com:t__p1.git< has no md file >CLAUDE.md< in its md_files"}'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "md file which is not in md_files of the project: error"

COMMAND="req '{\"cmd\":\"update_from_snippet\",\"project\":\"${P1}\",\"md_file\":\"AGENTS.md\",\"snippet\":\"css/zzz.md\",\"old\":\"${B}/four.md\",\"new\":\"${B}/five.md\"}' | jq -c '.data | {result, error}'"
EXPECTED_STDOUT='{"result":"error","error":"md file >AGENTS.md< of project >github.com:t__p1.git< doesn'"'"'t list snippet >css/zzz.md< in its snippets"}'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "snippet which the md file doesn't list: error"

COMMAND="req '{\"cmd\":\"update_from_snippet\",\"md_file\":\"AGENTS.md\",\"old\":\"relative.md\",\"dryrun\":1}' | jq -c '.data | {status, error}'"
EXPECTED_STDOUT='{"status":400,"error":"'"'"'snippet'"'"' is required (path of the snippet in the library); '"'"'project'"'"' is required (name of the project); '"'"'new'"'"' is required (file with the body to put instead); '"'"'dryrun'"'"' has to be a boolean, got number; '"'"'old'"'"' has to be an absolute path, got >relative.md<"}'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "wrong request: all problems listed"

COMMAND="req '{\"cmd\":\"update_from_snippet\",\"project\":\"github.com:t__p2.git\",\"md_file\":\"AGENTS.md\",\"snippet\":\"css/a.md\",\"old\":\"${B}/four.md\",\"new\":\"${B}/five.md\"}' | jq -c '.data | {result, failed, git_remote}'"
EXPECTED_STDOUT='{"result":"error","failed":"directory","git_remote":null}'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "not cloned project: the check which failed is 'directory'"

COMMAND="req '{\"cmd\":\"update_from_snippet\",\"project\":\"github.com:t__p3.git\",\"md_file\":\"AGENTS.md\",\"snippet\":\"css/a.md\",\"old\":\"${B}/four.md\",\"new\":\"${B}/five.md\"}' | jq -c '.data | {result, failed, git_remote}' && cat '${_DIR}/out.work/p3/AGENTS.md'"
EXPECTED_STDOUT='{"result":"error","failed":"git","git_remote":"https://github.com/somebody/else.git"}
# Title

line one
line two
line three
line four'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "directory with another git repository (remote origin is not the project): 'git', the md file is not touched"

# p3 is only for the two tests above: the tests of "propagate" below work with p1 and p2
rm "${_DIR}/out.projects/github.com:t__p3.git.json"

req '{"cmd":"sync"}' > /dev/null

# ---- update with propagate

# back to the state of the library: the md file has the snippet as it is saved (4 lines)
reset_md

COMMAND="save '\"dryrun\"' '${FIVE}' && cat '${MD}' && tail -n 4 '${_DIR}/out.snippets/css/a.md' && ls '${_DIR}/out.reports' | wc -l | tr -d ' '"
EXPECTED_STDOUT='{"dryrun":true,"results":["github.com:t__p1.git replaced","github.com:t__p2.git error"],"report":null}
# Title

line one
line two
line three
line four

# Other
text
line one
line two
line three
line four
0'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "propagate dryrun: p1 would be replaced, p2 (not cloned) error. Nothing is written: md file, snippet, no report, no journal"

COMMAND="save true '${FIVE}' && cat '${MD}' && tail -n 5 '${_DIR}/out.snippets/css/a.md'"
EXPECTED_STDOUT='{"dryrun":false,"results":["github.com:t__p1.git replaced","github.com:t__p2.git error"],"report":true}
# Title

line one
line two
line three
line four
line five

# Other
text
line one
line two
line three
line four
line five'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "propagate true: snippet saved, md file of p1 updated, report written"

COMMAND="cd '${_DIR}'/out.reports/*_css__a && ls && ls diffs && cat old.md new.md && bash -n update.sh && grep -c '^update ' update.sh && (grep -c '^live ' update.sh || true)"
EXPECTED_STDOUT="diffs
new.md
old.md
update.sh
${P1}__AGENTS.md.diff
line one
line two
line three
line four
line one
line two
line three
line four
line five
1
0"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "report: update.sh (valid bash: 'update' only for the md file which was not updated, nothing about the one the save has updated), old.md, new.md, diff of p1"

COMMAND="save true '${FIVE}' && ls '${_DIR}/out.reports' | wc -l | tr -d ' ' && jq -c '[.[] | {snippet, done}]' '${_DIR}/out.reports/journal.json'"
EXPECTED_STDOUT='{"dryrun":false,"results":["github.com:t__p1.git replaced","github.com:t__p2.git error"],"report":true}
2
[{"snippet":"css/a.md","done":true}]'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "the same save delivered again: answered from the journal (the same answer), no second report (journal.json + 1 directory)"

COMMAND="save '\"dryrun\"' '${FIVE}'"
EXPECTED_STDOUT='{"dryrun":true,"results":[],"report":null}'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "dry run of a save which doesn't change the body: no md files involved"

# ---- delete with propagate (../../../CHANGE_SNIPPET_CONTENT.md "Delete of a snippet")
# state: the snippet has 5 lines, the md file of p1 has them in lines 3-7, p2 is not cloned

# del <propagate: "dryrun"|true> -> the fields of the answer which matter
function del {
  req "{\"cmd\":\"delete\",\"file\":\"css/a.md\",\"propagate\":${1}}" \
    | jq -c '.data | {dryrun, remove, p1: (.md_files[] | select(.project == "github.com:t__p1.git") | {result, start, end}), p2: (.md_files[] | select(.project == "github.com:t__p2.git") | .failed), report: (if .report == null then null else (.report | test("/out.reports/[0-9_-]+_css__a__deleted/update.sh$")) end)}'
}

COMMAND="del '\"dryrun\"' && req '{\"cmd\":\"delete\",\"file\":\"css/a.md\",\"propagate\":\"dryrun\"}' | jq -c '.data | {projects: ([.projects[].name] | index(\"${P1}\") != null), diff: (.md_files[] | select(.project == \"${P1}\") | .diff)}' && cat '${MD}' && ls '${_DIR}/out.snippets/css'"
EXPECTED_STDOUT='{"dryrun":true,"remove":true,"p1":{"result":"replaced","start":3,"end":7},"p2":"directory","report":null}
{"projects":true,"diff":"@@ -3,6 +2,0 @@\n-line one\n-line two\n-line three\n-line four\n-line five\n-"}
# Title

line one
line two
line three
line four
line five

# Other
text
a.md'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "delete dryrun: projects which list the snippet, p1 - lines 3-7 (+ the empty line under) would be removed, p2 not cloned. Nothing is written"

COMMAND="del true && cat '${MD}' && (test -e '${_DIR}/out.snippets/css/a.md' || echo 'snippet gone') && jq -c '.md_files[0].snippets' '${_DIR}/out.projects/${P1}.json' '${_DIR}/out.projects/github.com:t__p2.git.json'"
EXPECTED_STDOUT='{"dryrun":false,"remove":true,"p1":{"result":"replaced","start":3,"end":7},"p2":"directory","report":true}
# Title

# Other
text
snippet gone
[]
[]'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "delete true: snippet removed from the md file of p1 (no double empty line left), from 'snippets' of projects and from the library, report written"

COMMAND="cd '${_DIR}'/out.reports/*_css__a__deleted && ls && ls diffs && cat old.md && bash -n update.sh && grep -c -- '--old old.md --remove' update.sh && (grep -c 'github.com:t__p1.git' update.sh || true) && grep -c '^update .github.com:t__p2.git. ' update.sh"
EXPECTED_STDOUT="diffs
old.md
update.sh
${P1}__AGENTS.md.diff
line one
line two
line three
line four
line five
1
0
1"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "report of the delete: update.sh (valid bash, calls matcher with --remove: 'update' for not cloned p2, nothing about cleaned p1), old.md (no new.md), diff of p1"

COMMAND="del true && ls -d '${_DIR}'/out.reports/*__deleted | wc -l | tr -d ' '"
EXPECTED_STDOUT='{"dryrun":false,"remove":true,"p1":{"result":"replaced","start":3,"end":7},"p2":"directory","report":true}
1'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "the same delete delivered again (the snippet is gone): answered from the journal, no second report"

# ufr <old body file> <dryrun: true|false> -> update_from_snippet in remove mode for the md file of p1
function ufr {
  req "{\"cmd\":\"update_from_snippet\",\"project\":\"${P1}\",\"md_file\":\"AGENTS.md\",\"snippet\":\"css/a.md\",\"old\":\"${B}/${1}\",\"remove\":true,\"dryrun\":${2}}" \
    | jq -c '.data | {dryrun, remove, result, failed}'
}

COMMAND="ufr five.md false && cat '${MD}'"
EXPECTED_STDOUT='{"dryrun":false,"remove":true,"result":"already","failed":null}
# Title

# Other
text'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "update_from_snippet remove (what update.sh of the report calls): the body is not in the md file - already, nothing written"

# the md file as a project which was not here at the delete would have it: the body still inside, not listed anymore
reset_md

COMMAND="ufr four.md true && ufr four.md false && cat '${MD}' && ufr four.md false"
EXPECTED_STDOUT='{"dryrun":true,"remove":true,"result":"replaced","failed":null}
{"dryrun":false,"remove":true,"result":"replaced","failed":null}
# Title

# Other
text
{"dryrun":false,"remove":true,"result":"already","failed":null}'
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "update_from_snippet remove, later (snippet deleted, project doesn't list it anymore): dry run, removed, then already"
