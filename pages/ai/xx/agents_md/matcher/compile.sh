#
# Compiles matcher (rust, see MATCHER.md) in release mode.
# Binary lands in target/release/matcher next to this script (directory "target" is gitignored).
#
# usage (pwd doesn't matter):
#
#   /bin/bash pages/ai/xx/agents_md/matcher/compile.sh
#   xx compile
#
# Requires cargo (https://rustup.rs). Dependencies (Cargo.toml) are downloaded by cargo on the first build.
# Exit code: 0 = compiled, non zero = exit code of cargo.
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

if ! command -v cargo > /dev/null 2>&1; then

  echo "${0} error: cargo not found in PATH, install rust: https://rustup.rs"

  exit 1
fi

# --target-dir: binary always in the same place, also when CARGO_TARGET_DIR is defined in the environment
cargo build --release --manifest-path "${_DIR}/Cargo.toml" --target-dir "${_DIR}/target"

CODE="${?}"

if [[ "${CODE}" != "0" ]]; then

  echo "${0} error: cargo build failed with exit code >${CODE}<"

  exit "${CODE}"
fi
