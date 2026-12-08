#
# Main runner of all tests of matcher: compiles the binary and runs tests/[0-9]*/test.sh one by one.
# Exits with 0 if all pass, stops with non zero exit code on the first failing test.
#
# usage (pwd doesn't matter):
#
#   /bin/bash pages/ai/xx/agents_md/matcher/test.sh
#   xx test
#
# Single test can be executed directly too (it uses the existing binary, see path.sh):
#
#   /bin/bash pages/ai/xx/agents_md/matcher/tests/002/test.sh
#
# Env var MATCHER (path to the binary to test) is exported from here for all tests.
# Tests need the library bash/test.sh (next to this script) from the "bash-tests" skill:
#
#   mkdir -p pages/ai/xx/agents_md/matcher/bash
#   cp ~/.claude/skills/bash-tests/test.sh pages/ai/xx/agents_md/matcher/bash/test.sh
#

REVERSE=$'\033[7m'
RESET=$'\033[0m'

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

if [[ ! -f "${_DIR}/bash/test.sh" ]]; then

  cat <<EEE
${0} error: testing library >${_DIR}/bash/test.sh< doesn't exist, copy it from the bash-tests skill:

  mkdir -p "${_DIR}/bash"
  cp ~/.claude/skills/bash-tests/test.sh "${_DIR}/bash/test.sh"

EEE

  exit 1
fi

# always compile: tests have to run against current sources (cargo does nothing when nothing changed)
/bin/bash "${_DIR}/compile.sh"

CODE="${?}"

if [[ "${CODE}" != "0" ]]; then

  echo "${0} error: compile.sh failed with exit code >${CODE}<, tests not executed"

  exit "${CODE}"
fi

MATCHER="$(/bin/bash "${_DIR}/path.sh")"

CODE="${?}"

if [[ "${CODE}" != "0" ]]; then

  echo "${0} error: path.sh failed with exit code >${CODE}<, its output: >${MATCHER}<"

  exit "${CODE}"
fi

export MATCHER

echo "Starting test suite..."

# from here first failing test stops the whole script
set -e

echo "${REVERSE}tests/001/test.sh${RESET}"
/bin/bash "${_DIR}/tests/001/test.sh"

echo "${REVERSE}tests/002/test.sh${RESET}"
/bin/bash "${_DIR}/tests/002/test.sh"

echo "${REVERSE}tests/003/test.sh${RESET}"
/bin/bash "${_DIR}/tests/003/test.sh"

echo "${REVERSE}tests/004/test.sh${RESET}"
/bin/bash "${_DIR}/tests/004/test.sh"

echo "${REVERSE}tests/005/test.sh${RESET}"
/bin/bash "${_DIR}/tests/005/test.sh"

cat <<EEE

    🎉 All tests passed!

EEE
