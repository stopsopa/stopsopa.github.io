
# Lists all snippets (*.md files, subdirectories are just groups) from directory AGENTS_MD_SNIPPETS_DIR,
# one path per line - input for the matcher (see matcher.sh, matcher/MATCHER.md).
# Paths are printed as find gives them (prefixed with AGENTS_MD_SNIPPETS_DIR),
# matcher normalises them anyway to paths relative to AGENTS_MD_SNIPPETS_DIR.
#
# Relative AGENTS_MD_SNIPPETS_DIR is resolved against the current working directory.
#
# call from root
# AGENTS_MD_SNIPPETS_DIR=pages/ai/xx/agents_md/snippets /bin/bash pages/ai/xx/agents_md/find_snippets.sh
# or with absolute path from anywhere
# AGENTS_MD_SNIPPETS_DIR=/abs/path/snippets /bin/bash find_snippets.sh
#

if [[ "${AGENTS_MD_SNIPPETS_DIR}" == "" || ! -d "${AGENTS_MD_SNIPPETS_DIR}" ]]; then
    echo "${0} error: env var AGENTS_MD_SNIPPETS_DIR=>${AGENTS_MD_SNIPPETS_DIR}< has to be an existing directory" >&2
    exit 1
fi

find "${AGENTS_MD_SNIPPETS_DIR}" -type f -name '*.md'
