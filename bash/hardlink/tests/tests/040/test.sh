# test 040: --aggressive with hardlink pairs ("->")
#
# Purpose:
# Without --aggressive path B which is in the way (different content, broken symlink, ...) is an error and nothing is
# touched. With --aggressive the same path B is replaced with hardlink to file A (file A always wins) and the line is
# marked OVERWRITTEN with the reason. Everything else stays an error also with --aggressive.
# No config.md next to this test - every step generates its own config in work/ directory.
#
# Steps and expected results:
#   1.  B has different content, no --aggressive    -> exit 1, B untouched
#   2.  the same with --aggressive                  -> hardlink, "OVERWRITTEN: Content of file B did not match"
#   3.  --aggressive again                                 -> "Already linked", no CHANGED, no OVERWRITTEN
#   4.  file A replaced with new file (temp + mv)   -> B went stale; --aggressive links it again, B has the new content
#   5.  B is a broken symlink                       -> replaced, "OVERWRITTEN: Path B was a broken symlink"
#   6.  B is a symlink to a directory               -> replaced, the directory and its content untouched
#   7.  B is a symlink to a file with other content -> replaced, that other file untouched
#   8.  B is not readable (skipped as root)         -> replaced, "OVERWRITTEN: File B was not readable"
#   9.  B missing / B with the same content         -> created / replaced like without --aggressive, no OVERWRITTEN
#   10. the same pair twice, B stale                -> OVERWRITTEN reported once
#   11. file A missing in other pair                -> exit 1, stale B of the valid pair NOT touched (two phases)
#   12. B is a real directory                       -> exit 1 also with --aggressive, directory untouched
#   13. --aggressive with --unlink, --aggressive with --delete    -> exit 1
#
# Usage:
# CALL="node $(pwd)/bash/hardlink/hardlink.ts" /bin/bash bash/hardlink/tests/tests/040/test.sh
# CALL="/bin/bash $(pwd)/bash/hardlink/hardlink.sh" /bin/bash bash/hardlink/tests/tests/040/test.sh

source "$(dirname "${BASH_SOURCE[0]:-${(%):-%x}}")/../../../../self.sh"

# CALL env var is required (command calling tested implementation), details in bash/hardlink/tests/call.sh
source "${_DIR}/../../call.sh"

_ROOT="$(cd "${_DIR}/../../../../.." && pwd)"

inode() {
  stat -f "%i" "${1}" 2>/dev/null || stat -c "%i" "${1}"
}

echo "Running 040: --aggressive with hardlink pairs..."

WORK="${_DIR}/work"

# remove everything this test created (also when it fails midway)
cleanup() {
  chmod -R u+rwx "${WORK}" 2> /dev/null
  rm -rf "${WORK}"
}
trap cleanup EXIT
cleanup

mkdir -p "${WORK}"
echo "content of A" > "${WORK}/a.txt"

OUTPUT=""
STATUS="0"

