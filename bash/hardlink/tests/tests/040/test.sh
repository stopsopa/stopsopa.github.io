# test 040: --fix with hardlink pairs ("->")
#
# Purpose:
# Without --fix path B which is in the way (different content, broken symlink, ...) is an error and nothing is
# touched. With --fix the same path B is replaced with hardlink to file A (file A always wins) and the line is
# marked FIXED with the reason. Everything else stays an error also with --fix.
# No config.md next to this test - every step generates its own config in work/ directory.
#
# Steps and expected results:
#   1.  B has different content, no --fix           -> exit 1, B untouched
#   2.  the same with --fix                         -> hardlink, "FIXED: Content of file B did not match"
#   3.  --fix again                                 -> "Already linked", no CHANGED, no FIXED
#   4.  file A replaced with new file (temp + mv)   -> B went stale; --fix links it again, B has the new content
#   5.  B is a broken symlink                       -> replaced, "FIXED: Path B was a broken symlink"
#   6.  B is a symlink to a directory               -> replaced, the directory and its content untouched
#   7.  B is a symlink to a file with other content -> replaced, that other file untouched
#   8.  B is not readable (skipped as root)         -> replaced, "FIXED: File B was not readable"
#   9.  B missing / B with the same content         -> created / replaced like without --fix, no FIXED
#   10. the same pair twice, B stale                -> FIXED reported once
#   11. file A missing in other pair                -> exit 1, stale B of the valid pair NOT touched (two phases)
#   12. B is a real directory                       -> exit 1 also with --fix, directory untouched
#   13. --fix with --unlink, --fix with --delete    -> exit 1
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

echo "Running 040: --fix with hardlink pairs..."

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

# step 1: different content without --fix
echo "something else" > "${WORK}/b1.txt"
run "./b1.txt"
if [[ "${STATUS}" != "1" || "${OUTPUT}" != *"Content of file B does not match content of file A"* ]]; then
  die "step 1: different content without --fix should be an error"
fi
if [[ "$(cat "${WORK}/b1.txt")" != "something else" ]]; then
  die "step 1: file B was touched"
fi

# step 2: the same with --fix
run "./b1.txt" --fix
if [[ "${STATUS}" != "0" ]]; then
  die "step 2: --fix should succeed"
fi
if [[ "${OUTPUT}" != *"Replaced file B with hardlink to file A"* || "${OUTPUT}" != *"FIXED"*": Content of file B did not match content of file A"* ]]; then
  die "step 2: expected 'Replaced file B' and 'FIXED: Content of file B did not match'"
fi
expect_hardlink "step 2" "b1.txt"
if [[ "$(cat "${WORK}/b1.txt")" != "content of A" ]]; then
  die "step 2: file B doesn't have the content of file A"
fi
if compgen -G "${WORK}/*hardlink_tmp*" > /dev/null; then
  die "step 2: temporary file left behind"
fi

# step 3: --fix again
run "./b1.txt" --fix
if [[ "${STATUS}" != "0" || "${OUTPUT}" != *"Already linked"* || "${OUTPUT}" == *"CHANGED"* || "${OUTPUT}" == *"FIXED"* ]]; then
  die "step 3: second --fix should report 'Already linked', no CHANGED, no FIXED"
fi

# step 4: file A replaced with a new file (what editors saving through temporary file and git do) - B goes stale
echo "new content of A" > "${WORK}/a.tmp"
mv "${WORK}/a.tmp" "${WORK}/a.txt"
if [[ "$(inode "${WORK}/a.txt")" == "$(inode "${WORK}/b1.txt")" || "$(cat "${WORK}/b1.txt")" != "content of A" ]]; then
  die "step 4: test setup - B should be a stale separate file now"
fi
run "./b1.txt"
if [[ "${STATUS}" != "1" ]]; then
  die "step 4: stale B without --fix should be an error"
fi
run "./b1.txt" --fix
if [[ "${STATUS}" != "0" || "${OUTPUT}" != *"FIXED"* ]]; then
  die "step 4: --fix should relink stale B"
fi
expect_hardlink "step 4" "b1.txt"
if [[ "$(cat "${WORK}/b1.txt")" != "new content of A" ]]; then
  die "step 4: B doesn't have the new content of file A"
fi

# step 5: broken symlink
ln -s "./does-not-exist.txt" "${WORK}/b5.txt"
run "./b5.txt" --fix
if [[ "${STATUS}" != "0" || "${OUTPUT}" != *"Replaced symlink B with hardlink to file A"* || "${OUTPUT}" != *"FIXED"*": Path B was a broken symlink (pointed to \"./does-not-exist.txt\")"* ]]; then
  die "step 5: broken symlink should be replaced with --fix"
