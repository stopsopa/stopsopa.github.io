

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

ROOT="${_DIR}/.."

cd "${ROOT}"

ROOT="$(pwd)"

set -x
rm -rf node_modules 
rm -rf var 
rm -rf playwright-report
rm -rf demos
rm -rf docker
rm -rf .vscode
rm -rf .github
rm -rf .env*
rm -rf package.json
rm -rf bash/hardlink/tests
rm -rf bash/tests
rm -rf Knots.xcf
