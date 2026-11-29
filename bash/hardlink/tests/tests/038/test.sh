# test 038: explicit notation - arrow vs file/directory mismatches are errors
#
# Purpose:
# Kind of link is chosen only by the arrow and file/directory only by "/" at the end of path A.
# Nothing is guessed - every mismatch between config and disk is an error with clear message:
#   - "dir/ -> link"    hardlink to a directory (declared with "/") is not possible
#   - "dir -> link"     hardlink, path A is a directory on disk
#   - "dir ~> link"     symlink, path A is a directory on disk but has no "/" at the end
#   - "dir ~~> link"    the same for absolute symlink
#   - "file/ ~~> link"  symlink, path A ends with "/" but is a file on disk
#   - "file ~> link/"   path B ends with "/" but path A doesn't
#   - the same path B with the same path A but different arrows
#   - removed option --absolute-symlink-dir points to "~~>"
# No config.md next to this test - every case generates its own config in work/ directory.
#
# Expected result (every case):
#   - exit code 1
#   - output contains expected message
#   - nothing is created on disk
#
# Usage:
# CALL="node $(pwd)/bash/hardlink/hardlink.ts" /bin/bash bash/hardlink/tests/tests/038/test.sh
# CALL="/bin/bash $(pwd)/bash/hardlink/hardlink.sh" /bin/bash bash/hardlink/tests/tests/038/test.sh

source "$(dirname "${BASH_SOURCE[0]:-${(%):-%x}}")/../../../../self.sh"

# CALL env var is required (command calling tested implementation), details in bash/hardlink/tests/call.sh
source "${_DIR}/../../call.sh"

_ROOT="$(cd "${_DIR}/../../../../.." && pwd)"

echo "Running 038: explicit notation errors..."

WORK="${_DIR}/work"

# remove everything this test created (also when it fails midway)
cleanup() {
  rm -rf "${WORK}"
}
trap cleanup EXIT
cleanup

mkdir -p "${WORK}/src_dir"
echo "content 038" > "${WORK}/a.txt"

# expect_fail <name of the case> <expected fragment of output> <pair> [extra hardlink.ts args...]
# more pairs can be given in one argument separated with new line
expect_fail() {
  local NAME="${1}"
  local EXPECTED="${2}"
  local PAIR="${3}"
  shift 3
  local OUTPUT
  local CODE="0"

  cat <<EOF > "${WORK}/config.md"
<!-- prettier-ignore-start -->
${PAIR}
<!-- prettier-ignore-end -->
EOF

  OUTPUT="$(${CALL} "${WORK}/config.md" "${@}" 2>&1)" || CODE="${?}"

  if [[ "${CODE}" != "1" ]]; then
    cat <<EEE
${0} error: case '${NAME}': expected exit code 1, got CODE=>${CODE}<
Output:
>${OUTPUT}<
EEE
    exit 1
  fi

  if [[ "${OUTPUT}" != *"${EXPECTED}"* ]]; then
    cat <<EEE
${0} error: case '${NAME}': expected message not found
Expected fragment:
>${EXPECTED}<
Output:
>${OUTPUT}<
EEE
    exit 1
  fi

  if compgen -G "${WORK}/link*" > /dev/null; then
    echo "${0} error: case '${NAME}': nothing should be created when validation fails"
    exit 1
  fi

  echo "   case '${NAME}' ok"
}

expect_fail "hardlink, path A declared as directory" \
  'Hardlink ("->") to a directory is not possible - use "~>" (relative symlink) or "~~>" (absolute symlink)' \
  './src_dir/ -> ./link'

expect_fail "hardlink, path A is a directory on disk" \
  'Path is a directory - hardlink ("->") to a directory is not possible' \
  './src_dir -> ./link'

expect_fail "relative symlink, directory without / at the end" \
  "Path is a directory but path A doesn't end with \"/\" - add \"/\" to the end of path A to link a directory" \
  './src_dir ~> ./link'

expect_fail "absolute symlink, directory without / at the end" \
  "Path is a directory but path A doesn't end with \"/\" - add \"/\" to the end of path A to link a directory" \
  '[dir](./src_dir) ~~> [link](./link)'

expect_fail "symlink, file with / at the end" \
  'Path is not a directory (path A ends with "/")' \
  './a.txt/ ~~> ./link'

expect_fail "symlink, path B with / at the end, path A without" \
  "Path B ends with \"/\" (directory) but path A doesn't" \
  './a.txt ~> ./link/'

expect_fail "the same pair with different arrows" \
  'Path B is used by more than one pair with different path A or different arrow: [./a.txt ->] and [./a.txt ~>]' \
  "./a.txt -> ./link.txt
./a.txt ~> ./link.txt"

expect_fail "removed option --absolute-symlink-dir" \
  'Option "--absolute-symlink-dir" was removed - use "~~>" arrow' \
  './src_dir/ ~> ./link' --absolute-symlink-dir

echo "038 passed"
