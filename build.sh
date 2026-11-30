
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

export NODE_OPTIONS=""
export DLOGGERN=12

ROOT="${_DIR}"

cd "${ROOT}"

NODE_OPTIONS= node bash/hardlink/hardlink.ts hardlink.md --gitignore .gitignore

# let's not enable it here
# because some scripts here will use node some only in CI
# and by fixing this export here additional logs will appear in CI mode
#           Debugger listening on ws://127.0.0.1:35133/beec5c79-0b8f-43c1-b83a-f9ebc185d9a9
#           For help, see: https://nodejs.org/en/docs/inspector
# let's individual sh files called from here decide if they need this export or not
# export NODE_OPTIONS="" 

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

if [ "${PROJECT_NAME}" = "" ]; then

    echo "env var PROJECT_NAME is not defined";

    exit 1
fi

if [ "${GITSTORAGE_CORE_REPOSITORY}" = "" ]; then

    echo "env var GITSTORAGE_CORE_REPOSITORY is not defined";

    exit 1
fi

if [ "${GITHUB_SOURCES_PREFIX}" = "" ]; then

    echo "env var GITHUB_SOURCES_PREFIX is not defined";

    exit 1
fi

if [ "${EXPOSE_EXTRA_ENV_VARIABLES}" = "" ]; then

    echo "env var EXPOSE_EXTRA_ENV_VARIABLES is not defined";

    exit 1
fi

mkdir -p public

# transpile all "module*.ts" right next in the same directoris but as *.js
npx tsc

node pages/portsregistry/lists/ports-generator.js

# call those together in this order vvv
time /bin/bash scripts/uglify.sh
time /bin/bash scripts/template.sh
# call those together in this order ^^^

time node node_modules/envprocessor/dist/esm/cli.js --maskEnv EXPOSE_EXTRA_ENV_VARIABLES --verbose --debug build/preprocessed.js public/preprocessed.js
cp node_modules/envprocessor/dist/esm/env.js public/env.js

time /bin/bash bundle.sh bundle.ignore

time /bin/bash transpile.sh transpile.ignore

time /bin/bash .github/ytlinksfix.sh

# /bin/bash pages/kubernetes/compress.sh

time /bin/bash bash/substitute-variables-bash.sh gitstorage-core.sh -- \
  GITSTORAGE_CORE_REPOSITORY "${GITSTORAGE_CORE_REPOSITORY}" \
  PROD_SCHEMA "${PROD_SCHEMA}" \
  PROD_PORT "${PROD_PORT}" \
  PROD_HOSTNAME "${PROD_HOSTNAME}"

# NOTICE: remember it will not process if --run not passed or CI env var is not present
# I'm deliberately suppressing error to continue if above is not provided for local dev environment
time /bin/bash .github/urlwizzard.sh

time /bin/bash .github/injector.sh

time /bin/bash es.sh

# time /bin/bash pages/typescript/defaults/getconfig.sh 6.0.3

# /bin/bash .github/toc-check.sh README.md 
/bin/bash node_modules/.bin/markdown-toc -i README.md

# '!**/__linked' - prettier 2 follows symlinks and .prettierignore doesn't stop directory traversal,
# so without it prettier walks into repositories symlinked in /__linked and never finishes
time /bin/bash node_modules/.bin/prettier --config prettier.config.cjs --write . '!**/__linked' 1> >(/bin/bash bash/dlogger.sh o prettier) 2> >(/bin/bash bash/dlogger.sh e prettier)

# this one after prettier, to hash final content of the files (prettier might reformat hashed *.js files)
# NOTICE: remember it will not process if --run not passed or CI env var is not present
# I'm deliberately suppressing error to continue if above is not provided for local dev environment
time /bin/bash .github/sha384.sh

# this one after style_fix
# inject special blocking code
# NOTICE: remember it will not process if --run not passed or CI env var is not present
# I'm deliberately suppressing error to continue if above is not provided for local dev environment
time /bin/bash .github/clicksecure.sh

if [ -n "${CI}" ]; then

  # DEPRECATED: we don't use this idea anymore. It is not speeding up anything yet it causes problems
  # DEPRECATED: we don't use this idea anymore. It is not speeding up anything yet it causes problems
  # DEPRECATED: we don't use this idea anymore. It is not speeding up anything yet it causes problems
  # DEPRECATED: we don't use this idea anymore. It is not speeding up anything yet it causes problems
  # DEPRECATED: we don't use this idea anymore. It is not speeding up anything yet it causes problems
  # time /bin/bash .github/injectServiceWorker.sh

  time /bin/bash bash/sync.sh pack
fi