fi
expect_hardlink "step 5" "b5.txt"

# step 6: symlink to a directory
mkdir -p "${WORK}/somedir"
echo "keep me" > "${WORK}/somedir/keep.txt"
ln -s "./somedir" "${WORK}/b6.txt"
run "./b6.txt" --fix
if [[ "${STATUS}" != "0" || "${OUTPUT}" != *"FIXED"*": Path B was a symlink leading to something which is not a regular file (pointed to \"./somedir\")"* ]]; then
  die "step 6: symlink to a directory should be replaced with --fix"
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
run "./b7.txt" --fix
if [[ "${STATUS}" != "0" || "${OUTPUT}" != *"Replaced symlink B with hardlink to file A"* || "${OUTPUT}" != *"FIXED"*": Content of file B did not match content of file A"* ]]; then
  die "step 7: symlink to a file with other content should be replaced with --fix"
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
    die "step 8: not readable B without --fix should be an error"
  fi
  run "./b8.txt" --fix
  if [[ "${STATUS}" != "0" || "${OUTPUT}" != *"FIXED"*": File B was not readable (its content was not compared with file A)"* ]]; then
    die "step 8: not readable B should be replaced with --fix"
  fi
  expect_hardlink "step 8" "b8.txt"
fi

# step 9: nothing to fix - B missing (also in missing directory) and B with the same content
cp "${WORK}/a.txt" "${WORK}/b9same.txt"
cat <<EOF > "${WORK}/config.md"
<!-- prettier-ignore-start -->
./a.txt -> ./out/deep/b9.txt
./a.txt -> ./b9same.txt
<!-- prettier-ignore-end -->
EOF
run_config --fix
if [[ "${STATUS}" != "0" || "${OUTPUT}" == *"FIXED"* || "$(count "CHANGED")" != "2" ]]; then
  die "step 9: missing B and B with the same content should be linked without FIXED"
fi
expect_hardlink "step 9" "out/deep/b9.txt"
expect_hardlink "step 9" "b9same.txt"

# step 10: the same pair twice - fixed (and reported) once
echo "stale" > "${WORK}/b10.txt"
cat <<EOF > "${WORK}/config.md"
<!-- prettier-ignore-start -->
./a.txt -> ./b10.txt
./a.txt -> ./b10.txt
<!-- prettier-ignore-end -->
EOF
run_config --fix
if [[ "${STATUS}" != "0" || "$(count "FIXED")" != "1" || "$(count "Already linked")" != "1" ]]; then
  die "step 10: the same pair twice should be fixed once and then 'Already linked'"
fi
expect_hardlink "step 10" "b10.txt"

# step 11: two phases - error in one pair means nothing is fixed in the other
echo "stale 11" > "${WORK}/b11.txt"
cat <<EOF > "${WORK}/config.md"
<!-- prettier-ignore-start -->
./a.txt -> ./b11.txt
./no-such-file.txt -> ./b11missing.txt
<!-- prettier-ignore-end -->
EOF
run_config --fix
if [[ "${STATUS}" != "1" || "${OUTPUT}" != *"File does not exist"* ]]; then
  die "step 11: missing file A should be an error also with --fix"
fi
if [[ "$(cat "${WORK}/b11.txt")" != "stale 11" || -e "${WORK}/b11missing.txt" ]]; then
  die "step 11: something was changed although validation failed"
fi

# step 12: real directory under path B is never replaced
mkdir -p "${WORK}/b12.txt"
echo "inside" > "${WORK}/b12.txt/inside.txt"
run "./b12.txt" --fix
if [[ "${STATUS}" != "1" || "${OUTPUT}" != *"Path is not a regular file"* ]]; then
  die "step 12: real directory under path B should be an error also with --fix"
fi
if [[ "$(cat "${WORK}/b12.txt/inside.txt")" != "inside" ]]; then
  die "step 12: directory under path B was touched"
fi

# step 13: --fix can't be mixed with --unlink nor --delete
run "./b1.txt" --fix --unlink
if [[ "${STATUS}" != "1" || "${OUTPUT}" != *"--fix flag cannot be used together with --unlink flag"* ]]; then
  die "step 13: --fix with --unlink should be an error"
fi
run "./b1.txt" --fix --delete
if [[ "${STATUS}" != "1" || "${OUTPUT}" != *"--delete flag cannot be used together with --unlink, --fix nor --gitignore flag"* ]]; then
  die "step 13: --fix with --delete should be an error"
fi
expect_hardlink "step 13" "b1.txt"

echo "040 passed"
