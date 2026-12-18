# test 043: optional pair - "?" right after the arrow ("->?", "~>?", "~~>?")
#
# Purpose:
# Pair with "?" is skipped (not an error) when path A doesn't exist - for path A which is only on some machines
# (e.g. config of an application which is not installed in CI). When path A exists it behaves exactly like
# the arrow without "?".
# No config.md next to this test - every step generates its own config in work/ directory.
#
# Steps and expected results:
#   1. path A missing, all three arrows + one ordinary pair   -> exit 0, 3x "Skipped", no B created, ordinary pair linked
#   2. path A exists, all three arrows (file and directory)   -> linked like without "?", no "Skipped"
#   3. path A missing, arrow without "?" next to optional one -> exit 1 "does not exist", nothing linked
#   4. path A exists, B with different content                -> exit 1, "?" doesn't relax checks of B
#   5. path A missing, B exists, --aggressive                 -> exit 0, "Skipped", B not touched
#   6. path A missing, --gitignore                            -> exit 0, path B added to gitignore anyway
#   7. path A missing, B exists, --delete                     -> B removed (--delete never requires path A)
#   8. "?" not glued to the arrow / without space after it    -> not an optional pair
#
# Usage:
# CALL="node $(pwd)/bash/hardlink/hardlink.ts" /bin/bash bash/hardlink/tests/tests/043/test.sh
# CALL="/bin/bash $(pwd)/bash/hardlink/hardlink.sh" /bin/bash bash/hardlink/tests/tests/043/test.sh

source "$(dirname "${BASH_SOURCE[0]:-${(%):-%x}}")/../../../../self.sh"

# CALL env var is required (command calling tested implementation), details in bash/hardlink/tests/call.sh
source "${_DIR}/../../call.sh"

inode() {
  stat -f "%i" "${1}" 2>/dev/null || stat -c "%i" "${1}"
}

echo "Running 043: optional pair..."

WORK="${_DIR}/work"

# remove everything this test created (also when it fails midway)
cleanup() {
  rm -rf "${WORK}"
}
trap cleanup EXIT

# reset: empty work directory with file A and directory A
reset() {
  cleanup
  mkdir -p "${WORK}/dir"
  echo "content of A" > "${WORK}/a.txt"
  echo "in dir" > "${WORK}/dir/file.txt"
}

OUTPUT=""
STATUS="0"

# write_pairs <pair> [pair...]: config with given pairs, one per line
write_pairs() {
  {
    echo "<!-- prettier-ignore-start -->"
    printf '%s\n' "${@}"
    echo "<!-- prettier-ignore-end -->"
  } > "${WORK}/config.md"
}

# run_config [extra args...]
# runs tested script with ${WORK}/config.md, result in OUTPUT and STATUS
run_config() {
  STATUS="0"
  OUTPUT="$(${CALL} "${WORK}/config.md" "${@}" 2>&1)" || STATUS="${?}"
  echo "${OUTPUT}"
}

# die <message>
die() {
  cat <<EEE
${0} error: ${1}
STATUS=>${STATUS}<
OUTPUT:
>${OUTPUT}<
EEE
  exit 1
}

# count <fragment>   how many lines of OUTPUT contain the fragment
count() {
  printf '%s\n' "${OUTPUT}" | grep -c -F -- "${1}"
}

# expect_missing <step> <path>...   nothing (also not a broken symlink) under given paths
expect_missing() {
  local STEP="${1}"
  local P
  shift
  for P in "${@}"; do
    if [[ -e "${P}" || -L "${P}" ]]; then
      die "${STEP}: path should not exist: >${P}<"
    fi
  done
}

# step 1: path A missing - optional pairs are skipped, the ordinary one is linked
reset
write_pairs \
  './missing.txt ->? ./b.txt' \
  '[label](./missing.txt) ~>? "./out/rel link.txt"' \
  './missingdir/ ~~>? ./out/dirlink' \
  './a.txt -> ./h.txt'
run_config
if [[ "${STATUS}" != "0" ]]; then
  die "step 1: missing path A of optional pair should not be an error"
fi
if [[ "$(count "Skipped: optional pair")" != "3" ]]; then
  die "step 1: expected 3 skipped pairs"
fi
for FRAGMENT in 'Skipped: optional pair ("->?"), path A does not exist: "' 'optional pair ("~>?")' 'optional pair ("~~>?")' "${WORK}/missing.txt\"" "${WORK}/missingdir\""; do
  if [[ "$(count "${FRAGMENT}")" == "0" ]]; then
    die "step 1: fragment not found in the output: >${FRAGMENT}<"
  fi
done
expect_missing "step 1" "${WORK}/b.txt" "${WORK}/out/rel link.txt" "${WORK}/out/dirlink" "${WORK}/out"
if [[ "$(inode "${WORK}/a.txt")" != "$(inode "${WORK}/h.txt")" ]]; then
  die "step 1: ordinary pair next to skipped ones should be linked"
fi

# step 2: path A exists - exactly like arrows without "?"
reset
write_pairs \
  './a.txt ->? ./b.txt' \
  './a.txt ~>? ./out/rel.txt' \
  './a.txt ~~>? ./out/abs.txt' \
  './dir/ ~>? ./out/dirlink'
