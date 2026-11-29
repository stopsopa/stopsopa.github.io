# test 023: directory pair - path B is a regular file
#
# Expected result:
#   - exit 1 with "not a symlink" error
#   - file B left untouched
#
# Usage:
# CALL="node $(pwd)/bash/hardlink/hardlink.ts" /bin/bash bash/hardlink/tests/tests/023/test.sh
# CALL="/bin/bash $(pwd)/bash/hardlink/hardlink.sh" /bin/bash bash/hardlink/tests/tests/023/test.sh

source "$(dirname "${BASH_SOURCE[0]:-${(%):-%x}}")/../../../../self.sh"

# CALL env var is required (command calling tested implementation), details in bash/hardlink/tests/call.sh
source "${_DIR}/../../call.sh"

_ROOT="$(cd "${_DIR}/../../../../.." && pwd)"

echo "Running 023: directory pair - path B is a regular file..."

# remove everything this test created (also when it fails midway)
cleanup() {
  rm -rf "${_DIR}/src_dir" "${_DIR}/link"
}
trap cleanup EXIT
cleanup

# Prep
mkdir -p "${_DIR}/src_dir"
echo "i am a file" > "${_DIR}/link"

OUTPUT="$(${CALL} "${_DIR}/config.md" 2>&1)"
STATUS="${?}"
echo "${OUTPUT}"

if [ "${STATUS}" = "0" ]; then
  echo "${0} error: hardlink.ts should have exited with code 1 when path B is a regular file"
  exit 1
fi

if ! echo "${OUTPUT}" | grep -q "not a symlink"; then
  echo "${0} error: expected 'not a symlink' error"
  exit 1
fi

if [ -L "${_DIR}/link" ] || [ ! -f "${_DIR}/link" ]; then
  echo "${0} error: file B should stay untouched"
  exit 1
fi

echo "023 passed"
