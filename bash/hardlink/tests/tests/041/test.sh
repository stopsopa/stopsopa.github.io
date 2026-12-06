# test 041: --aggressive with symlink pairs ("~>" and "~~>"), files and directories
#
# Purpose:
# Without --aggressive path B which is in the way (symlink pointing elsewhere, regular file with other content,
# regular file in directory pair) is an error. With --aggressive it is replaced with the symlink to path A and the
# line is marked OVERWRITTEN. Real directory under path B is never replaced.
# No config.md next to this test - every step generates its own config in work/ directory.
#
# Steps and expected results:
#   1. file pair, B is a symlink pointing elsewhere        -> no --aggressive: exit 1; --aggressive: repointed, target of the old one untouched
#   2. file pair, B is a regular file with other content   -> no --aggressive: exit 1; --aggressive: replaced with symlink
#   3. directory pair, B is a regular file                 -> no --aggressive: exit 1; --aggressive: replaced with symlink
#   4. directory pair, B is a symlink to other directory   -> --aggressive: repointed, other directory and its content untouched
#   5. "~~>" B is a symlink pointing elsewhere             -> --aggressive: absolute symlink
#   6. --aggressive again on all of them                          -> "Already linked", no CHANGED, no OVERWRITTEN
#   7. directory pair, B is a real directory               -> exit 1 also with --aggressive, directory untouched
#   8. path A missing                                      -> exit 1 also with --aggressive, nothing changed in other pair
#
# Usage:
# CALL="node $(pwd)/bash/hardlink/hardlink.ts" /bin/bash bash/hardlink/tests/tests/041/test.sh
# CALL="/bin/bash $(pwd)/bash/hardlink/hardlink.sh" /bin/bash bash/hardlink/tests/tests/041/test.sh

source "$(dirname "${BASH_SOURCE[0]:-${(%):-%x}}")/../../../../self.sh"

# CALL env var is required (command calling tested implementation), details in bash/hardlink/tests/call.sh
source "${_DIR}/../../call.sh"

_ROOT="$(cd "${_DIR}/../../../../.." && pwd)"

echo "Running 041: --aggressive with symlink pairs..."

WORK="${_DIR}/work"

# remove everything this test created (also when it fails midway)
cleanup() {
  rm -rf "${WORK}"
}
trap cleanup EXIT
cleanup

mkdir -p "${WORK}/dir" "${WORK}/otherdir"
# physical path - on macOS temp-like locations might be symlinked, absolute symlink target is compared below
WORK="$(cd "${WORK}" && pwd -P)"
echo "content of A" > "${WORK}/a.txt"
echo "other file" > "${WORK}/other.txt"
echo "in dir" > "${WORK}/dir/file.txt"
echo "in other dir" > "${WORK}/otherdir/keep.txt"

OUTPUT=""
STATUS="0"

# run <pair> [extra args...]
# generates config with given pair (one line) and runs tested script, result in OUTPUT and STATUS
run() {
  local PAIR="${1}"
  shift

  cat <<EOF > "${WORK}/config.md"
<!-- prettier-ignore-start -->
${PAIR}
<!-- prettier-ignore-end -->
EOF

  STATUS="0"
  OUTPUT="$(${CALL} "${WORK}/config.md" "${@}" 2>&1)" || STATUS="${?}"
  echo "${OUTPUT}"
}

# run_config [extra args...]
# the same for config already written to ${WORK}/config.md
run_config() {
  STATUS="0"
  OUTPUT="$(${CALL} "${WORK}/config.md" "${@}" 2>&1)" || STATUS="${?}"
  echo "${OUTPUT}"
}

# die <message>
die() {
  cat <<EEE
${0} error: ${1}
STATUS=>${STATUS}<
OUTPUT:
>${OUTPUT}<
EEE
  exit 1
}

# expect_symlink <step> <path relative to work dir> <expected content of the symlink>
expect_symlink() {
  local FILE="${WORK}/${2}"
  local TARGET
  if [[ ! -L "${FILE}" ]]; then
    die "${1}: expected symlink FILE=>${FILE}<"
  fi
  TARGET="$(readlink "${FILE}")"
  if [[ "${TARGET}" != "${3}" ]]; then
    die "${1}: wrong target of symlink FILE=>${FILE}< TARGET=>${TARGET}< EXPECTED=>${3}<"
  fi
}

# step 1: file pair, symlink pointing elsewhere
ln -s "other.txt" "${WORK}/b1.txt"
run "./a.txt ~> ./b1.txt"
if [[ "${STATUS}" != "1" || "${OUTPUT}" != *"Symlink points to \"other.txt\" but expected \"a.txt\""* ]]; then
  die "step 1: symlink pointing elsewhere without --aggressive should be an error"
fi
expect_symlink "step 1" "b1.txt" "other.txt"
run "./a.txt ~> ./b1.txt" --aggressive
if [[ "${STATUS}" != "0" || "${OUTPUT}" != *"Replaced symlink B \"other.txt\" -> \"a.txt\""* || "${OUTPUT}" != *"OVERWRITTEN"*": Symlink B pointed to \"other.txt\" instead of \"a.txt\""* ]]; then
  die "step 1: symlink pointing elsewhere should be repointed with --aggressive"