# run <path B relative to work dir> [extra args...]
# generates config with one pair "./a.txt -> <path B>" and runs tested script, result in OUTPUT and STATUS
run() {
  local B="${1}"
  shift

  cat <<EOF > "${WORK}/config.md"
<!-- prettier-ignore-start -->
./a.txt -> ${B}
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

# expect_hardlink <step> <path relative to work dir>   real hardlink of a.txt (not a symlink)
expect_hardlink() {
  local FILE="${WORK}/${2}"
  if [[ -L "${FILE}" || ! -f "${FILE}" ]]; then
    die "${1}: expected regular file FILE=>${FILE}<"
  fi
  if [[ "$(inode "${WORK}/a.txt")" != "$(inode "${FILE}")" ]]; then
    die "${1}: FILE=>${FILE}< is not a hardlink of a.txt"
  fi
}

# count <fragment>   how many lines of OUTPUT contain the fragment
count() {
  printf '%s\n' "${OUTPUT}" | grep -c -F -- "${1}"
}

# step 1: different content without --aggressive
echo "something else" > "${WORK}/b1.txt"
run "./b1.txt"
if [[ "${STATUS}" != "1" || "${OUTPUT}" != *"Content of file B does not match content of file A"* ]]; then
  die "step 1: different content without --aggressive should be an error"
fi
if [[ "$(cat "${WORK}/b1.txt")" != "something else" ]]; then
  die "step 1: file B was touched"
fi

# step 2: the same with --aggressive
run "./b1.txt" --aggressive
if [[ "${STATUS}" != "0" ]]; then
  die "step 2: --aggressive should succeed"
fi
if [[ "${OUTPUT}" != *"Replaced file B with hardlink to file A"* || "${OUTPUT}" != *"OVERWRITTEN"*": Content of file B did not match content of file A"* ]]; then
  die "step 2: expected 'Replaced file B' and 'OVERWRITTEN: Content of file B did not match'"
fi
expect_hardlink "step 2" "b1.txt"
if [[ "$(cat "${WORK}/b1.txt")" != "content of A" ]]; then
  die "step 2: file B doesn't have the content of file A"
fi
if compgen -G "${WORK}/*hardlink_tmp*" > /dev/null; then
  die "step 2: temporary file left behind"
fi

# step 3: --aggressive again
run "./b1.txt" --aggressive
if [[ "${STATUS}" != "0" || "${OUTPUT}" != *"Already linked"* || "${OUTPUT}" == *"CHANGED"* || "${OUTPUT}" == *"OVERWRITTEN"* ]]; then
  die "step 3: second --aggressive should report 'Already linked', no CHANGED, no OVERWRITTEN"
fi

# step 4: file A replaced with a new file (what editors saving through temporary file and git do) - B goes stale
echo "new content of A" > "${WORK}/a.tmp"
mv "${WORK}/a.tmp" "${WORK}/a.txt"
if [[ "$(inode "${WORK}/a.txt")" == "$(inode "${WORK}/b1.txt")" || "$(cat "${WORK}/b1.txt")" != "content of A" ]]; then
  die "step 4: test setup - B should be a stale separate file now"
fi
run "./b1.txt"
if [[ "${STATUS}" != "1" ]]; then
  die "step 4: stale B without --aggressive should be an error"
fi
run "./b1.txt" --aggressive
if [[ "${STATUS}" != "0" || "${OUTPUT}" != *"OVERWRITTEN"* ]]; then
  die "step 4: --aggressive should relink stale B"
fi
expect_hardlink "step 4" "b1.txt"
if [[ "$(cat "${WORK}/b1.txt")" != "new content of A" ]]; then
  die "step 4: B doesn't have the new content of file A"
fi

# step 5: broken symlink
ln -s "./does-not-exist.txt" "${WORK}/b5.txt"
run "./b5.txt" --aggressive
if [[ "${STATUS}" != "0" || "${OUTPUT}" != *"Replaced symlink B with hardlink to file A"* || "${OUTPUT}" != *"OVERWRITTEN"*": Path B was a broken symlink (pointed to \"./does-not-exist.txt\")"* ]]; then
  die "step 5: broken symlink should be replaced with --aggressive"
fi
expect_hardlink "step 5" "b5.txt"

# step 6: symlink to a directory
mkdir -p "${WORK}/somedir"
echo "keep me" > "${WORK}/somedir/keep.txt"
ln -s "./somedir" "${WORK}/b6.txt"
run "./b6.txt" --aggressive
if [[ "${STATUS}" != "0" || "${OUTPUT}" != *"OVERWRITTEN"*": Path B was a symlink leading to something which is not a regular file (pointed to \"./somedir\")"* ]]; then
  die "step 6: symlink to a directory should be replaced with --aggressive"
fi
expect_hardlink "step 6" "b6.txt"
if [[ "$(cat "${WORK}/somedir/keep.txt")" != "keep me" ]]; then
  die "step 6: directory the symlink pointed to was touched"
fi
if [[ "$(ls "${WORK}/somedir")" != "keep.txt" ]]; then
  die "step 6: something was created INSIDE of the directory the symlink pointed to"
fi

# step 7: symlink to a file with other content
echo "other file" > "${WORK}/other.txt"
ln -s "./other.txt" "${WORK}/b7.txt"
run "./b7.txt" --aggressive
if [[ "${STATUS}" != "0" || "${OUTPUT}" != *"Replaced symlink B with hardlink to file A"* || "${OUTPUT}" != *"OVERWRITTEN"*": Content of file B did not match content of file A"* ]]; then
  die "step 7: symlink to a file with other content should be replaced with --aggressive"
fi
expect_hardlink "step 7" "b7.txt"
if [[ "$(cat "${WORK}/other.txt")" != "other file" ]]; then
  die "step 7: file the symlink pointed to was touched"
fi

# step 8: file B not readable (root reads everything - skipped)
if [[ "$(id -u)" == "0" ]]; then
  echo "   step 8 skipped (running as root)"
else
  echo "unreadable" > "${WORK}/b8.txt"
  chmod 000 "${WORK}/b8.txt"
  run "./b8.txt"
  if [[ "${STATUS}" != "1" || "${OUTPUT}" != *"File is not readable"* ]]; then
    die "step 8: not readable B without --aggressive should be an error"
  fi
  run "./b8.txt" --aggressive
  if [[ "${STATUS}" != "0" || "${OUTPUT}" != *"OVERWRITTEN"*": File B was not readable (its content was not compared with file A)"* ]]; then
    die "step 8: not readable B should be replaced with --aggressive"
  fi
  expect_hardlink "step 8" "b8.txt"
fi

# step 9: nothing to overwrite - B missing (also in missing directory) and B with the same content
cp "${WORK}/a.txt" "${WORK}/b9same.txt"
cat <<EOF > "${WORK}/config.md"
<!-- prettier-ignore-start -->
./a.txt -> ./out/deep/b9.txt
./a.txt -> ./b9same.txt
<!-- prettier-ignore-end -->
EOF
run_config --aggressive
if [[ "${STATUS}" != "0" || "${OUTPUT}" == *"OVERWRITTEN"* || "$(count "CHANGED")" != "2" ]]; then
  die "step 9: missing B and B with the same content should be linked without OVERWRITTEN"
fi
expect_hardlink "step 9" "out/deep/b9.txt"
expect_hardlink "step 9" "b9same.txt"

# step 10: the same pair twice - overwritten (and reported) once
echo "stale" > "${WORK}/b10.txt"
cat <<EOF > "${WORK}/config.md"
<!-- prettier-ignore-start -->
./a.txt -> ./b10.txt
./a.txt -> ./b10.txt
<!-- prettier-ignore-end -->
EOF
run_config --aggressive
if [[ "${STATUS}" != "0" || "$(count "OVERWRITTEN")" != "1" || "$(count "Already linked")" != "1" ]]; then
  die "step 10: the same pair twice should be overwritten once and then 'Already linked'"
fi
expect_hardlink "step 10" "b10.txt"

# step 11: two phases - error in one pair means nothing is overwritten in the other
echo "stale 11" > "${WORK}/b11.txt"
cat <<EOF > "${WORK}/config.md"
<!-- prettier-ignore-start -->
./a.txt -> ./b11.txt
./no-such-file.txt -> ./b11missing.txt
<!-- prettier-ignore-end -->
EOF
run_config --aggressive
if [[ "${STATUS}" != "1" || "${OUTPUT}" != *"File does not exist"* ]]; then
  die "step 11: missing file A should be an error also with --aggressive"
fi
if [[ "$(cat "${WORK}/b11.txt")" != "stale 11" || -e "${WORK}/b11missing.txt" ]]; then
  die "step 11: something was changed although validation failed"
fi

# step 12: real directory under path B is never replaced
mkdir -p "${WORK}/b12.txt"
echo "inside" > "${WORK}/b12.txt/inside.txt"
run "./b12.txt" --aggressive
if [[ "${STATUS}" != "1" || "${OUTPUT}" != *"Path is not a regular file"* ]]; then
  die "step 12: real directory under path B should be an error also with --aggressive"
fi
if [[ "$(cat "${WORK}/b12.txt/inside.txt")" != "inside" ]]; then
  die "step 12: directory under path B was touched"
fi

# step 13: --aggressive can't be mixed with --unlink nor --delete
run "./b1.txt" --aggressive --unlink
if [[ "${STATUS}" != "1" || "${OUTPUT}" != *"--aggressive flag cannot be used together with --unlink flag"* ]]; then
  die "step 13: --aggressive with --unlink should be an error"
fi
run "./b1.txt" --aggressive --delete
if [[ "${STATUS}" != "1" || "${OUTPUT}" != *"--delete flag cannot be used together with --unlink, --aggressive nor --gitignore flag"* ]]; then
  die "step 13: --aggressive with --delete should be an error"
fi
expect_hardlink "step 13" "b1.txt"

echo "040 passed"
