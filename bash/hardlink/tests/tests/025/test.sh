# test 025: mixed pair - path B ends with "/" but path A doesn't
#
# Purpose:
# Most likely operator forgot "/" at the end of path A. Instead of guessing, report error.
#
# Expected result:
#   - exit 1 with 'ends with "/"' error
#   - nothing created
#
# Usage:
# CALL="node $(pwd)/bash/hardlink/hardlink.ts" /bin/bash bash/hardlink/tests/tests/025/test.sh
# CALL="/bin/bash $(pwd)/bash/hardlink/hardlink.sh" /bin/bash bash/hardlink/tests/tests/025/test.sh

source "$(dirname "${BASH_SOURCE[0]:-${(%):-%x}}")/../../../../self.sh"

# CALL env var is required (command calling tested implementation), details in bash/hardlink/tests/call.sh
source "${_DIR}/../../call.sh"

_ROOT="$(cd "${_DIR}/../../../../.." && pwd)"

echo "Running 025: mixed pair - path B ends with '/' but path A doesn't..."

# remove everything this test created (also when it fails midway)
cleanup() {
  rm -rf "${_DIR}/a.txt" "${_DIR}/out_dir"
}
trap cleanup EXIT
cleanup

# Prep
echo "content a" > "${_DIR}/a.txt"

OUTPUT="$(${CALL} "${_DIR}/config.md" 2>&1)"
STATUS="${?}"
echo "${OUTPUT}"

if [ "${STATUS}" = "0" ]; then
  echo "${0} error: hardlink.ts should have exited with code 1 for mixed pair"
  exit 1
fi

if ! echo "${OUTPUT}" | grep -q 'ends with "/"'; then
  echo "${0} error: expected 'ends with \"/\"' error"
  exit 1
fi

if [ -e "${_DIR}/out_dir" ]; then
  echo "${0} error: nothing should be created for mixed pair"
  exit 1
fi

echo "025 passed"