fi
expect_symlink "step 1" "b1.txt" "a.txt"
if [[ "$(cat "${WORK}/other.txt")" != "other file" || "$(cat "${WORK}/b1.txt")" != "content of A" ]]; then
  die "step 1: old target was touched or new symlink doesn't lead to file A"
fi

# step 2: file pair, regular file with other content
echo "something else" > "${WORK}/b2.txt"
run "./a.txt ~> ./b2.txt"
if [[ "${STATUS}" != "1" || "${OUTPUT}" != *"content does not match content of file A"* ]]; then
  die "step 2: regular file with other content without --aggressive should be an error"
fi
run "./a.txt ~> ./b2.txt" --aggressive
if [[ "${STATUS}" != "0" || "${OUTPUT}" != *"Replaced file B with symlink"* || "${OUTPUT}" != *"OVERWRITTEN"*": Path B was a regular file and its content did not match content of file A"* ]]; then
  die "step 2: regular file with other content should be replaced with --aggressive"
fi
expect_symlink "step 2" "b2.txt" "a.txt"

# step 3: directory pair, regular file under path B
echo "a file where symlink to directory should be" > "${WORK}/link3"
run "./dir/ ~> ./link3"
if [[ "${STATUS}" != "1" || "${OUTPUT}" != *"Path exists but is not a symlink"* ]]; then
  die "step 3: regular file in directory pair without --aggressive should be an error"
fi
run "./dir/ ~> ./link3" --aggressive
if [[ "${STATUS}" != "0" || "${OUTPUT}" != *"OVERWRITTEN"*": Path B was a regular file, not a symlink"* ]]; then
  die "step 3: regular file in directory pair should be replaced with --aggressive"
fi
expect_symlink "step 3" "link3" "dir"
if [[ "$(cat "${WORK}/link3/file.txt")" != "in dir" ]]; then
  die "step 3: symlink doesn't lead to directory A"
fi

# step 4: directory pair, symlink to other directory
ln -s "otherdir" "${WORK}/link4"
run "./dir/ ~> ./link4" --aggressive
if [[ "${STATUS}" != "0" || "${OUTPUT}" != *"OVERWRITTEN"*": Symlink B pointed to \"otherdir\" instead of \"dir\""* ]]; then
  die "step 4: symlink to other directory should be repointed with --aggressive"
fi
expect_symlink "step 4" "link4" "dir"
if [[ "$(ls "${WORK}/otherdir")" != "keep.txt" || "$(cat "${WORK}/otherdir/keep.txt")" != "in other dir" ]]; then
  die "step 4: directory the old symlink pointed to was touched"
fi

# step 5: absolute symlink
ln -s "${WORK}/other.txt" "${WORK}/b5.txt"
run "./a.txt ~~> ./b5.txt" --aggressive
if [[ "${STATUS}" != "0" || "${OUTPUT}" != *"OVERWRITTEN"* ]]; then
  die "step 5: absolute symlink pointing elsewhere should be repointed with --aggressive"
fi
expect_symlink "step 5" "b5.txt" "${WORK}/a.txt"

# step 6: everything again - nothing to do
cat <<EOF > "${WORK}/config.md"
<!-- prettier-ignore-start -->
./a.txt ~> ./b1.txt
./a.txt ~> ./b2.txt
./dir/ ~> ./link3
./dir/ ~> ./link4
./a.txt ~~> ./b5.txt
<!-- prettier-ignore-end -->
EOF
run_config --aggressive
if [[ "${STATUS}" != "0" || "${OUTPUT}" == *"CHANGED"* || "${OUTPUT}" == *"OVERWRITTEN"* ]]; then
  die "step 6: second --aggressive should change nothing"
fi

# step 7: real directory under path B is never replaced
mkdir -p "${WORK}/link7"
echo "inside" > "${WORK}/link7/inside.txt"
run "./dir/ ~> ./link7" --aggressive
if [[ "${STATUS}" != "1" || "${OUTPUT}" != *"Path is a real directory, not a symlink"* ]]; then
  die "step 7: real directory under path B should be an error also with --aggressive"
fi
if [[ -L "${WORK}/link7" || "$(cat "${WORK}/link7/inside.txt")" != "inside" ]]; then
  die "step 7: directory under path B was touched"
fi

# step 8: two phases - missing path A means nothing is overwritten in the other pair
ln -s "other.txt" "${WORK}/b8.txt"
cat <<EOF > "${WORK}/config.md"
<!-- prettier-ignore-start -->
./a.txt ~> ./b8.txt
./no-such-dir/ ~> ./link8
<!-- prettier-ignore-end -->
EOF
run_config --aggressive
if [[ "${STATUS}" != "1" || "${OUTPUT}" != *"Directory does not exist"* ]]; then
  die "step 8: missing directory A should be an error also with --aggressive"
fi
expect_symlink "step 8" "b8.txt" "other.txt"

echo "041 passed"
