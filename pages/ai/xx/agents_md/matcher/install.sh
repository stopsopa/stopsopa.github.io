#
# Prepares the environment of matcher (rust, see MATCHER.md) on a machine: everything needed before
# "xx test" / the express endpoints / ../cli/matcher.sh can work. To be run once after cloning the repository
# and again after Cargo.toml changed (a new dependency).
#
# usage (pwd doesn't matter):
#
#   /bin/bash pages/ai/xx/agents_md/matcher/install.sh
#   xx install
#
# Steps:
#   1. check the tools which have to be installed by hand: cargo (https://rustup.rs) to compile,
#      jq and nc - used by request.sh / ../cli/matcher.sh / tests to talk to the process.
#      All missing ones are listed together, then exit 1 - nothing is installed for you.
#   2. cargo fetch: downloads dependencies of Cargo.toml (Cargo.lock is updated when Cargo.toml has a new one)
#   3. compile.sh: cargo build --release, binary in target/release/matcher
#
# NOTICE: a matcher process which is already running is still the old binary - stop it:
#         /bin/bash pages/ai/xx/agents_md/cli/matcher.sh kill
#
# Exit code: 0 = ready, 1 = a tool is missing, otherwise exit code of cargo.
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

GREEN=$'\033[32m'
RESET=$'\033[0m'

# ---- 1. tools installed by hand

MISSING=""

if ! command -v cargo > /dev/null 2>&1; then
  MISSING="${MISSING}  cargo - install rust: https://rustup.rs"$'\n'
fi

if ! command -v jq > /dev/null 2>&1; then
  MISSING="${MISSING}  jq    - brew install jq  (https://jqlang.github.io/jq/download/)"$'\n'
fi

if ! command -v nc > /dev/null 2>&1; then
  MISSING="${MISSING}  nc    - netcat with support of unix sockets (nc -U), part of macOS, on linux: netcat-openbsd"$'\n'
fi

if [[ -n "${MISSING}" ]]; then

  cat <<EEE >&2
${0} error: tools not found in PATH, install them and run it again:

${MISSING}
EEE

  exit 1
fi

# ---- 2. dependencies

echo "${0}: cargo fetch"

cargo fetch --manifest-path "${_DIR}/Cargo.toml"

CODE="${?}"

if [[ "${CODE}" != "0" ]]; then

  echo "${0} error: cargo fetch failed with exit code >${CODE}<, manifest=>${_DIR}/Cargo.toml<" >&2

  exit "${CODE}"
fi

# ---- 3. binary

echo "${0}: compile.sh"

/bin/bash "${_DIR}/compile.sh"

CODE="${?}"

if [[ "${CODE}" != "0" ]]; then

  echo "${0} error: compile.sh failed with exit code >${CODE}<" >&2

  exit "${CODE}"
fi

cat <<EEE
${GREEN}
matcher is ready: ${_DIR}/target/release/matcher

a process which is already running is still the old binary, stop it:
  /bin/bash ${_DIR}/../cli/matcher.sh kill
${RESET}
EEE
