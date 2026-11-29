# test 021: directory pair with "~~>" arrow (absolute symlink)
#
# Purpose:
# With "~~>" arrow symlink B has to contain absolute path to directory A.
# Second run must just skip.
#
# Expected result:
#   - run 1: exit 0, readlink out/link == "<test dir>/src_dir"
#   - run 2: exit 0, "Already linked"
#
# Usage:
# CALL="node $(pwd)/bash/hardlink/hardlink.ts" /bin/bash bash/hardlink/tests/tests/021/test.sh
# CALL="/bin/bash $(pwd)/bash/hardlink/hardlink.sh" /bin/bash bash/hardlink/tests/tests/021/test.sh

source "$(dirname "${BASH_SOURCE[0]:-${(%):-%x}}")/../../../../self.sh"

# CALL env var is required (command calling tested implementation), details in bash/hardlink/tests/call.sh
source "${_DIR}/../../call.sh"

_ROOT="$(cd "${_DIR}/../../../../.." && pwd)"

echo "Running 021: directory pair with ~~> arrow (absolute symlink)..."

# remove everything this test created (also when it fails midway)
cleanup() {
  rm -rf "${_DIR}/src_dir" "${_DIR}/out"
}
trap cleanup EXIT
cleanup

# Prep
mkdir -p "${_DIR}/src_dir"

# run 1: create absolute symlink
if ! ${CALL} "${_DIR}/config.md" 2>&1; then
  echo "${0} error: hardlink.ts should succeed creating absolute symlink"
  exit 1
fi

TARGET="$(readlink "${_DIR}/out/link")"
if [ "${TARGET}" != "${_DIR}/src_dir" ]; then
  echo "${0} error: expected absolute symlink target '${_DIR}/src_dir', got '${TARGET}'"
  exit 1
fi

# run 2: same config again - should skip
OUTPUT="$(${CALL} "${_DIR}/config.md" 2>&1)"
STATUS="${?}"
echo "${OUTPUT}"

if [ "${STATUS}" != "0" ] || ! echo "${OUTPUT}" | grep -q "Already linked"; then
  echo "${0} error: second run should report 'Already linked'"
  exit 1
fi

echo "021 passed"
