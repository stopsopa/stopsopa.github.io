
# Timing report of "xx build" (local run 2026-12-06, macOS, node v26.14.0)
# printed at the end of every run and saved to var/timing-build.log (see bash/timing.sh)
# NOTICE: locally urlwizzard.sh, sha384.sh, clicksecure.sh run dry (no CI env var) and sync.sh pack is skipped
#
# (before speedups: 22.157s TOTAL, prettier without cache 8.7s, urlwizzard.sh 3.5s, sha384.sh 1.8s, clicksecure.sh 1.1s)
#      0.095s    1.2%  hardlink.ts
#      0.353s    4.6%  env loading (.env, exportsource.sh, .env.sh)
#      0.630s    8.2%  npx tsc
#      0.084s    1.1%  ports-generator.js
#      0.400s    5.2%  scripts/uglify.sh
#      0.599s    7.8%  scripts/template.sh
#      0.084s    1.1%  envprocessor
#      0.448s    5.8%  bundle.sh
#      2.399s   31.2%  transpile.sh
#      0.278s    3.6%  .github/ytlinksfix.sh
#      0.197s    2.6%  substitute-variables-bash.sh gitstorage-core.sh
#      0.051s    0.7%  .github/urlwizzard.sh
#      0.192s    2.5%  .github/injector.sh
#      0.265s    3.5%  es.sh
#      0.108s    1.4%  markdown-toc README.md
#      1.440s   18.7%  prettier --write .
#      0.029s    0.4%  .github/sha384.sh
#      0.029s    0.4%  .github/clicksecure.sh
#      7.681s  100.0%  TOTAL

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

# measure duration of each step, report printed at the end and saved to var/timing-build.log
source "${ROOT}/bash/timing.sh"
# EXIT trap: report + final SUCCESS / FAILURE printed always, also when a step fails (set -e)
_timing_trap var/timing-build.log

NODE_OPTIONS= node bash/hardlink/hardlink.ts hardlink.md --gitignore .gitignore
_timing_mark "hardlink.ts"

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
_timing_mark "env loading (.env, exportsource.sh, .env.sh)"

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

# Runs given command with stdout redirected to var/<name>/stdout.log (stderr is not touched).
# Content of that file is printed only when the command exits with non zero code,
# then build.sh exits with the same code.
# Reason: some steps print thousands of lines, which is slow in github actions.
#   _quiet urlwizzard /bin/bash .github/urlwizzard.sh
#     -> stdout in var/urlwizzard/stdout.log
function _quiet {
  local NAME="${1}"
  shift
  local LOG="var/${NAME}/stdout.log"
  local CODE="0"

  mkdir -p "var/${NAME}"

  "${@}" > "${LOG}" || CODE="${?}"

  if [[ "${CODE}" != "0" ]]; then

    cat "${LOG}"

    echo "${0} error: step NAME=>${NAME}< failed, exit code CODE=>${CODE}<, stdout above is from LOG=>${LOG}<"

    exit "${CODE}"
  fi
}

# transpile all "module*.ts" right next in the same directoris but as *.js
npx tsc
_timing_mark "npx tsc"

node pages/portsregistry/lists/ports-generator.js
_timing_mark "ports-generator.js"

# call those together in this order vvv
time /bin/bash scripts/uglify.sh
_timing_mark "scripts/uglify.sh"
time /bin/bash scripts/template.sh
_timing_mark "scripts/template.sh"
# call those together in this order ^^^

time node node_modules/envprocessor/dist/esm/cli.js --maskEnv EXPOSE_EXTRA_ENV_VARIABLES --verbose --debug build/preprocessed.js public/preprocessed.js
cp node_modules/envprocessor/dist/esm/env.js public/env.js
_timing_mark "envprocessor"

time /bin/bash bundle.sh bundle.ignore
_timing_mark "bundle.sh"

# PRETTIER_BATCH_SIZE=1000 - transpile_prettier_pipe.ts formats all files with one prettier process instead of one per 3 files
time PRETTIER_BATCH_SIZE=1000 /bin/bash transpile.sh transpile.ignore
_timing_mark "transpile.sh"

time /bin/bash .github/ytlinksfix.sh
_timing_mark ".github/ytlinksfix.sh"

# /bin/bash pages/kubernetes/compress.sh

time /bin/bash bash/substitute-variables-bash.sh gitstorage-core.sh -- \
  GITSTORAGE_CORE_REPOSITORY "${GITSTORAGE_CORE_REPOSITORY}" \
  PROD_SCHEMA "${PROD_SCHEMA}" \
  PROD_PORT "${PROD_PORT}" \
  PROD_HOSTNAME "${PROD_HOSTNAME}"
