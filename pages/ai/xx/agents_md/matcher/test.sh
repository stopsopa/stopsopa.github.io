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
# Every test talks to its own matcher process (socket tests/NNN/out.sock, started on demand by request.sh,
# stops itself 3 sec after the last request, log in tests/NNN/out.sock.log). Needs nc (netcat).
# Tests need the library bash/test.sh (next to this script) from the "bash-tests" skill.
# When it is missing this script copies it from ~/.claude/skills/bash-tests/test.sh (once, then commit it).
#
# Ephemeral files: every tests/NNN/test.sh removes its own out.* files at its beginning and generates fresh ones,
# they stay after the run for inspection (gitignored).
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

# testing library missing (first run): copy it from the bash-tests skill, later the committed copy is used
if [[ ! -f "${_DIR}/bash/test.sh" ]]; then

  SKILL_LIBRARY="${HOME}/.claude/skills/bash-tests/test.sh"

  if [[ ! -f "${SKILL_LIBRARY}" ]]; then

    cat <<EEE
${0} error: testing library >${_DIR}/bash/test.sh< doesn't exist
and it can't be copied from the bash-tests skill: >${SKILL_LIBRARY}< doesn't exist either
EEE

    exit 1
  fi

  mkdir -p "${_DIR}/bash"

  cp "${SKILL_LIBRARY}" "${_DIR}/bash/test.sh"

  CODE="${?}"

  if [[ "${CODE}" != "0" ]]; then

    echo "${0} error: can't copy >${SKILL_LIBRARY}< to >${_DIR}/bash/test.sh<, cp exit code >${CODE}<"

    exit "${CODE}"
  fi

  echo "testing library copied from the bash-tests skill to >${_DIR}/bash/test.sh< (commit it)"
fi

# always compile: tests have to run against current sources (cargo does nothing when nothing changed)
/bin/bash "${_DIR}/compile.sh"

CODE="${?}"

if [[ "${CODE}" != "0" ]]; then

  echo "${0} error: compile.sh failed with exit code >${CODE}<, tests not executed"

  exit "${CODE}"
fi

# path.sh prints path relative to pwd, tests need absolute one (they "cd" to their directories)
MATCHER="${_DIR}/$(cd "${_DIR}" && /bin/bash path.sh)"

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

echo "${REVERSE}tests/006/test.sh${RESET}"
/bin/bash "${_DIR}/tests/006/test.sh"

echo "${REVERSE}tests/007/test.sh${RESET}"
/bin/bash "${_DIR}/tests/007/test.sh"

echo "${REVERSE}tests/008/test.sh${RESET}"
/bin/bash "${_DIR}/tests/008/test.sh"

echo "${REVERSE}tests/009/test.sh${RESET}"
/bin/bash "${_DIR}/tests/009/test.sh"

echo "${REVERSE}tests/010/test.sh${RESET}"
/bin/bash "${_DIR}/tests/010/test.sh"

echo "${REVERSE}tests/011/test.sh${RESET}"
/bin/bash "${_DIR}/tests/011/test.sh"

echo "${REVERSE}tests/012/test.sh${RESET}"
/bin/bash "${_DIR}/tests/012/test.sh"

cat <<EEE

    🎉 All tests passed!

EEE
