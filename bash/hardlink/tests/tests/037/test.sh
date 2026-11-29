# test 037: symlinks to files - "~>" (relative) and "~~>" (absolute)
#
# Purpose:
# Symlink arrows work for files the same way as for directories (path A without "/" at the end = file).
# No config.md next to this test - every step generates its own config in work/ directory.
#
# Steps and expected results:
#   1. "~>"  B missing                         -> relative symlinks created (also in missing nested directory)
#   2. "~>"  again                             -> "Already linked", nothing CHANGED
#   3. "~~>" over relative symlink             -> replaced with absolute symlink
#   4. "->"  over symlink                      -> replaced with real hardlink
#   5. "~>"  over hardlink                     -> replaced with relative symlink
#   6. "~>"  B is regular file, other content  -> exit 1, file B untouched
#   7. "~>"  B is symlink pointing elsewhere   -> exit 1, symlink untouched
#
# Usage:
# CALL="node $(pwd)/bash/hardlink/hardlink.ts" /bin/bash bash/hardlink/tests/tests/037/test.sh
# CALL="/bin/bash $(pwd)/bash/hardlink/hardlink.sh" /bin/bash bash/hardlink/tests/tests/037/test.sh

source "$(dirname "${BASH_SOURCE[0]:-${(%):-%x}}")/../../../../self.sh"

# CALL env var is required (command calling tested implementation), details in bash/hardlink/tests/call.sh
source "${_DIR}/../../call.sh"

_ROOT="$(cd "${_DIR}/../../../../.." && pwd)"

inode() {
  stat -f "%i" "${1}" 2>/dev/null || stat -c "%i" "${1}"
}

echo "Running 037: symlinks to files (~> and ~~>)..."

WORK="${_DIR}/work"

# remove everything this test created (also when it fails midway)
cleanup() {
  rm -rf "${WORK}"
}
trap cleanup EXIT
cleanup

mkdir -p "${WORK}"
# physical path - on macOS temp-like locations might be symlinked, absolute symlink target is compared below
WORK="$(cd "${WORK}" && pwd -P)"
echo "content 037" > "${WORK}/a.txt"

OUTPUT=""
STATUS="0"

# run_config <arrow>
# generates config with given arrow for both pairs and runs hardlink.ts, result in OUTPUT and STATUS
run_config() {
  local ARROW="${1}"

  cat <<EOF > "${WORK}/config.md"
<!-- prettier-ignore-start -->
./a.txt ${ARROW} ./b.txt
[a](./a.txt) ${ARROW} [deep b](./out/deep/b.txt)
<!-- prettier-ignore-end -->
EOF

  STATUS="0"
  OUTPUT="$(${CALL} "${WORK}/config.md" 2>&1)" || STATUS="${?}"
  echo "${OUTPUT}"
}

# expect_symlink <path relative to work dir> <expected content of the symlink>
expect_symlink() {
  local FILE="${WORK}/${1}"
  local EXPECTED="${2}"
  local TARGET

  if [[ ! -L "${FILE}" ]]; then
    echo "${0} error: expected symlink FILE=>${FILE}<"
    exit 1
  fi
  TARGET="$(readlink "${FILE}")"
  if [[ "${TARGET}" != "${EXPECTED}" ]]; then
    echo "${0} error: wrong target of symlink FILE=>${FILE}< TARGET=>${TARGET}< EXPECTED=>${EXPECTED}<"
    exit 1
  fi
  if [[ "$(cat "${FILE}")" != "content 037" ]]; then
    echo "${0} error: symlink doesn't lead to content of file A FILE=>${FILE}<"
    exit 1
  fi
}

# step 1: relative symlinks created
run_config "~>"
if [[ "${STATUS}" != "0" ]]; then
  echo "${0} error: step 1: hardlink.ts should succeed STATUS=>${STATUS}<"
  exit 1
fi
expect_symlink "b.txt" "a.txt"
expect_symlink "out/deep/b.txt" "../../a.txt"

# step 2: second run skips
run_config "~>"
if [[ "${STATUS}" != "0" || "${OUTPUT}" != *"Already linked"* || "${OUTPUT}" == *"CHANGED"* ]]; then
  echo "${0} error: step 2: second run should report 'Already linked' and no CHANGED"
  exit 1
fi

# step 3: relative -> absolute
run_config "~~>"
if [[ "${STATUS}" != "0" || "${OUTPUT}" != *"CHANGED"* ]]; then
  echo "${0} error: step 3: '~~>' should replace relative symlinks with absolute ones"
  exit 1
fi
expect_symlink "b.txt" "${WORK}/a.txt"
expect_symlink "out/deep/b.txt" "${WORK}/a.txt"

# step 4: symlink -> hardlink
run_config "->"
if [[ "${STATUS}" != "0" || "${OUTPUT}" != *"CHANGED"* ]]; then
  echo "${0} error: step 4: '->' should replace symlinks with hardlinks"
  exit 1
fi
for FILE in "b.txt" "out/deep/b.txt"; do
  if [[ -L "${WORK}/${FILE}" || "$(inode "${WORK}/a.txt")" != "$(inode "${WORK}/${FILE}")" ]]; then
    echo "${0} error: step 4: expected real hardlink FILE=>${FILE}<"
    exit 1
  fi
done

# step 5: hardlink -> relative symlink
run_config "~>"
if [[ "${STATUS}" != "0" || "${OUTPUT}" != *"Replaced file B with symlink"* ]]; then
  echo "${0} error: step 5: '~>' should replace hardlinks with symlinks"
  exit 1
fi
expect_symlink "b.txt" "a.txt"
expect_symlink "out/deep/b.txt" "../../a.txt"

# step 6: B is a regular file with different content
rm "${WORK}/b.txt"
echo "something else" > "${WORK}/b.txt"
run_config "~>"
if [[ "${STATUS}" != "1" || "${OUTPUT}" != *"content does not match content of file A"* ]]; then
  echo "${0} error: step 6: file B with different content should be an error STATUS=>${STATUS}<"
  exit 1
fi
if [[ -L "${WORK}/b.txt" || "$(cat "${WORK}/b.txt")" != "something else" ]]; then
  echo "${0} error: step 6: file B should stay untouched"
  exit 1
fi

# step 7: B is a symlink pointing elsewhere
rm "${WORK}/b.txt"
echo "other" > "${WORK}/other.txt"
ln -s "other.txt" "${WORK}/b.txt"
run_config "~>"
if [[ "${STATUS}" != "1" || "${OUTPUT}" != *"but expected"* ]]; then
  echo "${0} error: step 7: symlink B pointing elsewhere should be an error STATUS=>${STATUS}<"
  exit 1
fi
if [[ "$(readlink "${WORK}/b.txt")" != "other.txt" ]]; then
  echo "${0} error: step 7: symlink B should stay untouched"
  exit 1
fi

echo "037 passed"
