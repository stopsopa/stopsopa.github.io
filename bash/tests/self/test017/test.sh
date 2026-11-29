#
# bash/self.sh sourced with no script at all (directly from "bash -c", nothing sourced it):
# there is no script to describe, so _0 and _SCRIPT are empty and _DIR is the current directory.
# No error, no crash.
#
# (only bash/self.sh - old block was always pasted into a script, there is nothing to compare with)
#
# /bin/bash bash/tests/self/test017/test.sh
#

source bash/test.sh "${0}"

ROOT="$(pwd -P)"
# stderr merged to stdout, path to the repository replaced with <ROOT>
N="2>&1 | sed 's#${ROOT}#<ROOT>#g'"

COMMAND="/bin/bash -c 'source bash/self.sh; echo \"[\${_DIR}][\${_0}][\${_SCRIPT}]\"' ${N}"
EXPECTED_STDOUT="[<ROOT>][][]"
EXPECTED_STDERR=""
EXPECTED_CODE="0"
test "bash: self.sh sourced with no script at all"