_timing_mark "substitute-variables-bash.sh gitstorage-core.sh"

# NOTICE: remember it will not process if --run not passed or CI env var is not present
# I'm deliberately suppressing error to continue if above is not provided for local dev environment
# stdout in var/urlwizzard/stdout.log, printed only on failure (see _quiet above)
time _quiet urlwizzard /bin/bash .github/urlwizzard.sh
_timing_mark ".github/urlwizzard.sh"

time /bin/bash .github/injector.sh
_timing_mark ".github/injector.sh"

time /bin/bash es.sh
_timing_mark "es.sh"

# time /bin/bash pages/typescript/defaults/getconfig.sh 6.0.3

# /bin/bash .github/toc-check.sh README.md 
/bin/bash node_modules/.bin/markdown-toc -i README.md
_timing_mark "markdown-toc README.md"

# generated files committed to git (e.g. skills_search_other_too/textarea-resize/*.js) -> .prettierignore
# must run after transpile.sh and es.sh (they update .gitignore), see top comment of the script
time /bin/bash scripts/prettierignore-generated.sh
_timing_mark "scripts/prettierignore-generated.sh"

# '!**/__linked' - prettier 2 follows symlinks and .prettierignore doesn't stop directory traversal,
# so without it prettier walks into repositories symlinked in /__linked and never finishes
# --cache: skip files not changed since last run, cache file kept in var/ (gitignored)
mkdir -p var
# SKIP_PRETTIER - set by .github/workflows/pipeline.yml in "q" mode (see "CI skip"), to make the pipeline faster
#   SKIP_PRETTIER=1 /bin/bash build.sh
if [[ -n "${SKIP_PRETTIER}" ]]; then
  echo "${0}: SKIP_PRETTIER=>${SKIP_PRETTIER}< - prettier skipped"
  _timing_mark "SKIPPED: prettier --write . (SKIP_PRETTIER=>${SKIP_PRETTIER}<, pipeline sets it in quick mode: 'q' in git message)"
else
  # stdout goes through a pipe (not through process substitution ">(...)" like before) deliberately:
  # process substitution is async - bash doesn't wait for dlogger.sh, so thousands of prettier lines
  # were still being printed after build.sh moved on and the timing report was buried in the middle of them.
  # Pipe makes bash wait until dlogger.sh prints everything.
  # Pipe hides exit code of prettier from "set -e", hence PIPESTATUS check below.
  time /bin/bash node_modules/.bin/prettier --config prettier.config.cjs --cache --cache-location var/prettier-cache.json --write . '!**/__linked' 2> >(/bin/bash bash/dlogger.sh e prettier) | /bin/bash bash/dlogger.sh o prettier
  PRETTIER_CODE="${PIPESTATUS[0]}"
  if [[ "${PRETTIER_CODE}" != "0" ]]; then

    echo "${0} error: prettier failed, exit code PRETTIER_CODE=>${PRETTIER_CODE}<"

    exit "${PRETTIER_CODE}"
  fi
  _timing_mark "prettier --write . (skipped in pipeline in quick mode: 'q' in git message, skip here: SKIP_PRETTIER=1 /bin/bash build.sh)"
fi

# this one after prettier, to hash final content of the files (prettier might reformat hashed *.js files)
# NOTICE: remember it will not process if --run not passed or CI env var is not present
# I'm deliberately suppressing error to continue if above is not provided for local dev environment
time /bin/bash .github/sha384.sh
_timing_mark ".github/sha384.sh"

# this one after style_fix
# inject special blocking code
# NOTICE: remember it will not process if --run not passed or CI env var is not present
# I'm deliberately suppressing error to continue if above is not provided for local dev environment
# stdout in var/clicksecure/stdout.log, printed only on failure (see _quiet above)
time _quiet clicksecure /bin/bash .github/clicksecure.sh
_timing_mark ".github/clicksecure.sh"

if [ -n "${CI}" ]; then

  # DEPRECATED: we don't use this idea anymore. It is not speeding up anything yet it causes problems
  # DEPRECATED: we don't use this idea anymore. It is not speeding up anything yet it causes problems
  # DEPRECATED: we don't use this idea anymore. It is not speeding up anything yet it causes problems
  # DEPRECATED: we don't use this idea anymore. It is not speeding up anything yet it causes problems
  # DEPRECATED: we don't use this idea anymore. It is not speeding up anything yet it causes problems
  # time /bin/bash .github/injectServiceWorker.sh

  time /bin/bash bash/sync.sh pack
  _timing_mark "bash/sync.sh pack (CI only)"
fi

# timing report is printed by the EXIT trap (_timing_trap above)
