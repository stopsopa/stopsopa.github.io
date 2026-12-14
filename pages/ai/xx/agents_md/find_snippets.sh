# Lists all snippets (*.md files, subdirectories are just groups) from directory ${AGENTS_MD_MATCHER_DIR}/snippets,
# one path per line - input for the matcher (see matcher.sh, matcher/MATCHER.md).
# Paths are printed as find gives them (prefixed with ${AGENTS_MD_MATCHER_DIR}/snippets),
# matcher normalises them anyway to paths relative to that directory.
#
# Relative AGENTS_MD_MATCHER_DIR is resolved against the current working directory.
#
# call from the parent of the data directory
# AGENTS_MD_MATCHER_DIR=STOPSOPA__agents_md/STOPSOPA__agents_md /bin/bash pages/ai/xx/agents_md/find_snippets.sh
# or with absolute path from anywhere
# AGENTS_MD_MATCHER_DIR=/abs/path/agents_md_data /bin/bash find_snippets.sh
#

if [[ "${AGENTS_MD_MATCHER_DIR}" == "" || ! -d "${AGENTS_MD_MATCHER_DIR}/snippets" ]]; then
    echo "${0} error: env var AGENTS_MD_MATCHER_DIR=>${AGENTS_MD_MATCHER_DIR}< has to be an existing directory with subdirectory snippets" >&2
    exit 1
fi

find "${AGENTS_MD_MATCHER_DIR}/snippets" -type f -name '*.md'
