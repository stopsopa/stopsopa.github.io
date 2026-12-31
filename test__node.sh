#
# Runs tests written for native node.js test runner (node:test + node:assert),
# executed directly by node using builtin type stripping (no vitest, no transpilation).
#
# Why separate script: test.sh runs vitest which picks only *.unit.ts files.
# Native node tests are named *.test.ts and are NOT rewritten to vitest - they are executed here.
#
# Designed to be called from the root directory of the project.
# New native test file -> add it to the TESTS list below.
#
# /bin/bash test__node.sh
#     # runs all files from the TESTS list
#
# /bin/bash test__node.sh lib/cli.test.ts
#     # runs only given file(s)
#
# /bin/bash test__node.sh --test-name-pattern="exit code" lib/cli.test.ts
#     # all arguments are passed as they are to: node --test
#
# /bin/bash test__node.sh --watch lib/cli.test.ts
#     # watch mode of the native runner
#
# /bin/bash test__node.sh --help
#
# Exit code: exit code of node --test (non zero when any test failed)
#

GREEN=$'\033[32m'
RED=$'\033[31m'
RESET=$'\033[0m'

# list of all native node.js test files executed when no arguments are given
TESTS=(
  "lib/cli.test.ts"
  "pages/ai/xx/agents_md/lib/projectName.test.ts"
  "pages/ai/xx/agents_md/ui/cutMd.test.ts"
  "pages/ai/xx/agents_md/ui/bridge/markdownBlocks.test.ts"
  "js/jsdelivr/jsdelivr.test.ts"
  "js/jsdelivr/npm.test.ts"
  "js/jsdelivr/githubUrl.test.ts"
  "js/jsdelivr/combine.test.ts"
  "pages/services/jsdelivr/entries.test.ts"
  "pages/services/strikethrough/strikethrough.test.ts"
  "pages/services/unicode-styler/unicode-styler.test.ts"
  "pages/services/icons/urlBarAddress.test.ts"
  "pages/services/icons/protocolLink.test.ts"
  "pages/services/icons/iconify.test.ts"
  "pages/services/icons/fuzzy.test.ts"
  "pages/services/icons/stopsopa.test.ts"
)

if [[ "${1}" = "--help" ]]; then

cat <<EEE

    /bin/bash ${0} --help
    /bin/bash ${0}                         ## runs all native node.js tests: ${TESTS[*]}
    /bin/bash ${0} lib/cli.test.ts         ## runs only given file(s)
    /bin/bash ${0} --watch lib/cli.test.ts ## watch mode
    /bin/bash ${0} --test-name-pattern="exit code" lib/cli.test.ts
                                           ## only tests matching the provided pattern

EEE

    exit 0
fi

# debugger flags (e.g. VS Code auto attach) would pollute stderr of spawned child processes
export NODE_OPTIONS=""

if [[ "${#}" = "0" ]]; then
    set -- "${TESTS[@]}"
fi

cat <<EEE
${GREEN}
    executing tests:
        node --test ${@}
${RESET}
EEE

node --test "${@}"

STATUS="${?}"

if [[ "${STATUS}" = "0" ]]; then

    echo "${GREEN}    Native node.js tests passed${RESET}"
else

    echo "${RED}${0} error: native node.js tests crashed, exit code STATUS=>${STATUS}<${RESET}"

    exit "${STATUS}"
fi
