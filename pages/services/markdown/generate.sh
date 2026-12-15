#!/bin/bash

# Generates shareable url to the markdown editor (pages/services/markdown/index.html)
# from markdown provided on stdin, so a document can be opened in the browser straight from the terminal.
#
# Wrapper for generate.ts (don't call generate.ts directly, it needs env vars prepared here):
#   1. finds root directory of the project (relative to this script, so it can be called from any directory)
#   2. loads .env using bash/exportsource.sh (variables already present in the environment win)
#   3. stops if any of CLIAUTH_SCHEMA, CLIAUTH_HOSTNAME, CLIAUTH_PORT is missing or empty
#   4. runs generate.ts, which inherits stdin
#
# USAGE:
#
# cat <<EEE | /bin/bash "${REPO_DIR}pages/services/markdown/generate.sh"
# - [link](https://google.com?q=bob_the_builder)
# md content markdown
#
# EEE
#   stdout: https://stopsopa.github.io/pages/services/markdown/index.html?d=...
#
# cat README.md | /bin/bash pages/services/markdown/generate.sh | pbcopy
#   url to the content of the file, copied to the clipboard (macOS)
#
# Only the url goes to stdout, errors go to stderr with exit code 1.

set -e

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

ROOT="$(cd "${DIR}/../../.." && pwd)"

if [ ! -f "${ROOT}/.env" ]; then

  echo "${0} error: file '${ROOT}/.env' doesn't exist" >&2

  exit 1
fi

ENVEXPORTS="$(/bin/bash "${ROOT}/bash/exportsource.sh" "${ROOT}/.env")" || exit 1

eval "${ENVEXPORTS}"

for NAME in CLIAUTH_SCHEMA CLIAUTH_HOSTNAME CLIAUTH_PORT
do
  if [ "${!NAME}" = "" ]; then

    echo "${0} error: env var ${NAME} is not defined or empty (check '${ROOT}/.env')" >&2

    exit 1
  fi
done

# after loading .env, so nothing defined there can bring it back
export NODE_OPTIONS=

node "${DIR}/generate.ts"
