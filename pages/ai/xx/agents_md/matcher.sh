

# call from root
# /bin/bash pages/ai/xx/agents_md/matcher.sh ../../../../AGENTS.md
# or from directory where this file is
# /bin/bash matcher.sh ../../../../AGENTS.md
#

_SHELL="$(ps -p $$ -o comm=)"; # bash || sh || zsh
_SHELL="${_SHELL##*/}"
case ${_SHELL} in
  zsh)
    _DIR="$( cd "$( dirname "${(%):-%x}" )" && pwd -P )"
    _0="$( basename "${(%):-%N}" )"
    _SCRIPT="${(%):-%N}"
    _BINARY="/bin/zsh"
    ;;
  sh)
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

cd "${_DIR}"

FILE="${1}"

if [[ ! -f "${FILE}" || "${FILE}" != *.md ]]; then
    echo "${_0} error: '${FILE}' must be an existing Markdown (.md) file." >&2
    exit 1
fi

/bin/bash find_snippets.sh | ./matcher/target/release/matcher ${1}