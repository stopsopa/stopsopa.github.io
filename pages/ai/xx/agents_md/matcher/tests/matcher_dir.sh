# Helper for test.sh of the matcher tests: builds the data directory AGENTS_MD_MATCHER_DIR from fixtures
# scattered around a test directory.
#
# Why: matcher reads one env var AGENTS_MD_MATCHER_DIR with a fixed layout inside (config.json, snippets/,
# projects/, reports/ - ../src/main.rs). Tests keep their fixtures where they always were (shared ../config.json,
# snippets/ or out.snippets/, out.projects/, out.reports/), so here a directory of symlinks to them is created.
# matcher canonicalizes every path, so answers and reports show the real paths (out.reports/..., not the links).
#
# Usage (sourced, then called):
#
#   source "${_DIR}/../matcher_dir.sh"
#   export AGENTS_MD_MATCHER_DIR="$(matcher_dir "${_DIR}/out.matcher_dir" \
#       "${_DIR}/../config.json" "${_DIR}/snippets" "${_DIR}/out.projects" "${_DIR}/out.reports")"
#
#   -> prints "${_DIR}/out.matcher_dir", which contains:
#        config.json -> ${_DIR}/../config.json
#        snippets    -> ${_DIR}/snippets        (not created: the test creates / fills it)
#        projects    -> ${_DIR}/out.projects    (created when missing - matcher can't create a dir behind a dangling link)
#        reports     -> ${_DIR}/out.reports     (created when missing, the same)
#
# Arguments: <target dir> <config.json> <snippets dir> <projects dir> <reports dir>, all absolute.
# The target dir is removed and created again.

matcher_dir() {
  local TARGET="${1}"

  if [[ "${#}" != "5" ]]; then
    echo "matcher_dir error: expected 5 arguments: <target dir> <config.json> <snippets dir> <projects dir> <reports dir>, got ${#}" >&2
    return 1
  fi

  rm -rf "${TARGET}"
  mkdir -p "${TARGET}" "${4}" "${5}"

  ln -s "${2}" "${TARGET}/config.json"
  ln -s "${3}" "${TARGET}/snippets"
  ln -s "${4}" "${TARGET}/projects"
  ln -s "${5}" "${TARGET}/reports"

  echo "${TARGET}"
}
