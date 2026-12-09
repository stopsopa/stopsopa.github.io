
# Runs matcher (matcher/target/release/matcher, compile first: xx compile in matcher/) for all snippets
# from AGENTS_MD_SNIPPETS_DIR (listed by find_snippets.sh) against one md file and prints matcher's json.
# "snippet" in the output is always relative to AGENTS_MD_SNIPPETS_DIR.
#
# Env var AGENTS_MD_SNIPPETS_DIR is required. Relative value is resolved against the current working directory
# (before this script changes directory). Path to the md file is resolved against directory of this script.
#
# call from root
# AGENTS_MD_SNIPPETS_DIR=pages/ai/xx/agents_md/snippets /bin/bash pages/ai/xx/agents_md/matcher.sh ../../../../AGENTS.md
# or from directory where this file is
# AGENTS_MD_SNIPPETS_DIR=snippets /bin/bash matcher.sh ../../../../AGENTS.md
# or with absolute paths from anywhere
# AGENTS_MD_SNIPPETS_DIR=/abs/path/snippets /bin/bash matcher.sh /abs/path/AGENTS.md
#

_SHELL="$(ps -p $$ -o comm=)"; # bash || sh || zsh
_SHELL="$(basename ${_SHELL//-/})"
case ${_SHELL} in
  zsh)
    _DIR="$( cd "$( dirname "${(%):-%x}" )" && pwd -P )"
    _0="$( basename "${(%):-%N}" )"
    _SCRIPT="${(%):-%N}"
    _BINARY="/bin/zsh"
    ;;
  sh)
    # be carefull this will not work when sourcing this file in sh shell
    # will though work when called /bin/sh my_script.sh from any shell
    _DIR="$( cd "$( dirname "${0}" )" && pwd -P )"
    _0="$( basename "${0}" )"
    _SCRIPT="${0}"
    _BINARY="/bin/sh"
    ;;
  *)
    _DIR="$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd -P )"
    _0="$( basename "${BASH_SOURCE[0]}" )"
    _SCRIPT="${BASH_SOURCE[0]}"
    _BINARY="/bin/bash"
    ;;
esac

if [[ "${AGENTS_MD_SNIPPETS_DIR}" == "" || ! -d "${AGENTS_MD_SNIPPETS_DIR}" ]]; then
    echo "${_0} error: env var AGENTS_MD_SNIPPETS_DIR=>${AGENTS_MD_SNIPPETS_DIR}< has to be an existing directory" >&2
    exit 1
fi

# absolute, so it still points to the same place after cd below
AGENTS_MD_SNIPPETS_DIR="$(cd "${AGENTS_MD_SNIPPETS_DIR}" && pwd -P)"
export AGENTS_MD_SNIPPETS_DIR

cd "${_DIR}"

FILE="${1}"

if [[ ! -f "${FILE}" || "${FILE}" != *.md ]]; then
    echo "${_0} error: '${FILE}' must be an existing Markdown (.md) file." >&2
    exit 1
fi

/bin/bash find_snippets.sh | ./matcher/target/release/matcher "${FILE}"
