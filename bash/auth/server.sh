
#
# Starts simplest possible static server with the landing page (index.html) for the demo of auth.sh.
# It stands in for any static hosting (like github pages). Launch it before demo.sh and leave it running.
# Can be called from any directory.
#
# Examples:
#
#   /bin/bash bash/auth/server.sh
#       serves http://localhost:8765/index.html
#
#   AUTH_DEMO_PORT=9000 /bin/bash bash/auth/server.sh
#       serves http://localhost:9000/index.html
#       (then run demo.sh with the same AUTH_DEMO_PORT)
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
_PWD="$(pwd)"

if ! command -v node > /dev/null 2>&1; then

  echo "${0} error: node is not installed or not in PATH" >&2

  exit 1
fi

node "${_DIR}/server.ts"
