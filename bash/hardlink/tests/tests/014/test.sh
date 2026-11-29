# test 014: validation failure when parent path of file B is a file, not a directory
#
# Purpose:
# When the parent of file B (or its nearest existing ancestor, when parent dirs still have to be created)
# is a regular file, neither mkdir nor link can succeed - validation has to catch it.
#
# Steps:
#   1. blocker.txt is a regular file
#   2. config.md has two lines:
#      - a.txt -> blocker.txt/b.txt        (existing parent is a file)
#      - a.txt -> blocker.txt/deep/b.txt   (parent missing, nearest existing ancestor is a file)
#   3. expect exit 1 and "is not a directory" error reported for both lines
#
# Usage:
# CALL="node $(pwd)/bash/hardlink/hardlink.ts" /bin/bash bash/hardlink/tests/tests/014/test.sh
# CALL="/bin/bash $(pwd)/bash/hardlink/hardlink.sh" /bin/bash bash/hardlink/tests/tests/014/test.sh

source "$(dirname "${BASH_SOURCE[0]:-${(%):-%x}}")/../../../../self.sh"

# CALL env var is required (command calling tested implementation), details in bash/hardlink/tests/call.sh
source "${_DIR}/../../call.sh"

_ROOT="$(cd "${_DIR}/../../../../.." && pwd)"

echo "Running 014: validation failure when parent path of file B is a file..."

# remove everything this test created (also when it fails midway)
cleanup() {
  rm -rf "${_DIR}/a.txt" "${_DIR}/blocker.txt"
}
trap cleanup EXIT
cleanup

# Prep
echo "content a" > "${_DIR}/a.txt"
echo "i am a file, not a directory" > "${_DIR}/blocker.txt"

OUTPUT="$(${CALL} "${_DIR}/config.md" 2>&1)"
STATUS="${?}"
echo "${OUTPUT}"

if [ "${STATUS}" = "0" ]; then
  echo "${0} error: hardlink.ts should have exited with code 1 when parent path of file B is a file"
  exit 1
fi

COUNT="$(echo "${OUTPUT}" | grep -c "is not a directory")"
if [ "${COUNT}" != "2" ]; then
  echo "${0} error: expected 'is not a directory' error for both lines, got ${COUNT}"
  exit 1
fi

echo "014 passed"
