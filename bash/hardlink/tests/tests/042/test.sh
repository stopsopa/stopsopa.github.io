# test 042: --delete - remove path B of every pair
#
# Purpose:
# --delete removes what is under path B (regular file, hardlink, symlink - never what the symlink points to),
# links nothing, never touches path A. Typical use: delete and run again without it to link from scratch.
# No config.md next to this test - every step generates its own config in work/ directory.
#
# Steps and expected results:
#   1. hardlink, relative and absolute symlink to file, symlink to directory, stale copy, broken symlink
#                                                    -> all B removed, A and directory A (with content) intact,
#                                                       parent directories of B left in place
#   2. --delete again                                -> "Nothing to delete", no DELETED, exit 0
#   3. run without --delete                          -> everything linked again (stale copy too)
#   4. path A missing                                -> B removed anyway (path A is not checked)
#   5. B is a real directory                         -> exit 1, nothing removed (also B of the valid pair)
#   6. B is the same path as A / leads to A through symlinked directory -> exit 1, file A still exists
#   7. parent of B not writable (skipped as root)    -> exit 1, nothing removed
#   8. --delete with --unlink / --aggressive / --gitignore / --template -> exit 1, nothing removed
#
# Usage:
# CALL="node $(pwd)/bash/hardlink/hardlink.ts" /bin/bash bash/hardlink/tests/tests/042/test.sh
# CALL="/bin/bash $(pwd)/bash/hardlink/hardlink.sh" /bin/bash bash/hardlink/tests/tests/042/test.sh

source "$(dirname "${BASH_SOURCE[0]:-${(%):-%x}}")/../../../../self.sh"

# CALL env var is required (command calling tested implementation), details in bash/hardlink/tests/call.sh
source "${_DIR}/../../call.sh"

_ROOT="$(cd "${_DIR}/../../../../.." && pwd)"

inode() {
  stat -f "%i" "${1}" 2>/dev/null || stat -c "%i" "${1}"
}

echo "Running 042: --delete..."

WORK="${_DIR}/work"

# remove everything this test created (also when it fails midway)
cleanup() {
  chmod -R u+rwx "${WORK}" 2> /dev/null
  rm -rf "${WORK}"
}
trap cleanup EXIT
cleanup

mkdir -p "${WORK}/dir"
echo "content of A" > "${WORK}/a.txt"
echo "in dir" > "${WORK}/dir/file.txt"

OUTPUT=""
STATUS="0"

# write_all: config with all kinds of pairs (also quoted path with space and markdown link)
write_all() {
  cat <<EOF > "${WORK}/config.md"
text above

<!-- prettier-ignore-start -->
./a.txt -> ./h.txt
./a.txt ~> ./s.txt
./a.txt ~~> ./out/abs.txt
./dir/ ~> ./out/link
[a](./a.txt) -> "./out/deep/stale copy.txt"
./a.txt -> ./broken.txt
<!-- prettier-ignore-end -->
EOF
}

# write_pairs <pair> [pair...]: config with given pairs, one per line
write_pairs() {
  {
    echo "<!-- prettier-ignore-start -->"
    printf '%s\n' "${@}"
    echo "<!-- prettier-ignore-end -->"
  } > "${WORK}/config.md"
}

# run_config [extra args...]
# runs tested script with ${WORK}/config.md, result in OUTPUT and STATUS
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

# count <fragment>   how many lines of OUTPUT contain the fragment
count() {
  printf '%s\n' "${OUTPUT}" | grep -c -F -- "${1}"
}

# sources have to survive everything
expect_sources() {
  if [[ "$(cat "${WORK}/a.txt" 2> /dev/null)" != "content of A" ]]; then
    die "${1}: file A is gone or changed"
  fi
  if [[ ! -d "${WORK}/dir" || -L "${WORK}/dir" || "$(cat "${WORK}/dir/file.txt" 2> /dev/null)" != "in dir" ]]; then
    die "${1}: directory A or its content is gone or changed"
  fi
}

# step 1: link everything, then make one copy stale and one path B a broken symlink, then --delete
write_all
run_config
if [[ "${STATUS}" != "0" ]]; then
  die "step 1: test setup - linking should succeed"
fi
rm "${WORK}/out/deep/stale copy.txt" "${WORK}/broken.txt"
echo "stale" > "${WORK}/out/deep/stale copy.txt"
ln -s "./nowhere.txt" "${WORK}/broken.txt"

run_config --delete
if [[ "${STATUS}" != "0" ]]; then
  die "step 1: --delete should succeed"
fi
for FILE in "h.txt" "s.txt" "out/abs.txt" "out/link" "out/deep/stale copy.txt" "broken.txt"; do
  if [[ -e "${WORK}/${FILE}" || -L "${WORK}/${FILE}" ]]; then
    die "step 1: path B was not removed FILE=>${FILE}<"
  fi
done
expect_sources "step 1"
if [[ ! -d "${WORK}/out/deep" ]]; then
  die "step 1: parent directories of path B should stay"
fi
if [[ "$(count "DELETED")" != "6" || "$(count "Removed file B")" != "2" || "$(count "Removed symlink B")" != "4" ]]; then
  die "step 1: expected 6 x DELETED (2 files, 4 symlinks)"
fi
if [[ "${OUTPUT}" == *"CHANGED"* ]]; then
  die "step 1: --delete should link nothing"
