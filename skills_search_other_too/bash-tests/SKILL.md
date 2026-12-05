---
name: bash-tests
description: Set of rules for testing anything from the shell perspective
license: GPL-2.0-only
metadata:
  author: stopsopa
  version: "1.0.0"
  website: https://github.com/stopsopa/bash-tests
  created: "2026-11-29 18:30:14"
  skill-builder: test.sh
---

# General layout

When this skill is used it is general suggestion for how to structure tests for given set of tests. So generally it desired to first focus on directory and files structure.
Ideally we want to have directory for tests like `test` or `tests` and then in it directories like `001`, `002`, `003` ... and so on. In each directory we will have single test.sh which can be called directly like:

```sh
/bin/bash tests/003/test.sh

# or

cd tests/003
/bin/bash test.sh

```

the pwd directory doesn't matter for that usually.

How to write these test.sh scripts generally follow 'bash-scripting' skill.

We will definitely need `_DIR=` producing section from `bash-scripting` skill in each file and using that as relative path.

Each `003` like directory should have it's own .gitignore and ignore all ephemeral files which test.sh will create in this directory.

When test.sh produces any files it doesn't hurt to leave them in place after finishing test for manual inspection - actually this is even desired.

Cleaning procedure: But each test.sh should clean own directory leaving only not ephemeral files (fixed files) prepared for this given test at the very beginning of running that test. And generally on each change of test script update cleaning procedure for that test script.

# Test runner: bash/test.sh

It is encouraged to run tests via `test.sh` and assess this way extracted values.

Source: the script is shipped with this skill, nothing to download. It lies next to this `SKILL.md` file
(below `<skill-dir>` = directory of this `SKILL.md`) as `test.sh`.

If the project doesn't have it yet, copy it. Run from the root of the project:

```sh
if [ -f bash/test.sh ]; then
  echo "bash/test.sh already exists"
else
  mkdir -p bash
  cp "<skill-dir>/test.sh" bash/test.sh
fi
```

Rules:

- The file always goes to `bash/test.sh` (relative to the project root) and only there. Never save it under a different name or in a different directory.
- If `bash/test.sh` already exists, don't overwrite it without asking the user.
- Don't modify the copied file - it is a copy of the one shipped with this skill. The only exception: the log comment at its top (see the `skill-builder` key in the metadata at the top of this document). To update the file, copy it again (the same `cp` without the `if`) and put the log comment back.
- If `cp` fails, stop and report it. Don't create the file by hand.
- Commit the copied file to the project, so the project doesn't depend on this skill being installed.

## Demo: tests/003/test.sh

Two calls of `test` - one for success path, one for error path (stderr + non zero exit code).

```sh
#
# Test 003: demo of bash/test.sh - writing a file and reading it back, and a failing command.
#
# usage (pwd doesn't matter):
#
#   /bin/bash tests/003/test.sh
#
# Ephemeral files (listed in tests/003/.gitignore): out.txt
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

_ROOT="$(cd "${_DIR}/../.." && pwd)"

# cleaning procedure: remove ephemeral files left by the previous run
rm -f "${_DIR}/out.txt"

source "${_ROOT}/bash/test.sh" "${0}"

# all four variables have to be set before EVERY call of "test"
COMMAND="echo 'hello' > \"${_DIR}/out.txt\" && cat \"${_DIR}/out.txt\""
EXPECTED_STDOUT="hello"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "writes file and reads it back"

# "exit" ends only the COMMAND (it runs in a subshell), the test script continues
COMMAND="echo 'boom' >&2; exit 3"
EXPECTED_STDOUT=""
EXPECTED_STDERR="boom"
EXPECTED_CODE="3"
test "error goes to stderr with exit code 3"
```

## Demo: stdin for the tested command

Stdin of the test script never reaches the command (`test` runs `COMMAND` with `< /dev/null`),
so stdin has to be given inside `COMMAND`. Four ways:

