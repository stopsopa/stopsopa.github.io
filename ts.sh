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

# add --watch flag for dev mode

set -e

if [ ! -f ".env" ]; then
  
  echo "${0} error: file .env doesn't exist"

  exit 1
fi

source ".env"

if [ ! -f ".env.sh" ]; then
  
  echo "${0} error: file .env doesn't exist"

  exit 1
fi

eval "$(/bin/bash bash/exportsource.sh ".env")"

source ".env.sh"

export NODE_NO_WARNINGS=1

# add to gitignore /coverage/
# require ts-resolver.js
# require node-suppress-warning.js
# require node.config.json
# require node.test.config.json

if [[ "${CHECK}" != "false" ]]; then
  if [ -z "${SILENT}" ]; then
    cat <<EEE

  Type-checking ...

EEE
    NODE_OPTIONS="" /bin/bash "${_DIR}/node_modules/.bin/tsc" -p "${_DIR}"
  else
    # if SILENT is present, only show output if tsc fails
    TSC_OUT=$(NODE_OPTIONS="" "${_DIR}/node_modules/.bin/tsc" -p "${_DIR}" 2>&1) || {
      TSC_RET=$?
      printf "%s\n" "$TSC_OUT"
      exit $TSC_RET
    }
  fi
fi

# Node 26: any "test" namespace in the config file makes node run the given script under the test runner
# (child process without stdin - e.g. scripts/template.v2.ts reading stdin hangs forever).
# So test options live in a separate config used only when --test is passed.
NODE_CONFIG="${_DIR}/node.config.json"

if [[ "${@}" == *"--test"* ]]; then
  NODE_CONFIG="${_DIR}/node.test.config.json"
fi

NODE_CMD=(node --experimental-config-file="${NODE_CONFIG}" --experimental-loader="${_DIR}/ts-resolver.js" --import "file://${_DIR}/node-suppress-warning.js")

if [[ "${@}" == *"--test"* ]]; then

  rm -rf "${_DIR}/coverage"
  # without c8 ... - test will work like nothing happened but coverage directory won't be created
  # yarn add -D c8

  REPORTERS=(--reporter=lcov --reporter=html --reporter=text)

  if [ -n "${SILENT}" ]; then
    REPORTERS=(--reporter=lcov --reporter=html)
  fi

  # only allow node to be attached to debugger, not npx or c8
  # https://github.com/bcoe/c8/issues/136#issuecomment-680456108
  # also reseting NODE_OPTIONS to empty string for wrapper c8 process but forwarding it as is to the main testing process
  NODE_OPTIONS="" npx c8 "${REPORTERS[@]}" \
    env NODE_OPTIONS="${NODE_OPTIONS}" \
    "${NODE_CMD[@]}" "${@}"
else
  "${NODE_CMD[@]}" "${@}"
fi