fi

# step 2: again - nothing to delete
run_config --delete
if [[ "${STATUS}" != "0" || "${OUTPUT}" == *"DELETED"* || "$(count "Nothing to delete (path B does not exist)")" != "6" ]]; then
  die "step 2: second --delete should report 'Nothing to delete' 6 times"
fi
expect_sources "step 2"

# step 3: link from scratch
run_config
if [[ "${STATUS}" != "0" || "$(count "CHANGED")" != "6" ]]; then
  die "step 3: linking after --delete should create everything"
fi
if [[ "$(inode "${WORK}/a.txt")" != "$(inode "${WORK}/out/deep/stale copy.txt")" || "$(inode "${WORK}/a.txt")" != "$(inode "${WORK}/broken.txt")" ]]; then
  die "step 3: copies are not hardlinks of file A"
fi
if [[ "$(readlink "${WORK}/out/link")" != "../dir" || "$(cat "${WORK}/out/link/file.txt")" != "in dir" ]]; then
  die "step 3: symlink to directory A was not created"
fi

# step 4: path A doesn't exist - path B is removed anyway
echo "orphan" > "${WORK}/orphan.txt"
write_pairs "./no-such-file.txt -> ./orphan.txt"
run_config --delete
if [[ "${STATUS}" != "0" || -e "${WORK}/orphan.txt" || "${OUTPUT}" != *"Removed file B"* ]]; then
  die "step 4: path B should be removed also when path A doesn't exist"
fi

# step 5: real directory under path B - error, and nothing is removed
mkdir -p "${WORK}/realdir"
echo "inside" > "${WORK}/realdir/inside.txt"
write_pairs "./a.txt -> ./h.txt" "./dir/ ~> ./realdir"
run_config --delete
if [[ "${STATUS}" != "1" || "${OUTPUT}" != *"Path is a real directory - --delete removes only files and symlinks, remove it manually"* ]]; then
  die "step 5: real directory under path B should be an error"
fi
if [[ "$(cat "${WORK}/realdir/inside.txt")" != "inside" || ! -f "${WORK}/h.txt" ]]; then
  die "step 5: something was removed although validation failed"
fi

# step 6: path B is path A
write_pairs "./a.txt -> ./a.txt"
run_config --delete
if [[ "${STATUS}" != "1" || "${OUTPUT}" != *"Path B is the same file as path A - deleting it would delete the source"* ]]; then
  die "step 6: path B equal to path A should be an error"
fi
expect_sources "step 6"
# ... also through a symlinked directory: ./alias/a.txt is ./a.txt
ln -s "." "${WORK}/alias"
write_pairs "./a.txt -> ./alias/a.txt"
run_config --delete
if [[ "${STATUS}" != "1" || "${OUTPUT}" != *"Path B is the same file as path A - deleting it would delete the source"* ]]; then
  die "step 6: path B leading to path A through symlinked directory should be an error"
fi
expect_sources "step 6 (alias)"
rm "${WORK}/alias"

# step 7: parent directory of path B not writable (root can write everywhere - skipped)
if [[ "$(id -u)" == "0" ]]; then
  echo "   step 7 skipped (running as root)"
else
  mkdir -p "${WORK}/locked"
  ln "${WORK}/a.txt" "${WORK}/locked/b.txt"
  chmod 555 "${WORK}/locked"
  write_pairs "./a.txt -> ./h.txt" "./a.txt -> ./locked/b.txt"
  run_config --delete
  chmod 755 "${WORK}/locked"
  if [[ "${STATUS}" != "1" || "${OUTPUT}" != *"is not writable (needed to delete path B)"* ]]; then
    die "step 7: not writable parent of path B should be an error"
  fi
  if [[ ! -f "${WORK}/locked/b.txt" || ! -f "${WORK}/h.txt" ]]; then
    die "step 7: something was removed although validation failed"
  fi
fi

# step 8: --delete can't be mixed with other modes
touch "${WORK}/.gitignore"
write_pairs "./a.txt -> ./h.txt"
run_config --delete --unlink
if [[ "${STATUS}" != "1" || "${OUTPUT}" != *"--delete flag cannot be used together with --unlink, --aggressive nor --gitignore flag"* ]]; then
  die "step 8: --delete with --unlink should be an error"
fi
run_config --delete --aggressive
if [[ "${STATUS}" != "1" || "${OUTPUT}" != *"--delete flag cannot be used together with --unlink, --aggressive nor --gitignore flag"* ]]; then
  die "step 8: --delete with --aggressive should be an error"
fi
run_config --delete --gitignore "${WORK}/.gitignore"
if [[ "${STATUS}" != "1" || "${OUTPUT}" != *"--delete flag cannot be used together with --unlink, --aggressive nor --gitignore flag"* ]]; then
  die "step 8: --delete with --gitignore should be an error"
fi
STATUS="0"
OUTPUT="$(cd "${WORK}" && ${CALL} --template --delete 2>&1)" || STATUS="${?}"
if [[ "${STATUS}" != "1" || "${OUTPUT}" != *"--template cannot be used together with config file nor with other options"* ]]; then
  die "step 8: --template with --delete should be an error"
fi
if [[ ! -f "${WORK}/h.txt" || -e "${WORK}/hardlink.md" ]]; then
  die "step 8: something was changed although options were refused"
fi
expect_sources "step 8"

echo "042 passed"
