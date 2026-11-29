
#
# Guard shared by all hardlink tests - not a test itself, it is sourced by:
#   bash/hardlink/tests/test.sh
#   bash/hardlink/tests/tests/[0-9]*/test.sh
#
# There are two implementations of the same tool (bash/hardlink/hardlink.ts and its pure bash port bash/hardlink/hardlink.sh)
# and one test suite for both. Env var CALL (required) is the command which calls the tested implementation,
# tests use it like this:
#
#   ${CALL} "${_DIR}/config.md" --pwd
#
# Usage - from the root of the project:
#
#   CALL="node $(pwd)/bash/hardlink/hardlink.ts" /bin/bash bash/hardlink/tests/test.sh
#   CALL="/bin/bash $(pwd)/bash/hardlink/hardlink.sh" /bin/bash bash/hardlink/tests/test.sh
#
#   # single test
#   CALL="node $(pwd)/bash/hardlink/hardlink.ts" /bin/bash bash/hardlink/tests/tests/001/test.sh
#   CALL="/bin/bash $(pwd)/bash/hardlink/hardlink.sh" /bin/bash bash/hardlink/tests/tests/001/test.sh
#
# Rules for CALL:
#   - last word has to be the ABSOLUTE path to the script (that's why $(pwd) above):
#     tests change working directory, and test 032 copies and symlinks that file
#   - everything before the last word is the interpreter (node, /bin/bash, ...)
#   - it is expanded without quotes (split on spaces), so no spaces inside of the path
#
# Without CALL (or with wrong one) it stops the test with exit code 1.
#

if [[ -z "${CALL}" ]]; then
  cat << EEE
${0} error: CALL env var is required - command calling tested implementation of hardlink, CALL=>${CALL}<

run from the root of the project:

  CALL="node \$(pwd)/bash/hardlink/hardlink.ts" /bin/bash ${0}
  CALL="/bin/bash \$(pwd)/bash/hardlink/hardlink.sh" /bin/bash ${0}

EEE
  exit 1
fi

# last word of CALL - path to the tested script
_CALL_SCRIPT="${CALL##* }"

if [[ "${_CALL_SCRIPT}" != /* || ! -f "${_CALL_SCRIPT}" ]]; then
  cat << EEE
${0} error: last word of CALL has to be absolute path to existing script (tests change working directory), CALL=>${CALL}<

run from the root of the project:

  CALL="node \$(pwd)/bash/hardlink/hardlink.ts" /bin/bash ${0}
  CALL="/bin/bash \$(pwd)/bash/hardlink/hardlink.sh" /bin/bash ${0}

EEE
  exit 1
fi
