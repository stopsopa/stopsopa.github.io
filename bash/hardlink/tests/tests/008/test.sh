# test 008: validation failure when path A does not exist
#
# Purpose:
# Tests that hardlink.ts checks if path A exists, and fails with an error when path A is missing.
#
# Expected result:
# hardlink.ts prints validation error for file A and exits with code 1.
#
# Usage:
# CALL="node $(pwd)/bash/hardlink/hardlink.ts" /bin/bash bash/hardlink/tests/tests/008/test.sh
# CALL="/bin/bash $(pwd)/bash/hardlink/hardlink.sh" /bin/bash bash/hardlink/tests/tests/008/test.sh
# NODE_OPTIONS= CALL="node $(pwd)/bash/hardlink/hardlink.ts" /bin/bash bash/hardlink/tests/tests/008/test.sh

source "$(dirname "${BASH_SOURCE[0]:-${(%):-%x}}")/../../../../self.sh"

# CALL env var is required (command calling tested implementation), details in bash/hardlink/tests/call.sh
source "${_DIR}/../../call.sh"

_ROOT="$(cd "${_DIR}/../../../../.." && pwd)"

echo "Running 008: validation failure when path A missing..."

rm -f "${_DIR}/missing_a.txt" "${_DIR}/b.txt"

if ${CALL} "${_DIR}/config.md" 2>&1; then
  echo "${0} error: hardlink.ts should have exited with code 1 when path A does not exist"
  exit 1
fi

echo "008 passed"
