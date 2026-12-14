#
# Prints path to the compiled matcher binary, relative to pwd (without new line at the end).
#
# usage (from any directory, the printed path is relative to that directory):
#
#   /bin/bash pages/ai/xx/agents_md/matcher/path.sh
#   xx path
#
#   # examples of the output
#   pwd = directory of this script       ->  target/release/matcher
#   pwd = root of the project            ->  pages/ai/xx/agents_md/matcher/target/release/matcher
#   pwd = tests/001 of this directory    ->  ../../target/release/matcher
#
#   # typical use
#   # the binary is a process behind a unix socket (see MATCHER.md), normally started by request.sh / express.
#   # By hand, for debugging:
#   MATCHER="$(/bin/bash pages/ai/xx/agents_md/matcher/path.sh)"
#   AGENTS_MD_MATCHER_SOCKET=var/agents_md_matcher.sock AGENTS_MD_MATCHER_DIR=/abs/agents_md_data "${MATCHER}"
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

# absolute path -> relative to pwd: go up from pwd (collecting "../") until that directory contains the binary
COMMON="$(pwd -P)"
UP=""

while [[ "${COMMON}" != "/" && "${BINARY#"${COMMON}/"}" == "${BINARY}" ]]; do
  COMMON="$(dirname "${COMMON}")"
  UP="../${UP}"
done

if [[ "${COMMON}" == "/" ]]; then
  RELATIVE="${UP}${BINARY#/}"
else
  RELATIVE="${UP}${BINARY#"${COMMON}/"}"
fi

printf '%s' "${RELATIVE}"