```sh
# pipe
COMMAND="echo 'abc' | tr 'a-z' 'A-Z'"
EXPECTED_STDOUT="ABC"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "stdin from pipe"

# fixture file - best for bigger input, input.txt is a fixed (not ephemeral) file of this test directory
COMMAND="sort < \"${_DIR}/input.txt\""
EXPECTED_STDOUT="a
b
c"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "stdin from fixture file"

# heredoc - multiline input kept inline in the test
COMMAND="sort <<'EOF'
b
c
a
EOF"
EXPECTED_STDOUT="a
b
c"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "stdin from heredoc"

# heredoc piped through cat - the same data, but the tested command stays at the end of the line
# (handy when the command is long or has its own redirections)
COMMAND="cat <<EEE | node \"${_DIR}/script.js\"
some data
second line
EEE"
EXPECTED_STDOUT="some data
second line"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "stdin from heredoc piped through cat"
```

Notes:

- `EXPECTED_*` are the assertions: `test` compares them with real exit code, stdout and stderr of `COMMAND`,
  on mismatch prints `[ ERROR ]` block and the script ends with non zero exit code. No extra `if` needed.
- No `exit` at the end - summary and exit code of the script come from the EXIT trap of `bash/test.sh`.
- `out.txt` is left in place after the test for manual inspection and removed at the beginning of the next run.

# Running all tests: tests/test.sh

Next to the numbered directories (`tests/001`, `tests/002`, ...) there is one main script `tests/test.sh`.
Don't confuse it with `bash/test.sh` (library with the `test` function) - this one only launches the single tests.

Function of this script:

- runs every `tests/NNN/test.sh` one by one, in order, each as a separate process (`/bin/bash ...`),
  so tests can't influence each other (variables, traps, pwd)
- prints the path of the test in reverse colors before running it - easy to spot in long output where each test starts
- stops on the first failing test (`set -e`) and exits with its non zero exit code
- prints the final message only when all tests passed (exit code 0)
- don't be too clever - just call them one by one with proper headers before. Avoid doing clever 'search for all' tests and run them in loop.
- present all options how it could be called
- if it would be called with different env vars then in top comment present these too

Format:

```sh
#
# Main runner of all tests: runs tests/[0-9]*/test.sh one by one.
# Exits with 0 if all pass, stops with non zero exit code on the first failing test.
#
# usage (pwd doesn't matter):
#
#   /bin/bash tests/test.sh
#

REVERSE="$(printf '\033[7m')"
RESET="$(printf '\033[0m')"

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

echo "Starting test suite..."

# from here first failing test stops the whole script
set -e

echo "${REVERSE}tests/001/test.sh${RESET}"
/bin/bash "${_DIR}/001/test.sh"

echo "${REVERSE}tests/002/test.sh${RESET}"
/bin/bash "${_DIR}/002/test.sh"

cat <<EEE

    🎉 All tests passed!

EEE
```

- When tests need something from the environment (e.g. env var with the command to test), check it and `export` it
  at the top, before `set -e` - every test is a separate process.
- echo "${REVERSE}tests/002/test.sh${RESET}" these are quite important because due to use of color it helps to see where one each test start and end

# Presenting errors

make sure to present errors in understandible way. Ideally explaining what given error mean or what is the anomaly exactly

# description

next to each final test003/test.sh file create file EXPLANATION.md and put some description in that what test in this directory meant to test. make it easy to understand the idea behind the test and actions and expected result

# Multiple such formations of directories

such formations of tests might be more than one for testing different component/libraries/functionalities/functions/classes in given project.

It is perfectly ok to create:

```sh
libraries/tools/lib.ts
```

and right next to it

```sh
libraries/tools/test/test.sh
libraries/tools/test/001/test.sh
libraries/tools/test/002/test.sh
...
```

for testing it

# where to import library from

when using [test.sh](test.sh) from this skill always make sure to copy it to target project to location `bash/test.sh`

and from individual test.sh files import it like

```
source "${DIR}/../../bash/test.sh"

```

if it was copied in the past to the project then move it to that location and import into final test.sh script for individual tests from that location like 
