# test 039: --template [path] - create example config
#
# Purpose:
# --template creates example config: under given path, or under ./hardlink.md (current working directory)
# when path is not given. It never overwrites anything.
# Generated template has to be a valid config - it is executed here as a real one.
# No config.md next to this test - everything happens in work/ directory.
#
# Steps and expected results:
#   1. --template (no path), cwd = work/       -> exit 0, work/hardlink.md created
#   2. --template again                        -> exit 1, "already exists", file untouched
#   3. --template deep/dir/cfg.md              -> exit 0, missing parent directories created, same content
#   4. --template=other.md                     -> exit 0, same content
#   5. --template over a directory             -> exit 1, "already exists"
#   6. --template over a broken symlink        -> exit 1, "already exists", symlink untouched
#   7. --template with config file / --unlink  -> exit 1, "cannot be used together", nothing created
#   8. generated template used as config       -> exit 0, hardlink and all symlinks from the template created
#
# Usage:
# CALL="node $(pwd)/bash/hardlink/hardlink.ts" /bin/bash bash/hardlink/tests/tests/039/test.sh
# CALL="/bin/bash $(pwd)/bash/hardlink/hardlink.sh" /bin/bash bash/hardlink/tests/tests/039/test.sh

source "$(dirname "${BASH_SOURCE[0]:-${(%):-%x}}")/../../../../self.sh"

# CALL env var is required (command calling tested implementation), details in bash/hardlink/tests/call.sh
source "${_DIR}/../../call.sh"

_ROOT="$(cd "${_DIR}/../../../../.." && pwd)"

inode() {
  stat -f "%i" "${1}" 2>/dev/null || stat -c "%i" "${1}"
}

echo "Running 039: --template..."

WORK="${_DIR}/work"

# remove everything this test created (also when it fails midway)
cleanup() {
  rm -rf "${WORK}"
}
trap cleanup EXIT
cleanup

mkdir -p "${WORK}"
WORK="$(cd "${WORK}" && pwd -P)"

OUTPUT=""
STATUS="0"

# run <args...>
# runs hardlink.ts from work/ directory, result in OUTPUT and STATUS
run() {
  STATUS="0"
  OUTPUT="$(cd "${WORK}" && ${CALL} "${@}" 2>&1)" || STATUS="${?}"
  echo "${OUTPUT}"
}

# step 1: default path in current working directory
run --template
if [[ "${STATUS}" != "0" || ! -f "${WORK}/hardlink.md" || "${OUTPUT}" != *"Created example config"* ]]; then
  echo "${0} error: step 1: --template should create hardlink.md in current working directory STATUS=>${STATUS}<"
  exit 1
fi
if ! grep -q -- "prettier-ignore-start" "${WORK}/hardlink.md"; then
  echo "${0} error: step 1: template should contain prettier ignore block"
  exit 1
fi

# step 2: never overwrite
echo "my own change" >> "${WORK}/hardlink.md"
cp "${WORK}/hardlink.md" "${WORK}/snapshot.md"
run --template
if [[ "${STATUS}" != "1" || "${OUTPUT}" != *"already exists"* ]]; then
  echo "${0} error: step 2: --template over existing file should fail STATUS=>${STATUS}<"
  exit 1
fi
if ! cmp -s "${WORK}/hardlink.md" "${WORK}/snapshot.md"; then
  echo "${0} error: step 2: existing file should stay untouched"
  exit 1
fi
rm "${WORK}/hardlink.md" "${WORK}/snapshot.md"

# step 3: explicit path, missing parent directories
run --template deep/dir/cfg.md
if [[ "${STATUS}" != "0" || ! -f "${WORK}/deep/dir/cfg.md" ]]; then
  echo "${0} error: step 3: --template deep/dir/cfg.md should create the file with parent directories STATUS=>${STATUS}<"
  exit 1
fi

# step 4: --template=<path>
run --template=other.md
if [[ "${STATUS}" != "0" ]] || ! cmp -s "${WORK}/other.md" "${WORK}/deep/dir/cfg.md"; then
  echo "${0} error: step 4: --template=other.md should create the same template STATUS=>${STATUS}<"
  exit 1
fi

# step 5: path is a directory
run --template deep
if [[ "${STATUS}" != "1" || "${OUTPUT}" != *"already exists"* ]]; then
  echo "${0} error: step 5: --template over a directory should fail STATUS=>${STATUS}<"
  exit 1
fi

# step 6: path is a broken symlink
ln -s "nowhere.md" "${WORK}/broken.md"
run --template broken.md
if [[ "${STATUS}" != "1" || "${OUTPUT}" != *"already exists"* ]]; then
  echo "${0} error: step 6: --template over a broken symlink should fail STATUS=>${STATUS}<"
  exit 1
fi
if [[ "$(readlink "${WORK}/broken.md")" != "nowhere.md" || -e "${WORK}/nowhere.md" ]]; then
  echo "${0} error: step 6: broken symlink should stay untouched"
  exit 1
fi

# step 7: mixing with config file or other options
run other.md --template new1.md
if [[ "${STATUS}" != "1" || "${OUTPUT}" != *"cannot be used together"* ]]; then
  echo "${0} error: step 7: --template with config file should fail STATUS=>${STATUS}<"
  exit 1
fi
run --template new2.md --unlink
if [[ "${STATUS}" != "1" || "${OUTPUT}" != *"cannot be used together"* ]]; then
  echo "${0} error: step 7: --template with --unlink should fail STATUS=>${STATUS}<"
  exit 1
fi
if compgen -G "${WORK}/new*" > /dev/null; then
  echo "${0} error: step 7: nothing should be created"
  exit 1
fi

# step 8: generated template is a valid config - create what its examples expect and run it
mkdir -p "${WORK}/lib"
echo "content 039" > "${WORK}/lib/test.ts"
run other.md
if [[ "${STATUS}" != "0" ]]; then
  echo "${0} error: step 8: generated template should work as a config STATUS=>${STATUS}<"
  exit 1
fi
if [[ "$(inode "${WORK}/lib/test.ts")" != "$(inode "${WORK}/bin/test.ts")" ]]; then
  echo "${0} error: step 8: bin/test.ts should be a hardlink to lib/test.ts"
  exit 1
fi

# expect_symlink <path relative to work dir> <expected content of the symlink>
expect_symlink() {
  local TARGET
  TARGET="$(readlink "${WORK}/${1}")"
  if [[ "${TARGET}" != "${2}" ]]; then
    echo "${0} error: step 8: wrong symlink FILE=>${1}< TARGET=>${TARGET}< EXPECTED=>${2}<"
    exit 1
  fi
}

expect_symlink "bin/relative link.ts" "../lib/test.ts"
expect_symlink "bin/absolute link.ts" "${WORK}/lib/test.ts"
expect_symlink "bin/lib" "../lib"
expect_symlink "bin/lib_absolute" "${WORK}/lib"

echo "039 passed"
