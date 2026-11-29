# test 001: basic creation of hardlink when B does not exist
#
# Purpose:
# Tests that hardlink.ts resolves relative to config.md directory by default,
# and creates a hardlink when target file B does not exist.
#
# Usage:
# CALL="node $(pwd)/bash/hardlink/hardlink.ts" /bin/bash bash/hardlink/tests/tests/001/test.sh
# CALL="/bin/bash $(pwd)/bash/hardlink/hardlink.sh" /bin/bash bash/hardlink/tests/tests/001/test.sh

source "$(dirname "${BASH_SOURCE[0]:-${(%):-%x}}")/../../../../self.sh"

# CALL env var is required (command calling tested implementation), details in bash/hardlink/tests/call.sh
source "${_DIR}/../../call.sh"

_ROOT="$(cd "${_DIR}/../../../../.." && pwd)"

echo "Running 001: basic creation..."

# Cleanup & prep
rm -f "${_DIR}/b.txt"
echo "hello world" > "${_DIR}/a.txt"

${CALL} "${_DIR}/config.md"

if [[ ! -f "${_DIR}/b.txt" ]]; then
  echo "${0} error: file B was not created"
  exit 1
fi

INODE_A="$(stat -f "%i" "${_DIR}/a.txt" 2>/dev/null || stat -c "%i" "${_DIR}/a.txt")"
INODE_B="$(stat -f "%i" "${_DIR}/b.txt" 2>/dev/null || stat -c "%i" "${_DIR}/b.txt")"

if [[ "${INODE_A}" != "${INODE_B}" ]]; then
  echo "${0} error: inode mismatch between A (${INODE_A}) and B (${INODE_B})"
  exit 1
fi

# Cleanup
rm -f "${_DIR}/a.txt" "${_DIR}/b.txt"

echo "001 passed"
