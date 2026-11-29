# test 036: anomalies around <!-- prettier-ignore-start --> ... <!-- prettier-ignore-end --> blocks
#
# Purpose:
# Every pair has to be inside of a prettier ignore block. Any anomaly is an error of the whole config:
#   - no blocks at all
#   - pair above the first block
#   - pair below the last block
#   - pair between two blocks
#   - block never closed
#   - end of block without start
#   - start of block inside of opened block
#   - all anomalies reported at once with line numbers
#   - --unlink is guarded the same way
# No config.md next to this test - every case generates its own config in work/ directory.
#
# Expected result (every case):
#   - exit code 1
#   - output contains expected message with line number
#   - nothing is created on disk (also pairs from valid blocks are not processed)
#
# Usage:
# CALL="node $(pwd)/bash/hardlink/hardlink.ts" /bin/bash bash/hardlink/tests/tests/036/test.sh
# CALL="/bin/bash $(pwd)/bash/hardlink/hardlink.sh" /bin/bash bash/hardlink/tests/tests/036/test.sh

source "$(dirname "${BASH_SOURCE[0]:-${(%):-%x}}")/../../../../self.sh"

# CALL env var is required (command calling tested implementation), details in bash/hardlink/tests/call.sh
source "${_DIR}/../../call.sh"

_ROOT="$(cd "${_DIR}/../../../../.." && pwd)"

echo "Running 036: prettier ignore block anomalies..."

WORK="${_DIR}/work"

# remove everything this test created (also when it fails midway)
cleanup() {
  rm -rf "${WORK}"
}
trap cleanup EXIT
cleanup

mkdir -p "${WORK}"
echo "content 036" > "${WORK}/a.txt"

# expect_fail <name of the case> <expected fragment of output> [extra hardlink.ts args...]
# content of config is taken from stdin
expect_fail() {
  local NAME="${1}"
  local EXPECTED="${2}"
  shift 2
  local OUTPUT
  local CODE="0"

  cat > "${WORK}/config.md"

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

  if [[ "${OUTPUT}" != *"pairs have to be inside of <!-- prettier-ignore-start --> ... <!-- prettier-ignore-end --> block"* ]]; then
    cat <<EEE
${0} error: case '${NAME}': header of the error not found
Output:
>${OUTPUT}<
EEE
    exit 1
  fi

  if compgen -G "${WORK}/b*.txt" > /dev/null; then
    echo "${0} error: case '${NAME}': nothing should be created when config is invalid"
    exit 1
  fi

  echo "   case '${NAME}' ok"
}

expect_fail "no blocks at all" "line 3: pair outside of the block: ./a.txt -> ./b1.txt" <<'EOF'
# header

./a.txt -> ./b1.txt
EOF

expect_fail "pair above the first block" "line 1: pair outside of the block: ./a.txt -> ./b1.txt" <<'EOF'
./a.txt -> ./b1.txt

<!-- prettier-ignore-start -->
./a.txt -> ./b2.txt
<!-- prettier-ignore-end -->
EOF

expect_fail "pair below the last block" "line 5: pair outside of the block: [a](./a.txt) -> [b](./b2.txt)" <<'EOF'
<!-- prettier-ignore-start -->
./a.txt -> ./b1.txt
<!-- prettier-ignore-end -->

[a](./a.txt) -> [b](./b2.txt)
EOF

expect_fail "pair between two blocks" "line 7: pair outside of the block: ./a.txt -> ./b2.txt" <<'EOF'
some markdown
<!-- prettier-ignore-start -->
./a.txt -> ./b1.txt
<!-- prettier-ignore-end -->

some other text
./a.txt -> ./b2.txt

<!-- prettier-ignore-start -->
./a.txt -> ./b3.txt
<!-- prettier-ignore-end -->
some other markdown
EOF

expect_fail "block never closed" "line 2: block opened here is never closed (missing <!-- prettier-ignore-end -->)" <<'EOF'
text
<!-- prettier-ignore-start -->
./a.txt -> ./b1.txt
EOF

expect_fail "end without start" "line 2: <!-- prettier-ignore-end --> without <!-- prettier-ignore-start --> above it" <<'EOF'
./a.txt -> ./b1.txt
<!-- prettier-ignore-end -->
EOF

expect_fail "start inside of opened block" "line 3: <!-- prettier-ignore-start --> inside of the block opened in line 1 (missing <!-- prettier-ignore-end -->?)" <<'EOF'
<!-- prettier-ignore-start -->
./a.txt -> ./b1.txt
<!-- prettier-ignore-start -->
./a.txt -> ./b2.txt
<!-- prettier-ignore-end -->
EOF

# all anomalies are reported at once - checking the last one is enough to prove parser didn't stop on the first
expect_fail "all anomalies at once - first" "line 1: pair outside of the block: ./a.txt -> ./b1.txt" <<'EOF'
./a.txt -> ./b1.txt
<!-- prettier-ignore-start -->
./a.txt -> ./b2.txt
<!-- prettier-ignore-end -->
./a.txt -> ./b3.txt
EOF

expect_fail "all anomalies at once - last" "line 5: pair outside of the block: ./a.txt -> ./b3.txt" <<'EOF'
./a.txt -> ./b1.txt
<!-- prettier-ignore-start -->
./a.txt -> ./b2.txt
<!-- prettier-ignore-end -->
./a.txt -> ./b3.txt
EOF

expect_fail "--unlink is guarded too" "line 1: pair outside of the block: ./a.txt -> ./b1.txt" --unlink <<'EOF'
./a.txt -> ./b1.txt
EOF

echo "036 passed"