run_config
if [[ "${STATUS}" != "0" ]]; then
  die "step 2: optional pairs with existing path A should be linked"
fi
if [[ "$(count "Skipped")" != "0" ]]; then
  die "step 2: nothing should be skipped"
fi
if [[ "$(inode "${WORK}/a.txt")" != "$(inode "${WORK}/b.txt")" ]]; then
  die "step 2: ->? should create hardlink"
fi
if [[ "$(readlink "${WORK}/out/rel.txt")" != "../a.txt" ]]; then
  die "step 2: ~>? should create relative symlink, got >$(readlink "${WORK}/out/rel.txt")<"
fi
if [[ "$(readlink "${WORK}/out/abs.txt")" != "${WORK}/a.txt" ]]; then
  die "step 2: ~~>? should create absolute symlink, got >$(readlink "${WORK}/out/abs.txt")<"
fi
if [[ "$(readlink "${WORK}/out/dirlink")" != "../dir" || "$(cat "${WORK}/out/dirlink/file.txt")" != "in dir" ]]; then
  die "step 2: ~>? should create relative symlink to directory, got >$(readlink "${WORK}/out/dirlink")<"
fi
# second run: everything already linked
run_config
if [[ "${STATUS}" != "0" || "$(count "CHANGED")" != "0" || "$(count "Already linked")" != "4" ]]; then
  die "step 2: second run should change nothing"
fi

# step 3: arrow without "?" stays strict, nothing is linked (also not the valid pair)
reset
write_pairs \
  './missing.txt ->? ./b.txt' \
  './missing.txt -> ./c.txt' \
  './a.txt -> ./h.txt'
run_config
if [[ "${STATUS}" != "1" ]]; then
  die "step 3: missing path A of ordinary pair should be an error"
fi
if [[ "$(count "File does not exist")" != "1" ]]; then
  die "step 3: expected exactly one 'File does not exist' (only for the pair without '?')"
fi
expect_missing "step 3" "${WORK}/b.txt" "${WORK}/c.txt" "${WORK}/h.txt"

# step 4: path A exists - "?" doesn't relax checks of path B
reset
echo "other content" > "${WORK}/b.txt"
write_pairs './a.txt ->? ./b.txt'
run_config
if [[ "${STATUS}" != "1" || "$(count "Content of file B does not match content of file A")" != "1" ]]; then
  die "step 4: different content of B should be an error also for optional pair"
fi
if [[ "$(cat "${WORK}/b.txt")" != "other content" ]]; then
  die "step 4: file B should not be touched"
fi

# step 5: path A missing, B exists - B is not touched, also with --aggressive
reset
echo "left alone" > "${WORK}/b.txt"
ln -s "nowhere" "${WORK}/s.txt"
write_pairs \
  './missing.txt ->? ./b.txt' \
  './missing.txt ~>? ./s.txt'
run_config --aggressive
if [[ "${STATUS}" != "0" || "$(count "Skipped: optional pair")" != "2" ]]; then
  die "step 5: pairs should be skipped also with --aggressive"
fi
if [[ "$(count "OVERWRITTEN")" != "0" || "$(count "CHANGED")" != "0" ]]; then
  die "step 5: nothing should be changed"
fi
if [[ "$(cat "${WORK}/b.txt")" != "left alone" || "$(readlink "${WORK}/s.txt")" != "nowhere" ]]; then
  die "step 5: path B of skipped pair should not be touched"
fi

# step 6: path B of skipped pair still goes to gitignore
reset
: > "${WORK}/.gitignore"
write_pairs \
  './missing.txt ->? ./b.txt' \
  './missingdir/ ~>? ./out/dirlink'
run_config --gitignore "${WORK}/.gitignore"
if [[ "${STATUS}" != "0" ]]; then
  die "step 6: skipped pairs with --gitignore should not be an error"
fi
if ! grep -q -x -F -- "/b.txt" "${WORK}/.gitignore" || ! grep -q -x -F -- "out/dirlink" "${WORK}/.gitignore"; then
  die "step 6: path B of skipped pairs should be in gitignore: >$(cat "${WORK}/.gitignore")<"
fi

# step 7: --delete removes path B also when path A of optional pair is missing
reset
echo "to delete" > "${WORK}/b.txt"
write_pairs './missing.txt ->? ./b.txt'
run_config --delete
if [[ "${STATUS}" != "0" || "$(count "DELETED")" != "1" ]]; then
  die "step 7: --delete should remove path B of optional pair"
fi
expect_missing "step 7" "${WORK}/b.txt"

# step 8: only "?" glued to the arrow and followed by a space makes optional pair
reset
write_pairs \
  './missing.txt ->?./b.txt' \
  './missing.txt -?> ./c.txt'
run_config
if [[ "${STATUS}" != "0" || "$(count "Skipped")" != "0" ]]; then
  die "step 8: lines without valid arrow are not pairs, nothing to do"
fi
# "-> ?": ordinary arrow, path B starts with "?"
write_pairs './missing.txt -> ? ./b.txt'
run_config
if [[ "${STATUS}" != "1" || "$(count "File does not exist")" != "1" ]]; then
  die "step 8: '-> ?' is ordinary (strict) arrow"
fi

echo "043 passed"
