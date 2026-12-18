# main test runner for hardlink tests
#
# Purpose:
# Runs all hardlink test suites in bash/hardlink/tests/tests/[0-9]*/test.sh sequentially.
# Exits with 0 if all pass, or 1 if any fail.
#
# The same suite tests both implementations: bash/hardlink/hardlink.ts and its pure bash port bash/hardlink/hardlink.sh.
# Env var CALL is required - command calling the tested implementation (rules: bash/hardlink/tests/call.sh).
# Without it this script (and every single test) fails with clear error.
#
# Usage (from the root of the project):
# NODE_OPTIONS= CALL="node $(pwd)/bash/hardlink/hardlink.ts" /bin/bash bash/hardlink/tests/test.sh
# CALL="/bin/bash $(pwd)/bash/hardlink/hardlink.sh" /bin/bash bash/hardlink/tests/test.sh

REVERSE="$(printf '\033[7m')"
RESET="$(printf '\033[0m')"

source "$(dirname "${BASH_SOURCE[0]:-${(%):-%x}}")/../../self.sh"

# CALL env var is required (command calling tested implementation), details in bash/hardlink/tests/call.sh
source "${_DIR}/call.sh"

# every test is a separate process - make sure CALL reaches it also when it was not exported
export CALL

echo "Starting hardlink test suite (CALL=>${CALL}<)..."

set -e

echo "${REVERSE}tests/001/test.sh${RESET}"
/bin/bash "${_DIR}/tests/001/test.sh"

echo "${REVERSE}tests/002/test.sh${RESET}"
/bin/bash "${_DIR}/tests/002/test.sh"

echo "${REVERSE}tests/003/test.sh${RESET}"
/bin/bash "${_DIR}/tests/003/test.sh"

echo "${REVERSE}tests/004/test.sh${RESET}"
/bin/bash "${_DIR}/tests/004/test.sh"

echo "${REVERSE}tests/005/test.sh${RESET}"
/bin/bash "${_DIR}/tests/005/test.sh"

echo "${REVERSE}tests/006/test.sh${RESET}"
/bin/bash "${_DIR}/tests/006/test.sh"

echo "${REVERSE}tests/007/test.sh${RESET}"
/bin/bash "${_DIR}/tests/007/test.sh"

echo "${REVERSE}tests/008/test.sh${RESET}"
/bin/bash "${_DIR}/tests/008/test.sh"

echo "${REVERSE}tests/009/test.sh${RESET}"
/bin/bash "${_DIR}/tests/009/test.sh"

echo "${REVERSE}tests/010/test.sh${RESET}"
/bin/bash "${_DIR}/tests/010/test.sh"

echo "${REVERSE}tests/011/test.sh${RESET}"
/bin/bash "${_DIR}/tests/011/test.sh"

echo "${REVERSE}tests/012/test.sh${RESET}"
/bin/bash "${_DIR}/tests/012/test.sh"

echo "${REVERSE}tests/013/test.sh${RESET}"
/bin/bash "${_DIR}/tests/013/test.sh"

echo "${REVERSE}tests/014/test.sh${RESET}"
/bin/bash "${_DIR}/tests/014/test.sh"

echo "${REVERSE}tests/015/test.sh${RESET}"
/bin/bash "${_DIR}/tests/015/test.sh"

echo "${REVERSE}tests/016/test.sh${RESET}"
/bin/bash "${_DIR}/tests/016/test.sh"

echo "${REVERSE}tests/017/test.sh${RESET}"
/bin/bash "${_DIR}/tests/017/test.sh"

echo "${REVERSE}tests/018/test.sh${RESET}"
/bin/bash "${_DIR}/tests/018/test.sh"

echo "${REVERSE}tests/019/test.sh${RESET}"
/bin/bash "${_DIR}/tests/019/test.sh"

echo "${REVERSE}tests/020/test.sh${RESET}"
/bin/bash "${_DIR}/tests/020/test.sh"

echo "${REVERSE}tests/021/test.sh${RESET}"
/bin/bash "${_DIR}/tests/021/test.sh"

echo "${REVERSE}tests/022/test.sh${RESET}"
/bin/bash "${_DIR}/tests/022/test.sh"

echo "${REVERSE}tests/023/test.sh${RESET}"
/bin/bash "${_DIR}/tests/023/test.sh"

echo "${REVERSE}tests/024/test.sh${RESET}"
/bin/bash "${_DIR}/tests/024/test.sh"

echo "${REVERSE}tests/025/test.sh${RESET}"
/bin/bash "${_DIR}/tests/025/test.sh"

echo "${REVERSE}tests/026/test.sh${RESET}"
/bin/bash "${_DIR}/tests/026/test.sh"

echo "${REVERSE}tests/027/test.sh${RESET}"
/bin/bash "${_DIR}/tests/027/test.sh"

echo "${REVERSE}tests/028/test.sh${RESET}"
/bin/bash "${_DIR}/tests/028/test.sh"

echo "${REVERSE}tests/029/test.sh${RESET}"
/bin/bash "${_DIR}/tests/029/test.sh"

echo "${REVERSE}tests/030/test.sh${RESET}"
/bin/bash "${_DIR}/tests/030/test.sh"

echo "${REVERSE}tests/031/test.sh${RESET}"
/bin/bash "${_DIR}/tests/031/test.sh"

echo "${REVERSE}tests/032/test.sh${RESET}"
/bin/bash "${_DIR}/tests/032/test.sh"

echo "${REVERSE}tests/033/test.sh${RESET}"
/bin/bash "${_DIR}/tests/033/test.sh"

echo "${REVERSE}tests/034/test.sh${RESET}"
/bin/bash "${_DIR}/tests/034/test.sh"

echo "${REVERSE}tests/035/test.sh${RESET}"
/bin/bash "${_DIR}/tests/035/test.sh"

echo "${REVERSE}tests/036/test.sh${RESET}"
/bin/bash "${_DIR}/tests/036/test.sh"

echo "${REVERSE}tests/037/test.sh${RESET}"
/bin/bash "${_DIR}/tests/037/test.sh"

echo "${REVERSE}tests/038/test.sh${RESET}"
/bin/bash "${_DIR}/tests/038/test.sh"

echo "${REVERSE}tests/039/test.sh${RESET}"
/bin/bash "${_DIR}/tests/039/test.sh"

echo "${REVERSE}tests/040/test.sh${RESET}"
/bin/bash "${_DIR}/tests/040/test.sh"

echo "${REVERSE}tests/041/test.sh${RESET}"
/bin/bash "${_DIR}/tests/041/test.sh"

echo "${REVERSE}tests/042/test.sh${RESET}"
/bin/bash "${_DIR}/tests/042/test.sh"

echo "${REVERSE}tests/043/test.sh${RESET}"
/bin/bash "${_DIR}/tests/043/test.sh"

cat <<EEE

    🎉 All hardlink tests passed!

EEE
