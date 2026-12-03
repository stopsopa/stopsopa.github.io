#!/bin/bash
#
# gitz - https://github.com/stopsopa/gitz
#
# Files of this repository which are stored ENCRYPTED in git (in .git and on the remote).
# In the working directory they stay plain.
#
#   gitz add <file or directory>...     add to this list (a directory: every file below it)
#   gitz remove <file>...               take off this list
#   gitz status                         what is stored encrypted, and with which key
#
# The list can also be edited by hand:
#   - one file in each line, in double quotes, the path relative to the root of the repository
#   - only files, never a directory
#   - no variables: gitz reads this file, it never executes it
#
# Commit this file: every clone uses the same list (once in each clone: gitz init).

GITZ_LIST=(
    "bash/auth/BITWARDEN_MATCHING.md"
    "bash/auth/NAMES.md"
    "bash/auth/SUGGESTED_CHANGES.md"
)
