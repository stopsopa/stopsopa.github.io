# Lists all snippets (*.md files, subdirectories are just groups) from directory ${AGENTS_MD_STORAGE}/snippets,
# one path per line - input for the matcher (see matcher.sh, matcher/MATCHER.md).
# Paths are printed as find gives them (prefixed with ${AGENTS_MD_STORAGE}/snippets),
# matcher normalises them anyway to paths relative to that directory.
#
# Relative AGENTS_MD_STORAGE is resolved against the current working directory.
#
# call from the parent of the data directory
# AGENTS_MD_STORAGE=STOPSOPA__agents_md/STOPSOPA__agents_md /bin/bash pages/ai/xx/agents_md/find_snippets.sh
# or with absolute path from anywhere
# AGENTS_MD_STORAGE=/abs/path/agents_md_data /bin/bash find_snippets.sh
#

if [[ "${AGENTS_MD_STORAGE}" == "" || ! -d "${AGENTS_MD_STORAGE}/snippets" ]]; then
    echo "${0} error: env var AGENTS_MD_STORAGE=>${AGENTS_MD_STORAGE}< has to be an existing directory with subdirectory snippets" >&2
    exit 1
fi

find "${AGENTS_MD_STORAGE}/snippets" -type f -name '*.md'
