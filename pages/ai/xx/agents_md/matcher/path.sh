#
# Prints absolute path to the compiled matcher binary (without new line at the end).
#
# usage (pwd doesn't matter):
#
#   /bin/bash pages/ai/xx/agents_md/matcher/path.sh
#   xx path
#
#   # typical use
#   MATCHER="$(/bin/bash pages/ai/xx/agents_md/matcher/path.sh)"
#   find snippets -type f -name '*.md' | "${MATCHER}" AGENTS.md | jq
#
# Steps:
#   1. binary exists -> print its path, exit 0
#   2. binary doesn't exist -> run compile.sh silently
#        compile.sh ok     -> print only the path, exit 0
#        compile.sh failed -> print output of compile.sh and exit with its exit code
#
# WARNING: existing binary is not recompiled when sources change. After changing src/ run compile.sh (xx compile).
#

_SHELL="$(ps -p $$ -o comm=)"; # bash || sh || zsh
_SHELL="$(basename ${_SHELL//-/})"
case ${_SHELL} in
  zsh)
    _DIR="$( cd "$( dirname "${(%):-%x}" )" && pwd -P )"
    ;;
  sh)
    _DIR="$( cd "$( dirname "${0}" )" && pwd -P )"
    ;;
  *)
    _DIR="$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd -P )"
    ;;
esac

BINARY="${_DIR}/target/release/matcher"

if [[ ! -f "${BINARY}" ]]; then

  OUTPUT="$(/bin/bash "${_DIR}/compile.sh" 2>&1)"

  CODE="${?}"

  if [[ "${CODE}" != "0" ]]; then

    cat <<EEE
${OUTPUT}

${0} error: binary >${BINARY}< doesn't exist and compile.sh failed with exit code >${CODE}<
EEE

    exit "${CODE}"
  fi
fi

printf '%s' "${BINARY}"
