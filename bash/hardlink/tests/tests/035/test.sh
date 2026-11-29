# test 035: pairs inside of multiple <!-- prettier-ignore-start --> ... <!-- prettier-ignore-end --> blocks
#
# Purpose:
# Pairs are accepted only inside of prettier ignore blocks (prettier would escape * and _ in paths otherwise).
# Config with arbitrary markdown before, between and after multiple blocks has to work,
# lines inside of a block which are not pairs are ignored.
#
# Expected result:
#   - exit code 0
#   - all three files B (from both blocks) are hardlinks to file A
#   - path with * and _ is used literally
#
# Usage:
# CALL="node $(pwd)/bash/hardlink/hardlink.ts" /bin/bash bash/hardlink/tests/tests/035/test.sh
# CALL="/bin/bash $(pwd)/bash/hardlink/hardlink.sh" /bin/bash bash/hardlink/tests/tests/035/test.sh

source "$(dirname "${BASH_SOURCE[0]:-${(%):-%x}}")/../../../../self.sh"

# CALL env var is required (command calling tested implementation), details in bash/hardlink/tests/call.sh
source "${_DIR}/../../call.sh"

_ROOT="$(cd "${_DIR}/../../../../.." && pwd)"

inode() {
  stat -f "%i" "${1}" 2>/dev/null || stat -c "%i" "${1}"
}

echo "Running 035: multiple prettier ignore blocks..."

# remove everything this test created (also when it fails midway)
cleanup() {
  rm -rf "${_DIR}/out" "${_DIR}/a.txt"
}
trap cleanup EXIT
cleanup

echo "content 035" > "${_DIR}/a.txt"

if ! ${CALL} "${_DIR}/config.md" 2>&1; then
  echo "${0} error: hardlink.ts should succeed"
  exit 1
fi

INODE_A="$(inode "${_DIR}/a.txt")"

for FILE in 'out/b1.txt' 'out/b2.txt' 'out/we*ird_name_.txt'; do
  if [[ ! -f "${_DIR}/${FILE}" ]]; then
    echo "${0} error: file B was not created FILE=>${FILE}<"
    exit 1
  fi
  INODE_B="$(inode "${_DIR}/${FILE}")"
  if [[ "${INODE_A}" != "${INODE_B}" ]]; then
    echo "${0} error: inode mismatch between A (${INODE_A}) and B (${INODE_B}) FILE=>${FILE}<"
    exit 1
  fi
done

echo "035 passed"
