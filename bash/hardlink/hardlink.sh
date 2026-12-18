
#
# hardlink.sh
#
# Pure bash port of bash/hardlink/hardlink.ts - the same logic, the same messages, the same config format.
# For environments without node. Both implementations are driven by the same test suite.
#
# Keeps path B linked to path A for every "A <arrow> B" pair from a markdown config file.
# Kind of link is always explicit - chosen by the arrow, never guessed:
#
#   A -> B     hardlink            (files only - hardlink to a directory is not possible)
#   A ~> B     relative symlink    (file, or directory when path A ends with "/")
#   A ~~> B    absolute symlink    (file, or directory when path A ends with "/")
#
# "?" right after the arrow ("->?", "~>?", "~~>?") makes the pair optional: skipped when path A doesn't exist
# (path A which is only on some machines, e.g. config of an application not installed in CI).
#
# Usage (full documentation is the help page, text is in show_help() below):
#
#   /bin/bash bash/hardlink/hardlink.sh --help
#   /bin/bash bash/hardlink/hardlink.sh --template                       # creates ./hardlink.md with example config
#   /bin/bash bash/hardlink/hardlink.sh ./config.md                      # paths relative to the directory of config.md
#   /bin/bash bash/hardlink/hardlink.sh ./config.md --pwd                # paths relative to current working directory
#   /bin/bash bash/hardlink/hardlink.sh ./config.md --pwd /base/dir      # paths relative to given directory
#   /bin/bash bash/hardlink/hardlink.sh ./config.md --gitignore ./.gitignore   # also add every path B to that gitignore
#   /bin/bash bash/hardlink/hardlink.sh ./config.md --unlink             # hardlinked B back into independent copies
#   /bin/bash bash/hardlink/hardlink.sh ./config.md --aggressive         # link, path B which is in the way is replaced
#   /bin/bash bash/hardlink/hardlink.sh ./config.md --delete             # remove path B of every pair, link nothing
#
# Can be called from any directory, the script doesn't depend on its own location.
#
# Tests (the same suite for both implementations, CALL decides which one is tested):
#   CALL="node $(pwd)/bash/hardlink/hardlink.ts" /bin/bash bash/hardlink/tests/test.sh
#   CALL="/bin/bash $(pwd)/bash/hardlink/hardlink.sh" /bin/bash bash/hardlink/tests/test.sh
#
# Implementation notes:
#   - Works in bash 3.2 (/bin/bash on macOS): no associative arrays, no mapfile.
#   - "Pure bash" = no node/python/perl. Still used: stat, ln, mv, cp, cmp, readlink, mkdir, rm
#     (GNU and BSD/macOS flavours of stat and mv are detected below).
#   - Paths are processed lexically by own functions (path_normalize, path_resolve, path_relative,
#     path_dirname) - counterparts of path.resolve() / path.relative() / path.dirname() from node.
#     Only real_path() touches the disk (counterpart of fs.realpathSync()).
#   - Helper functions return strings through global variable RET (not through stdout): no subshell,
#     and nothing is lost from the value (command substitution strips trailing new lines).
#   - Two phases: validation of all pairs (nothing is changed, all errors reported at once), then execution.
#   - Existing path B is replaced atomically (new entry under temporary name next to B, then rename over B).
#   - Error messages are kept identical with hardlink.ts on purpose (no "${0} error:" prefix),
#     tests look for the same fragments in the output of both implementations.
#

# where --template (given without path) creates example config - relative to current working directory
DEFAULT_TEMPLATE_PATH="hardlink.md"

# Delimiters of the block where pairs are allowed (the same comments prettier uses to leave markdown untouched).
# Compared exactly (after trimming the line).
BLOCK_START="<!-- prettier-ignore-start -->"
BLOCK_END="<!-- prettier-ignore-end -->"

# delimiters of the block in gitignore (the same as in hardlink.ts, so both tools can maintain the same file)
GITIGNORE_START="# hardlink.ts vvv"
GITIGNORE_END="# hardlink.ts ^^^"

# message shared by hardlink and symlink pairs: path B declared as directory ("/" at the end) while path A is not
MIXED_PAIR_ERROR="Path B ends with \"/\" (directory) but path A doesn't - add \"/\" to the end of path A to link directories"

# physical working directory - the same what process.cwd() returns in node
_CWD="$(pwd -P)"

# GNU stat (stat -c) or BSD/macOS stat (stat -f)
_STAT_KIND="bsd"
if stat -c '%i' / > /dev/null 2>&1; then
  _STAT_KIND="gnu"
fi

# Flag of mv which stops it from following target being a symlink to a directory
# (without it "mv tmp link_to_dir" moves tmp INTO that directory instead of replacing the symlink):
#   GNU / BusyBox: -T      BSD / macOS: -h
_MV_NO_DEREF="-h"
if [[ "$(mv --help 2>&1)" == *"-T"* ]]; then
  _MV_NO_DEREF="-T"
fi

GREEN=""
RESET=""
if [[ -t 1 ]]; then
  GREEN=$'\033[32m'
  RESET=$'\033[0m'
fi

# Expected, operator facing failure: message to stderr and exit 1.
# WARNING: never call it from inside of $(...) - exit would only leave the subshell.
function fail {
  printf '%s\n' "${1}" >&2
  exit 1
}

# ---------------------------------------------------------------------------------------------
# strings and paths (results in RET)
# ---------------------------------------------------------------------------------------------

# Remove leading and trailing whitespaces.
function trim {
  local V="${1}"
  V="${V#"${V%%[![:space:]]*}"}"
  V="${V%"${V##*[![:space:]]}"}"
  RET="${V}"
}

# Expand tilde to home directory: "~" and "~/something".
function expand_home {
  if [[ "${1}" == "~" ]]; then
    RET="${HOME}"
  elif [[ "${1}" == "~/"* ]]; then
    RET="${HOME}/${1:2}"
  else
    RET="${1}"
  fi
}

# Split path into normalized list of segments (global array PARTS):
# empty segments and "." are dropped, ".." removes previous segment (on the top level it is dropped).
#   /a/b/../c/./d//e/  ->  a c d e
function path_parts {
  local REST="${1}"
  local SEG
  PARTS=()
  while [[ -n "${REST}" ]]; do
    SEG="${REST%%/*}"
    if [[ "${REST}" == */* ]]; then
      REST="${REST#*/}"
    else
      REST=""
    fi
    case "${SEG}" in
      "" | ".") ;;
      "..")
        if [[ "${#PARTS[@]}" -gt 0 ]]; then
          unset "PARTS[$((${#PARTS[@]} - 1))]"
        fi
        ;;
      *)
        PARTS[${#PARTS[@]}]="${SEG}"
        ;;
    esac
  done
}

# Lexical normalization of ABSOLUTE path (nothing is checked on disk, symlinks are not resolved).
# Result never ends with "/" (except the root itself).
#   /a/b/../c/  ->  /a/c        /..  ->  /
function path_normalize {
  local SEG
  path_parts "${1}"
  RET=""
  for SEG in "${PARTS[@]}"; do
    RET="${RET}/${SEG}"
  done
  if [[ -z "${RET}" ]]; then
    RET="/"
  fi
}

# Counterpart of path.resolve(base, path) from node. Base has to be absolute.
#   path_resolve /a/b ./c/../d   ->  /a/b/d
#   path_resolve /a/b /x/y/      ->  /x/y       (absolute path ignores the base)
#   path_resolve /a/b ""         ->  /a/b
function path_resolve {
  if [[ "${2}" == /* ]]; then
    path_normalize "${2}"
  elif [[ -z "${2}" ]]; then
    path_normalize "${1}"
  else
    path_normalize "${1}/${2}"
  fi
}

# Counterpart of path.dirname() for normalized absolute path.
#   /a/b/c  ->  /a/b        /a  ->  /        /  ->  /
function path_dirname {
  RET="${1%/*}"
  if [[ -z "${RET}" ]]; then
    RET="/"
  fi
}

# Counterpart of path.relative(from, to) from node: how to get from directory "from" to "to".
# Both have to be absolute. Lexical operation. Empty string when both are the same.
#   path_relative /a/b/c /a/d/e   ->  ../../d/e
#   path_relative /a/b   /a/b/c   ->  c
#   path_relative /a/b/c /a       ->  ../..
function path_relative {
  local -a FROM_PARTS
  local -a TO_PARTS
  local I="0"
  local J
  path_parts "${1}"
  FROM_PARTS=("${PARTS[@]}")
  path_parts "${2}"
  TO_PARTS=("${PARTS[@]}")
  while [[ "${I}" -lt "${#FROM_PARTS[@]}" && "${I}" -lt "${#TO_PARTS[@]}" && "${FROM_PARTS[${I}]}" == "${TO_PARTS[${I}]}" ]]; do
    I="$((I + 1))"
  done
  RET=""
  for ((J = I; J < ${#FROM_PARTS[@]}; J++)); do
    RET="${RET}../"
  done
  for ((J = I; J < ${#TO_PARTS[@]}; J++)); do
    RET="${RET}${TO_PARTS[${J}]}/"
  done
  RET="${RET%/}"
}

# Counterpart of fs.realpathSync(): absolute path with all symlinks resolved (on every level).
# Path has to exist. Returns 1 (RET untouched) when it doesn't or when it can't be resolved.
function real_path {
  local P="${1}"
  local LINK
  local DIR
  local COUNT="0"
  # follow the chain of symlinks of the last segment
  while [[ -L "${P}" ]]; do
    COUNT="$((COUNT + 1))"
    if [[ "${COUNT}" -gt 64 ]]; then
      return 1
    fi
    LINK="$(readlink "${P}")" || return 1
    if [[ "${LINK}" == /* ]]; then
      P="${LINK}"
    else
      # relative target is relative to the physical directory of the symlink
      DIR="${P%/*}"
      DIR="$(cd -P "${DIR:-/}" 2> /dev/null && pwd -P)" || return 1
      P="${DIR%/}/${LINK}"
    fi
  done
  if [[ -d "${P}" ]]; then
    RET="$(cd -P "${P}" 2> /dev/null && pwd -P)" || return 1
  elif [[ -e "${P}" ]]; then
    DIR="${P%/*}"
    DIR="$(cd -P "${DIR:-/}" 2> /dev/null && pwd -P)" || return 1
    RET="${DIR%/}/${P##*/}"
  else
    return 1
  fi
}

# ---------------------------------------------------------------------------------------------
# filesystem helpers
# ---------------------------------------------------------------------------------------------

# Device, inode and size of the path in ST_DEV, ST_INO, ST_SIZE. Returns 1 when stat fails.
#   stat_get <path>          like lstat - symlink itself
#   stat_get <path> follow   like stat  - what the symlink points to
function stat_get {
  local OUT
  if [[ "${_STAT_KIND}" == "gnu" ]]; then
    if [[ "${2}" == "follow" ]]; then
      OUT="$(stat -L -c '%d %i %s' "${1}" 2> /dev/null)" || return 1
    else
      OUT="$(stat -c '%d %i %s' "${1}" 2> /dev/null)" || return 1
    fi
  else
    if [[ "${2}" == "follow" ]]; then
      OUT="$(stat -L -f '%d %i %z' "${1}" 2> /dev/null)" || return 1
    else
      OUT="$(stat -f '%d %i %z' "${1}" 2> /dev/null)" || return 1
    fi
  fi
  read -r ST_DEV ST_INO ST_SIZE <<< "${OUT}"
}

# Check if new entries can be created/replaced in the directory (needs write and search permission)
function is_writable_dir {
  [[ -w "${1}" && -x "${1}" ]]
}

# true when something exists under the path, checked like lstat (broken symlink counts too)
function lexists {
  [[ -e "${1}" || -L "${1}" ]]
}

# Compare content of two files. Sizes first, so files of different size are never read.
#   same_content <file A> <size A> <file B> <size B>
function same_content {
  if [[ "${2}" != "${4}" ]]; then
    return 1
  fi
  cmp -s "${1}" "${3}"
}

# Replace path B atomically: create new entry under temporary name next to B and rename it over B.
# rename is atomic, so B is never missing even if something fails midway.
#   replace_atomically <path B> hardlink <file A>
#   replace_atomically <path B> symlink <content of the symlink>
# Returns 1 with the reason in EXEC_ERR.
function replace_atomically {
  local TMP="${1}.hardlink_tmp_$$"
  local ERR
  rm -f "${TMP}" 2> /dev/null
  if [[ "${2}" == "hardlink" ]]; then
    ERR="$(ln "${3}" "${TMP}" 2>&1)"
  else
    ERR="$(ln -s -- "${3}" "${TMP}" 2>&1)"
  fi || {
    EXEC_ERR="${ERR}"
    return 1
  }
  ERR="$(mv -f "${_MV_NO_DEREF}" "${TMP}" "${1}" 2>&1)" || {
    rm -f "${TMP}" 2> /dev/null
    EXEC_ERR="${ERR}"
    return 1
  }
}

# Make sure parent directory of given path exists. Returns 1 with the reason in EXEC_ERR.
function make_parent_dir {
  local ERR
  path_dirname "${1}"
  ERR="$(mkdir -p "${RET}" 2>&1)" || {
    EXEC_ERR="${ERR}"
    return 1
  }
}

# ---------------------------------------------------------------------------------------------
# help page and template
# ---------------------------------------------------------------------------------------------

# Print help page and exit with code 1
# This is the full documentation of the tool - keep it in sync with the logic (and with hardlink.ts).
function show_help {
  cat << 'EEE'
Keeps path B linked to path A for every pair from a markdown config file.

Usage:
  /bin/bash bash/hardlink/hardlink.sh <path/to/config.md> [options]

  /bin/bash bash/hardlink/hardlink.sh ./config.md
  /bin/bash bash/hardlink/hardlink.sh ./config.md --pwd
  /bin/bash bash/hardlink/hardlink.sh ./config.md --pwd /custom/base/dir
  /bin/bash bash/hardlink/hardlink.sh ./config.md --gitignore ./path/to/.gitignore
  /bin/bash bash/hardlink/hardlink.sh ./config.md --unlink
  /bin/bash bash/hardlink/hardlink.sh ./config.md --aggressive
  /bin/bash bash/hardlink/hardlink.sh ./config.md --delete
  /bin/bash bash/hardlink/hardlink.sh --template                      # creates ./hardlink.md with example config
  /bin/bash bash/hardlink/hardlink.sh --template path/to/config.md    # creates example config under given path

Arrows (kind of link is always explicit):
  A -> B      hardlink           B is another name of file A (same inode). Files only, same filesystem only.
  A ~> B      relative symlink   B is a symlink with path to A relative to the directory of B.
  A ~~> B     absolute symlink   B is a symlink with absolute path to A.

  "?" right after the arrow (A ->? B, A ~>? B, A ~~>? B) makes the pair optional: it is skipped when path A
  doesn't exist. See "Optional pair" below.

File or directory (explicit too - decided by the end of path A, checked against the disk):
  path A without "/" at the end   A has to be a regular file
  path A with "/" at the end      A has to be a directory (only with ~> and ~~>)

    ./lib/test.ts -> ./bin/test.ts       hardlink to a file
    ./lib/test.ts ~> ./bin/test.ts       relative symlink to a file
    ./lib/test.ts ~~> ./bin/test.ts      absolute symlink to a file
    ./lib/ ~> ./bin/lib                  relative symlink to a directory
    ./lib/ ~~> ./bin/lib                 absolute symlink to a directory

  Errors:
    ./lib/ -> ./bin/lib                  hardlink to a directory is not possible - use ~> or ~~>
    ./lib -> ./bin/lib                   (lib is a directory) the same
    ./lib ~> ./bin/lib                   (lib is a directory) path A has to end with "/"
    ./lib/test.ts/ ~> ./bin/test.ts      (test.ts is a file) path A can't end with "/"
    ./lib/test.ts -> ./bin/              path B ends with "/" but path A doesn't

Config file format:
  One pair per line: <path A> <arrow> <path B> (spaces around the arrow are required).
  Paths can be in plain text, in quotes (paths with spaces) or in markdown link format [label](path).
  Tilde (~) expands to the current user's home directory.
  Lines which are not pairs (any other markdown, empty lines) are ignored.

  Pairs have to be inside of prettier ignore block (any number of blocks, any markdown around them):
    <!-- prettier-ignore-start -->
    ./lib/test.ts -> ./bin/test.ts
    <!-- prettier-ignore-end -->
  Otherwise prettier escapes characters like * and _ in paths (we*ird.txt -> we\*ird.txt).
  Pair outside of a block, not closed block, end without start, start inside of opened block -> error.

  Example config.md:
    any markdown here (but not pairs)

    <!-- prettier-ignore-start -->
    [one](./lib/test.ts) -> [two](./bin/test.ts)
    [one](./node_modules/some_lib/test.ts) -> [two](somewhere else/test.ts)
    path/to/file.log -> [two](./bin/path/to/file2.log)
    [one](./test/ttt.sh) ~> ./test/ttt2.sh
    <!-- prettier-ignore-end -->

    any markdown between blocks (but not pairs)

    <!-- prettier-ignore-start -->
    "path/with/ spaces /file log.log" -> [two](./bin/path/with/ spaces /file log2.log)
    ~/.test/ttt.sh ~~> [in home user](./test/ttt2.sh)
    [lib dir](./lib/) ~> [link](./bin/lib)
    <!-- prettier-ignore-end -->

Options:
  --pwd                     Resolve paths relative to current working directory
  --pwd <path>              Resolve paths relative to explicit <path> (also --pwd=<path>)
                            (default: paths are resolved relative to the directory of config.md)
  --gitignore <path>        Path to .gitignore to ensure every path B is ignored (also --gitignore=<path>)
  --unlink                  Turn file B of every hardlinked pair (->) back into independent copy of file A
                            (symlink pairs are skipped, cannot be used with --gitignore)
  --aggressive              Link like without it, but path B which is in the way is REPLACED instead of being
                            reported as an error: path A always wins, what was under path B is lost.
                            See "Aggressive (--aggressive)" below. Cannot be used with --unlink nor --delete.
  --delete                  Remove path B of every pair (file or symlink), nothing is linked.
                            See "Delete (--delete)" below. Cannot be used with --unlink, --aggressive nor --gitignore.
  --template [path]         Create example config under [path] (also --template=<path>) and exit.
                            Default path: ./hardlink.md (in current working directory).
                            Missing parent directories are created. Fails if the path already exists.
                            Cannot be used with config file nor with other options.
  --help, -h                Show this help page

  Unknown options and more than one config file are errors.

How it works:
  1. Validation of all pairs - nothing is changed, all errors are reported at once.
  2. Execution - only when there are no errors. Every line is printed with the action taken ("CHANGED" when
     something was changed on disk). Existing path B is replaced atomically, it is never missing.
  3. Update of gitignore (with --gitignore).

Hardlink (->) rules:
  - A has to exist, be a regular file and be readable.
  - B doesn't exist: parent directory (or nearest existing ancestor - missing directories are created) has to be
    a writable directory on the same filesystem as A (hardlinks cannot cross filesystems).
  - B is already a hardlink to A (same inode): skipped ("Already linked").
  - B is a file (or symlink to a file) with the same content as A: replaced with hardlink to A.
  - B has different content, is a broken symlink, is a directory, is on other filesystem -> error.

Symlink (~> and ~~>) rules:
  - A has to exist and be a regular file (or a directory when path A ends with "/").
  - B doesn't exist: symlink is created (missing parent directories too). Symlinks can cross filesystems.
  - B is a symlink exactly as expected: skipped ("Already linked").
  - B is a symlink resolving to A but in other form (relative vs absolute): replaced.
  - B is a symlink pointing elsewhere -> error (operator has to decide, nothing is touched).
  - File pair, B is a regular file with the same content as A (e.g. hardlink to A): replaced with symlink.
  - File pair, B is a regular file with different content -> error.
  - Directory pair, B is a real directory (no way to compare it with A) or a file -> error.

Aggressive (--aggressive):
  The same two phases, the same checks of path A, of the place for path B and of the filesystem. Only these
  cases stop being errors - path B is replaced (atomically) with the link and the line is marked "OVERWRITTEN":
  - hardlink pair: B is a file with different content, a file which is not readable, a broken symlink,
    a symlink leading to something which is not a regular file.
  - symlink pair: B is a symlink pointing elsewhere, a regular file with different content (or one which can't be
    compared), a regular file in a directory pair.
  Still an error with --aggressive: anything wrong with path A, B being a real directory (never removed), parent of B
  not writable, A and B on different filesystems (hardlink), path B used by two different pairs.
  Typical use: copies went stale because file A was replaced (saved through a temporary file, git checkout)
  instead of being written in place - hardlink broke and file B stayed with the old content.

Delete (--delete):
  Removes path B of every pair: regular file (also hardlink to A - file A stays), or symlink (the symlink itself,
  never what it points to). Path A is not checked and never touched. Parent directories are left in place.
  Validation first (nothing is removed when it fails): B is a real directory (remove it manually), B is the
  same file as A (it would remove the source), parent of B is not writable -> error.
  B which doesn't exist is fine ("Nothing to delete"). Run without --delete afterwards to link everything again.

Optional pair (->?, ~>?, ~~>?):
  For path A which exists only on some machines (e.g. config of an application which is not installed in CI).
  - A exists: exactly like the arrow without "?" - the same checks, the same errors.
  - A doesn't exist: the pair is skipped ("Skipped"), it is not an error. Path B is not checked and not touched,
    whatever is there (also with --aggressive).
  - With --gitignore path B of a skipped pair is still added, so gitignore is the same on every machine.
  - --unlink and --delete work like for the arrow without "?" (they never require path A).

Other safety nets:
  - The same path B used by two pairs with different path A or different arrow -> error.

Gitignore (--gitignore <path>):
  Every path B (relative to the directory of gitignore) is added to that file (if not already present).
  If the gitignore contains the block delimiters:
    # hardlink.ts vvv
    # hardlink.ts ^^^
  new entries are inserted inside this block. If either delimiter is missing, entries are appended to the end.
  Entry without "/" inside gets leading "/" (otherwise gitignore would match it on every level).
  Characters special for gitignore are escaped (\ * ? [ leading # and !, trailing spaces).
  Symlink to a directory is added without trailing "/" (git sees symlink as a file).
  Path B outside of the directory of gitignore is an error.

This is the pure bash version of bash/hardlink/hardlink.ts (node bash/hardlink/hardlink.ts --help) - both work the same way.
EEE
  exit 1
}

# Example config created by --template.
# WARNING: it goes through the same parser as every config, so outside of prettier ignore blocks
# there can't be any line with an arrow surrounded by spaces (it would be a pair outside of the block).
# Test 039 runs generated template as a real config to guard that.
function print_template {
  cat << 'EEE'
```sh

/bin/bash bash/hardlink/hardlink.sh hardlink.md --gitignore .gitignore
/bin/bash bash/hardlink/hardlink.sh --help

```

Arrows (spaces around the arrow are required):

- SOURCE ->|~>|~~> TARGET
- where SOURSE|TARGET can be ./test/log || "./test/log" || [whatever](./test/my file.log)
- `->` hardlink (files only)
- `~>` relative symlink (file or directory)
- `~~>` absolute symlink (file or directory)
- `?` right after the arrow (`->?`, `~>?`, `~~>?`): optional pair, skipped when SOURCE doesn't exist
- directories have to end with / in SOURCE

<!-- prettier-ignore-start -->
./lib/test.ts -> ./bin/test.ts
[label a](./lib/test.ts) ~> [label b](./bin/relative link.ts)
"./lib/test.ts" ~~> "./bin/absolute link.ts"
<!-- prettier-ignore-end -->

EEE
}

# --template [path]: create example config under given path (default: DEFAULT_TEMPLATE_PATH in cwd).
#   - path already exists (file, directory, even broken symlink) -> error, nothing is overwritten
#   - missing parent directories are created
# Absolute path of created file in RET.
function create_template {
  local RAW="${1:-${DEFAULT_TEMPLATE_PATH}}"
  local RESOLVED
  local ERR

  expand_home "${RAW}"
  path_resolve "${_CWD}" "${RET}"
  RESOLVED="${RET}"

  # lexists: broken symlink also counts as "something is already there"
  if lexists "${RESOLVED}"; then
    fail "Error: --template: path \"${RAW}\" already exists, refusing to overwrite it: \"${RESOLVED}\""
  fi

  path_dirname "${RESOLVED}"
  # noclobber - fail if the file appeared in the meantime, never overwrite
  ERR="$(mkdir -p "${RET}" 2>&1 && { set -o noclobber; print_template > "${RESOLVED}"; } 2>&1)" || {
    fail "Error: --template: cannot create \"${RESOLVED}\": ${ERR}"
  }

  RET="${RESOLVED}"
}

# ---------------------------------------------------------------------------------------------
# CLI arguments
# ---------------------------------------------------------------------------------------------

OPT_HELP="0"
OPT_UNLINK="0"
# --aggressive: path B which is in the way (different content, symlink pointing elsewhere, ...) is replaced, not reported
OPT_AGGRESSIVE="0"
# --delete: remove path B of every pair, nothing is linked
OPT_DELETE="0"
OPT_USE_CWD="0"
OPT_TEMPLATE="0"
# "1" when given option/argument was provided, value next to it (value alone can't tell: it might be empty)
OPT_HAS_CONFIG="0"
OPT_CONFIG=""
OPT_HAS_PWD="0"
OPT_PWD=""
OPT_HAS_GITIGNORE="0"
OPT_GITIGNORE=""
OPT_HAS_TEMPLATE_PATH="0"
OPT_TEMPLATE_PATH=""

# Parse CLI arguments into OPT_* variables
#
# Unknown options and extra positional arguments are errors: silently ignoring a typo
# like --unlnk would run link mode instead of unlink mode.
function parse_args {
  local -a ARGS
  local COUNT="${#}"
  local I
  local ARG
  local NEXT
  local HAS_NEXT
  # "1" when value of --pwd was taken from the next argument (not from --pwd=<path>)
  local PWD_FROM_NEXT_ARG="0"

  ARGS=("${@}")

  for ((I = 0; I < COUNT; I++)); do
    ARG="${ARGS[${I}]}"

    # next argument which can be taken as a value: exists, not empty and is not another option
    NEXT=""
    HAS_NEXT="0"
    if [[ "$((I + 1))" -lt "${COUNT}" ]]; then
      NEXT="${ARGS[$((I + 1))]}"
      if [[ -n "${NEXT}" && "${NEXT}" != -* ]]; then
        HAS_NEXT="1"
      fi
    fi

    case "${ARG}" in
      --help | -h)
        OPT_HELP="1"
        ;;
      --pwd)
        if [[ "${HAS_NEXT}" == "1" ]]; then
          OPT_HAS_PWD="1"
          OPT_PWD="${NEXT}"
          PWD_FROM_NEXT_ARG="1"
          I="$((I + 1))"
        else
          OPT_USE_CWD="1"
        fi
        ;;
      --pwd=*)
        if [[ -z "${ARG#--pwd=}" ]]; then
          fail "Error: --pwd= requires a path (use --pwd alone for current working directory)."
        fi
        OPT_HAS_PWD="1"
        OPT_PWD="${ARG#--pwd=}"
        PWD_FROM_NEXT_ARG="0"
        ;;
      --unlink)
        OPT_UNLINK="1"
        ;;
      --aggressive)
        OPT_AGGRESSIVE="1"
        ;;
      --delete)
        OPT_DELETE="1"
        ;;
      --template)
        # path is optional - next argument is taken as the path unless it is another option
        OPT_TEMPLATE="1"
        if [[ "${HAS_NEXT}" == "1" ]]; then
          OPT_HAS_TEMPLATE_PATH="1"
          OPT_TEMPLATE_PATH="${NEXT}"
          I="$((I + 1))"
        fi
        ;;
      --template=*)
        if [[ -z "${ARG#--template=}" ]]; then
          fail "Error: --template= requires a path (use --template alone for ./${DEFAULT_TEMPLATE_PATH})."
        fi
        OPT_TEMPLATE="1"
        OPT_HAS_TEMPLATE_PATH="1"
        OPT_TEMPLATE_PATH="${ARG#--template=}"
        ;;
      --absolute-symlink-dir)
        # flag from the times when kind of link was guessed - point operator to the new notation
        fail "Error: Option \"--absolute-symlink-dir\" was removed - use \"~~>\" arrow in config file for absolute symlink (\"~>\" for relative one)."
        ;;
      --gitignore)
        if [[ "${HAS_NEXT}" == "1" ]]; then
          OPT_HAS_GITIGNORE="1"
          OPT_GITIGNORE="${NEXT}"
          I="$((I + 1))"
        else
          fail "Error: --gitignore requires a file path argument."
        fi
        ;;
      --gitignore=*)
        if [[ -z "${ARG#--gitignore=}" ]]; then
          fail "Error: --gitignore requires a file path argument."
        fi
        OPT_HAS_GITIGNORE="1"
        OPT_GITIGNORE="${ARG#--gitignore=}"
        ;;
      -*)
        fail "Error: Unknown option \"${ARG}\" (use --help to list available options)."
        ;;
      *)
        if [[ "${OPT_HAS_CONFIG}" == "1" ]]; then
          fail "Error: Unexpected extra argument \"${ARG}\" (config file already given: \"${OPT_CONFIG}\")."
        else
          OPT_HAS_CONFIG="1"
          OPT_CONFIG="${ARG}"
        fi
        ;;
    esac
  done

  # "hardlink.sh --pwd config.md": --pwd swallowed the only positional argument.
  # Without config file there is nothing to do, so it can only mean: bare --pwd (cwd) + config file.
  if [[ "${OPT_HAS_CONFIG}" == "0" && "${OPT_HAS_PWD}" == "1" && "${PWD_FROM_NEXT_ARG}" == "1" ]]; then
    OPT_HAS_CONFIG="1"
    OPT_CONFIG="${OPT_PWD}"
    OPT_HAS_PWD="0"
    OPT_PWD=""
    OPT_USE_CWD="1"
  fi
}

# ---------------------------------------------------------------------------------------------
# config file
# ---------------------------------------------------------------------------------------------

# Parsed pairs - parallel arrays, one index = one pair:
P_LINE=()   # line from config.md as is
P_RAW_A=()  # path A as written in config.md
P_RAW_B=()  # path B as written in config.md
P_RES_A=()  # absolute path A
P_RES_B=()  # absolute path B
P_ARROW=()  # arrow as written in config.md: "->", "~>" or "~~>", with "?" at the end when the pair is optional
P_OPTIONAL=() # "1" when the arrow ends with "?" ("->?", "~>?", "~~>?"): missing path A is not an error, the pair is skipped
P_KIND=()   # kind of link derived from the arrow: hardlink | symlink-relative | symlink-absolute
P_IS_DIR=() # "1" when path A ends with "/" - path A is declared to be a directory (allowed only for symlinks)
P_TARGET=() # only for symlink pairs: what symlink B should contain (relative or absolute path to A)

# Parse a raw path token which can be:
# - markdown link: [label](target/path)
# - quoted path: "target/path" or 'target/path'
# - plain text path: target/path
function extract_path {
  local CLEANED
  trim "${1}"
  CLEANED="${RET}"
  # [label](path): label ends on the first "](", path is everything up to the closing ")"
  if [[ "${CLEANED}" == "["*"]("*")" ]]; then
    CLEANED="${CLEANED#*\]\(}"
    CLEANED="${CLEANED%\)}"
    trim "${CLEANED}"
    CLEANED="${RET}"
  fi
  if [[ ("${CLEANED}" == '"'* && "${CLEANED}" == *'"') || ("${CLEANED}" == "'"* && "${CLEANED}" == *"'") ]]; then
    if [[ "${#CLEANED}" -ge 2 ]]; then
      CLEANED="${CLEANED:1:$((${#CLEANED} - 2))}"
    else
      CLEANED=""
    fi
  fi
  RET="${CLEANED}"
}

# Split trimmed line "<path A> <arrow> <path B>" on the FIRST arrow surrounded by whitespaces.
# Returns 1 when the line is not a pair, otherwise raw tokens in PAIR_A, PAIR_ARROW, PAIR_B.
#   a.txt -> b.txt           PAIR_A="a.txt"  PAIR_ARROW="->"  PAIR_B="b.txt"
#   a ~> b -> c              PAIR_A="a"      PAIR_ARROW="~>"  PAIR_B="b -> c"
#   a.txt ->? b.txt          PAIR_A="a.txt"  PAIR_ARROW="->?" PAIR_B="b.txt"    (optional pair)
#   a->b    /    a ->b       not a pair (no whitespaces around the arrow)
function split_pair {
  local REST="${1}"
  local LEFT=""
  local HEAD
  local AFTER
  local SPACES
  local TAIL

  while [[ "${REST}" == *[[:space:]]* ]]; do
    # REST = HEAD (no whitespaces) + SPACES + TAIL (starts with not whitespace)
    HEAD="${REST%%[[:space:]]*}"
    AFTER="${REST:${#HEAD}}"
    SPACES="${AFTER%%[![:space:]]*}"
    TAIL="${AFTER:${#SPACES}}"

    PAIR_ARROW=""
    case "${TAIL}" in
      "->"[[:space:]]*) PAIR_ARROW="->" ;;
      "~>"[[:space:]]*) PAIR_ARROW="~>" ;;
      "~~>"[[:space:]]*) PAIR_ARROW="~~>" ;;
      "->?"[[:space:]]*) PAIR_ARROW="->?" ;;
      "~>?"[[:space:]]*) PAIR_ARROW="~>?" ;;
      "~~>?"[[:space:]]*) PAIR_ARROW="~~>?" ;;
    esac

    if [[ -n "${PAIR_ARROW}" ]]; then
      PAIR_A="${LEFT}${HEAD}"
      TAIL="${TAIL:${#PAIR_ARROW}}"
      # whitespaces between the arrow and path B
      PAIR_B="${TAIL#"${TAIL%%[![:space:]]*}"}"
      return 0
    fi

    LEFT="${LEFT}${HEAD}${SPACES}"
    REST="${TAIL}"
  done

  return 1
}

# Parse config file lines into pairs of paths (arrays P_*)
#
# Line format: <path A> <arrow> <path B>, arrow decides about kind of link:
#   ->   hardlink
#   ~>   relative symlink (target relative to the directory of B)
#   ~~>  absolute symlink
# "?" right after the arrow ("->?", "~>?", "~~>?"): optional pair, see P_OPTIONAL.
# Only syntax is handled here - what is allowed for which arrow is checked in validation phase.
#
# Pairs are accepted only inside of <!-- prettier-ignore-start --> ... <!-- prettier-ignore-end --> blocks
# (any number of blocks). Without it prettier escapes characters like * and _ in paths and silently changes them.
# Fails listing all anomalies with line numbers:
#   - pair outside of a block (before, between or after blocks)
#   - block never closed
#   - end of block without start
#   - start of block inside of already opened block
#
#   parse_config_file <path to config> <base directory>
function parse_config_file {
  local CONFIG="${1}"
  local BASE_DIR="${2}"
  local -a BLOCK_ERRORS
  local LINE
  local TRIMMED
  local LINE_NUMBER="0"
  # line number (1 based) where currently opened block started, 0 when we are outside of any block
  local BLOCK_OPENED_AT="0"
  local RAW_A
  local RAW_B
  local RES_A
  local RES_B
  local KIND
  local OPTIONAL
  local IS_DIR
  local TARGET
  local MSG
  local ERROR

  BLOCK_ERRORS=()

  # "|| [[ -n ... ]]": last line without new line at the end
  while IFS= read -r LINE || [[ -n "${LINE}" ]]; do
    LINE="${LINE%$'\r'}"
    LINE_NUMBER="$((LINE_NUMBER + 1))"
    trim "${LINE}"
    TRIMMED="${RET}"

    if [[ -z "${TRIMMED}" ]]; then
      continue
    fi

    if [[ "${TRIMMED}" == "${BLOCK_START}" ]]; then
      if [[ "${BLOCK_OPENED_AT}" == "0" ]]; then
        BLOCK_OPENED_AT="${LINE_NUMBER}"
      else
        BLOCK_ERRORS+=("line ${LINE_NUMBER}: ${BLOCK_START} inside of the block opened in line ${BLOCK_OPENED_AT} (missing ${BLOCK_END}?)")
      fi
      continue
    fi

    if [[ "${TRIMMED}" == "${BLOCK_END}" ]]; then
      if [[ "${BLOCK_OPENED_AT}" == "0" ]]; then
        BLOCK_ERRORS+=("line ${LINE_NUMBER}: ${BLOCK_END} without ${BLOCK_START} above it")
      else
        BLOCK_OPENED_AT="0"
      fi
      continue
    fi

    if split_pair "${TRIMMED}"; then
      if [[ "${BLOCK_OPENED_AT}" == "0" ]]; then
        BLOCK_ERRORS+=("line ${LINE_NUMBER}: pair outside of the block: ${TRIMMED}")
        continue
      fi

      extract_path "${PAIR_A}"
      RAW_A="${RET}"
      extract_path "${PAIR_B}"
      RAW_B="${RET}"

      expand_home "${RAW_A}"
      path_resolve "${BASE_DIR}" "${RET}"
      RES_A="${RET}"
      expand_home "${RAW_B}"
      path_resolve "${BASE_DIR}" "${RET}"
      RES_B="${RET}"

      # path A ending with "/" declares a directory (path_resolve above already stripped that "/")
      IS_DIR="0"
      if [[ "${RAW_A}" == */ ]]; then
        IS_DIR="1"
      fi

      # symlink content: absolute path to A ("~~>"), or path to A relative to the directory of B ("~>")
      TARGET=""
      OPTIONAL="0"
      if [[ "${PAIR_ARROW}" == *"?" ]]; then
        OPTIONAL="1"
      fi
      # the arrow without "?"
      case "${PAIR_ARROW%"?"}" in
        "->")
          KIND="hardlink"
          ;;
        "~>")
          KIND="symlink-relative"
          path_dirname "${RES_B}"
          path_relative "${RET}" "${RES_A}"
          TARGET="${RET:-.}"
          ;;
        *)
          KIND="symlink-absolute"
          TARGET="${RES_A}"
          ;;
      esac

      P_LINE+=("${LINE}")
      P_RAW_A+=("${RAW_A}")
      P_RAW_B+=("${RAW_B}")
      P_RES_A+=("${RES_A}")
      P_RES_B+=("${RES_B}")
      P_ARROW+=("${PAIR_ARROW}")
      P_OPTIONAL+=("${OPTIONAL}")
      P_KIND+=("${KIND}")
      P_IS_DIR+=("${IS_DIR}")
      P_TARGET+=("${TARGET}")
    fi
  done < "${CONFIG}"

  if [[ "${BLOCK_OPENED_AT}" != "0" ]]; then
    BLOCK_ERRORS+=("line ${BLOCK_OPENED_AT}: block opened here is never closed (missing ${BLOCK_END})")
  fi

  if [[ "${#BLOCK_ERRORS[@]}" -gt 0 ]]; then
    MSG="Error: config file: pairs have to be inside of ${BLOCK_START} ... ${BLOCK_END} block (otherwise prettier escapes characters like * and _ in paths):"
    for ERROR in "${BLOCK_ERRORS[@]}"; do
      MSG="${MSG}"$'\n'"   ${ERROR}"
    done
    fail "${MSG}"
  fi
}

# Copy pair of given index from arrays P_* to plain variables used by validation and execution.
function load_pair {
  RAW_LINE="${P_LINE[${1}]}"
  RAW_A="${P_RAW_A[${1}]}"
  RAW_B="${P_RAW_B[${1}]}"
  RES_A="${P_RES_A[${1}]}"
  RES_B="${P_RES_B[${1}]}"
  ARROW="${P_ARROW[${1}]}"
  OPTIONAL="${P_OPTIONAL[${1}]}"
  KIND="${P_KIND[${1}]}"
  IS_DIR="${P_IS_DIR[${1}]}"
  TARGET="${P_TARGET[${1}]}"
}

# ---------------------------------------------------------------------------------------------
# validation phase (nothing is changed here, only checks)
# ---------------------------------------------------------------------------------------------

# error about path A / path B of the current pair, formatted with header, into V_ERR
function err_a {
  V_ERR="${NAME_A} A [${RAW_A}] error:"$'\n'"   ${1}"
}

function err_b {
  V_ERR="${NAME_B} B [${RAW_B}] error:"$'\n'"   ${1}"
}

# Validate the place where missing path B will be created (shared by hardlink and symlink pairs).
#   validate_missing_b_parent <path B> <device of A>   also check B lands on the same filesystem as A (hardlinks)
#   validate_missing_b_parent <path B> ""              skip filesystem check (symlinks can cross filesystems)
# Error message in VP_ERR, empty when all good.
function validate_missing_b_parent {
  local PARENT_B
  local ANCESTOR

  VP_ERR=""

  path_dirname "${1}"
  PARENT_B="${RET}"

  # - check if parent directory of file B exist
  #   nearest existing ancestor: ANCESTOR == PARENT_B when parent exists, otherwise it is the first existing path above it
  ANCESTOR="${PARENT_B}"
  while [[ ! -e "${ANCESTOR}" && "${ANCESTOR}" != "/" ]]; do
    path_dirname "${ANCESTOR}"
    ANCESTOR="${RET}"
  done

  # - parent (or nearest existing ancestor) has to be a directory - if it is a file then neither mkdir nor link can succeed
  if [[ ! -d "${ANCESTOR}" ]]; then
    VP_ERR="Parent path \"${ANCESTOR}\" is not a directory"
    return
  fi

  if [[ "${ANCESTOR}" == "${PARENT_B}" ]]; then
    # - check if parent directory of file B is writable (if I have rights to create new hardlink in this directory)
    if ! is_writable_dir "${PARENT_B}"; then
      VP_ERR="Parent directory \"${PARENT_B}\" is not writable"
      return
    fi
  else
    # if directory doesn't exist then check if we have rights to create it
    if ! is_writable_dir "${ANCESTOR}"; then
      VP_ERR="Cannot create parent directory for \"${1}\": Directory \"${ANCESTOR}\" is not writable."
      return
    fi
  fi

  # - hardlinks cannot cross filesystems - file B will land on the filesystem of its nearest existing ancestor
  if [[ -n "${2}" ]]; then
    stat_get "${ANCESTOR}" follow
    if [[ "${ST_DEV}" != "${2}" ]]; then
      VP_ERR="File A and file B are on different filesystems (hardlinks cannot cross filesystems): file B would land on \"${ANCESTOR}\""
    fi
  fi
}

# Validation of hardlink pair ("->") loaded with load_pair.
# Error message (already formatted with "File A"/"File B" header) in V_ERR, empty when all good.
#
# With --aggressive (OPT_AGGRESSIVE): path B which is in the way (different content, not readable, broken symlink, symlink
# leading to something which is not a regular file) is not an error - it will be replaced with hardlink to
# file A, the reason lands in V_OVERWRITTEN. Everything else (path A, real directory under path B, parent directory,
# filesystem) is checked exactly like without it.
function validate_file_pair {
  local A_DEV
  local A_INO
  local A_SIZE
  local B_SIZE
  local IS_SYMLINK_B="0"
  # "1" when path B leads to something (not a broken symlink)
  local HAS_STAT_B="1"
  # only with --aggressive: what was wrong with path B (it is replaced anyway), empty when nothing
  local OVERWRITTEN=""

  V_ERR=""
  V_OVERWRITTEN=""
  NAME_A="File"
  NAME_B="File"

  # - path A ends with "/" (directory) - hardlink to a directory is not possible
  if [[ "${IS_DIR}" == "1" ]]; then
    V_ERR="Directory A [${RAW_A}] error:"$'\n'"   Hardlink (\"->\") to a directory is not possible - use \"~>\" (relative symlink) or \"~~>\" (absolute symlink)"
    return
  fi

  # - path B ends with "/" (directory) but path A doesn't - mixed pair, most likely "/" is missing at the end of path A
  if [[ "${RAW_B}" == */ ]]; then
    err_b "${MIXED_PAIR_ERROR}"
    return
  fi

  # - we will check if something exist under path A (it has to exist, if nothing is there then error)
  if [[ ! -e "${RES_A}" ]]; then
    err_a "File does not exist: \"${RES_A}\""
    return
  fi

  # - check the thing under path A is a file
  if [[ -d "${RES_A}" ]]; then
    err_a "Path is a directory - hardlink (\"->\") to a directory is not possible, use symlink: \"dir/ ~> link\" or \"dir/ ~~> link\" (path A of a directory has to end with \"/\"): \"${RES_A}\""
    return
  fi
  if [[ ! -f "${RES_A}" ]]; then
    err_a "Path is not a regular file: \"${RES_A}\""
    return
  fi

  # - check if file A is readable
  if [[ ! -r "${RES_A}" ]]; then
    err_a "File is not readable: \"${RES_A}\""
    return
  fi

  stat_get "${RES_A}" follow
  A_DEV="${ST_DEV}"
  A_INO="${ST_INO}"
  A_SIZE="${ST_SIZE}"

  # if all checks about file A are ok only then continue all checks for path B:
  # lexists on purpose (not -e): broken symlink under path B "doesn't exist" for -e,
  # but ln would then fail in the middle of execution phase
  if ! lexists "${RES_B}"; then
    # when file B doesn't exist:
    #   parent directory checks (exists / is directory / writable / can be created / same filesystem as A)
    #   live in validate_missing_b_parent() since symlink pairs use them too
    validate_missing_b_parent "${RES_B}" "${A_DEV}"
    if [[ -n "${VP_ERR}" ]]; then
      err_b "${VP_ERR}"
    fi
    return
  fi

  if [[ -L "${RES_B}" ]]; then
    IS_SYMLINK_B="1"
  fi

  # what path B leads to (the file itself, or target of the symlink)
  if [[ ! -e "${RES_B}" ]]; then
    if [[ "${IS_SYMLINK_B}" == "0" ]]; then
      err_b "Cannot access path: \"${RES_B}\""
      return
    fi
    if [[ "${OPT_AGGRESSIVE}" == "0" ]]; then
      err_b "Path is a broken symlink (points to \"$(readlink "${RES_B}")\"), remove it manually: \"${RES_B}\""
      return
    fi
    HAS_STAT_B="0"
    OVERWRITTEN="Path B was a broken symlink (pointed to \"$(readlink "${RES_B}")\")"
  fi

  if [[ "${HAS_STAT_B}" == "1" ]]; then
    # - check if file B is a file
    #   --aggressive: symlink leading to a directory (or anything which is not a regular file) is replaced,
    #   real directory under path B never is
    if [[ ! -f "${RES_B}" ]]; then
      if [[ "${OPT_AGGRESSIVE}" == "0" || "${IS_SYMLINK_B}" == "0" ]]; then
        err_b "Path is not a regular file: \"${RES_B}\""
        return
      fi
      HAS_STAT_B="0"
      OVERWRITTEN="Path B was a symlink leading to something which is not a regular file (pointed to \"$(readlink "${RES_B}")\")"
    else
      stat_get "${RES_B}" follow
      B_SIZE="${ST_SIZE}"

      # - VERY IMPORTANT: check if file A and file B are hardlinks to the same inode if yes then skip further checking and move on to next line in config.md - all is good
      #   symlink B pointing to file A also leads to the inode of A, but it is not a hardlink - it will be replaced with one
      if [[ "${IS_SYMLINK_B}" == "0" && "${A_DEV}" == "${ST_DEV}" && "${A_INO}" == "${ST_INO}" ]]; then
        return
      fi

      # - check if file B is readable
      if [[ ! -r "${RES_B}" ]]; then
        if [[ "${OPT_AGGRESSIVE}" == "0" ]]; then
          err_b "File is not readable: \"${RES_B}\""
          return
        fi
        OVERWRITTEN="File B was not readable (its content was not compared with file A)"
      fi
    fi
  fi

  # - check if file B is writable (if I have rights to remove it and create new hardlink in its place)
  #   removing/replacing file B is an operation on its parent directory, so it is the parent directory
  #   which has to be writable - write permission on file B itself doesn't matter
  path_dirname "${RES_B}"
  if ! is_writable_dir "${RET}"; then
    err_b "Parent directory \"${RET}\" is not writable (needed to replace file B)"
    return
  fi

  # - hardlinks cannot cross filesystems - check it upfront so file B is never touched when linking would fail anyway
  #   lstat: for symlink B it is the place where the symlink lives which matters, not where it points to
  stat_get "${RES_B}"
  if [[ "${A_DEV}" != "${ST_DEV}" ]]; then
    err_b "File A and file B are on different filesystems (hardlinks cannot cross filesystems): \"${RES_A}\" vs \"${RES_B}\""
    return
  fi

  # - check if file A and file B have the same content (if they don't then error)
  #   (skipped when --aggressive already found a reason to replace path B)
  if [[ -z "${OVERWRITTEN}" && "${HAS_STAT_B}" == "1" ]] && ! same_content "${RES_A}" "${A_SIZE}" "${RES_B}" "${B_SIZE}"; then
    if [[ "${OPT_AGGRESSIVE}" == "0" ]]; then
      err_b "Content of file B does not match content of file A"
      return
    fi
    OVERWRITTEN="Content of file B did not match content of file A"
  fi

  V_OVERWRITTEN="${OVERWRITTEN}"
}

# Validation of symlink pair ("~>" or "~~>") loaded with load_pair, file or directory.
#   - path A ends with "/"  -> A has to be an existing directory
#   - otherwise             -> A has to be an existing regular file
# Path B has to be missing (symlink will be created), be a symlink resolving to A,
# or (file pair only) be a regular file with the same content as A (it will be replaced with symlink).
# Error message (already formatted with "File A"/"Directory A"/"Symlink B" header) in V_ERR, empty when all good.
#
# With --aggressive (OPT_AGGRESSIVE): path B which is in the way (symlink pointing elsewhere, regular file with other content,
# regular file in directory pair) is not an error - it will be replaced, the reason lands in V_OVERWRITTEN.
# Real directory under path B is never replaced.
function validate_symlink_pair {
  local A_DEV
  local A_INO
  local A_SIZE
  local PARENT_B
  local CURRENT
  local REAL_B
  local RESOLVES_TO_A="0"
  local OVERWRITTEN=""

  V_ERR=""
  V_OVERWRITTEN=""
  NAME_A="File"
  if [[ "${IS_DIR}" == "1" ]]; then
    NAME_A="Directory"
  fi
  NAME_B="Symlink"

  # - path B ends with "/" (directory) but path A doesn't - mixed pair, most likely "/" is missing at the end of path A
  if [[ "${IS_DIR}" == "0" && "${RAW_B}" == */ ]]; then
    err_b "${MIXED_PAIR_ERROR}"
    return
  fi

  # - thing under path A has to exist
  if [[ ! -e "${RES_A}" ]]; then
    err_a "${NAME_A} does not exist: \"${RES_A}\""
    return
  fi

  if [[ "${IS_DIR}" == "1" ]]; then
    # - thing under path A has to be a directory (trailing "/" in config.md promises that)
    if [[ ! -d "${RES_A}" ]]; then
      err_a "Path is not a directory (path A ends with \"/\"): \"${RES_A}\""
      return
    fi
  else
    # - directory has to be declared explicitly with "/" at the end of path A
    if [[ -d "${RES_A}" ]]; then
      err_a "Path is a directory but path A doesn't end with \"/\" - add \"/\" to the end of path A to link a directory: \"${RES_A}\""
      return
    fi
    # - thing under path A has to be a regular file (no trailing "/" in config.md promises that)
    if [[ ! -f "${RES_A}" ]]; then
      err_a "Path is not a regular file: \"${RES_A}\""
      return
    fi
  fi

  stat_get "${RES_A}" follow
  A_DEV="${ST_DEV}"
  A_INO="${ST_INO}"
  A_SIZE="${ST_SIZE}"

  # - path B doesn't exist: symlink will be created, check its parent (no filesystem check - symlinks can cross filesystems)
  if ! lexists "${RES_B}"; then
    validate_missing_b_parent "${RES_B}" ""
    if [[ -n "${VP_ERR}" ]]; then
      err_b "${VP_ERR}"
    fi
    return
  fi

  path_dirname "${RES_B}"
  PARENT_B="${RET}"

  if [[ -L "${RES_B}" ]]; then
    CURRENT="$(readlink "${RES_B}")"

    # - symlink B points exactly where it should - all is good, skip
    if [[ "${CURRENT}" == "${TARGET}" ]]; then
      return
    fi

    # - symlink B resolves to A but in different form (relative vs absolute, e.g. after changing "~>" to "~~>")
    #   it will be replaced, so parent directory has to be writable
    #   (compared as written and after resolving all symlinks on the way)
    path_resolve "${PARENT_B}" "${CURRENT}"
    if [[ "${RET}" == "${RES_A}" ]]; then
      RESOLVES_TO_A="1"
    elif real_path "${RES_B}"; then
      REAL_B="${RET}"
      if real_path "${RES_A}" && [[ "${REAL_B}" == "${RET}" ]]; then
        RESOLVES_TO_A="1"
      fi
    fi

    if [[ "${RESOLVES_TO_A}" == "1" ]]; then
      if ! is_writable_dir "${PARENT_B}"; then
        err_b "Parent directory \"${PARENT_B}\" is not writable (needed to replace symlink B)"
      fi
      return
    fi

    # - symlink B points somewhere else - don't touch it, operator has to decide
    if [[ "${OPT_AGGRESSIVE}" == "0" ]]; then
      err_b "Symlink points to \"${CURRENT}\" but expected \"${TARGET}\" (path A: \"${RES_A}\")"
      return
    fi
    #   --aggressive: operator decided - it will be replaced, so parent directory has to be writable
    if ! is_writable_dir "${PARENT_B}"; then
      err_b "Parent directory \"${PARENT_B}\" is not writable (needed to replace symlink B)"
      return
    fi
    V_OVERWRITTEN="Symlink B pointed to \"${CURRENT}\" instead of \"${TARGET}\""
    return
  fi

  # - path B is a real directory - we have no way to compare it with path A
  if [[ -d "${RES_B}" ]]; then
    err_b "Path is a real directory, not a symlink - no way to compare it with path A, remove it manually if it should become a symlink: \"${RES_B}\""
    return
  fi

  # - file pair and path B is a regular file (e.g. hardlink to A after changing "->" to "~>"):
  #   it will be replaced with symlink, but only when nothing is lost - content has to be the same as in file A
  #   --aggressive: content doesn't matter, file B is replaced anyway
  if [[ "${IS_DIR}" == "0" && -f "${RES_B}" ]]; then
    stat_get "${RES_B}"
    if [[ "${A_DEV}" != "${ST_DEV}" || "${A_INO}" != "${ST_INO}" ]]; then
      if [[ ! -r "${RES_A}" ]]; then
        if [[ "${OPT_AGGRESSIVE}" == "0" ]]; then
          err_a "File is not readable (needed to compare it with file B): \"${RES_A}\""
          return
        fi
        OVERWRITTEN="Path B was a regular file and its content could not be compared with file A"
      elif [[ ! -r "${RES_B}" ]]; then
        if [[ "${OPT_AGGRESSIVE}" == "0" ]]; then
          err_b "File is not readable: \"${RES_B}\""
          return
        fi
        OVERWRITTEN="Path B was a regular file and its content could not be compared with file A"
      elif ! same_content "${RES_A}" "${A_SIZE}" "${RES_B}" "${ST_SIZE}"; then
        if [[ "${OPT_AGGRESSIVE}" == "0" ]]; then
          err_b "Path is a regular file and its content does not match content of file A (it would be replaced with symlink): \"${RES_B}\""
          return
        fi
        OVERWRITTEN="Path B was a regular file and its content did not match content of file A"
      fi
    fi
    if ! is_writable_dir "${PARENT_B}"; then
      err_b "Parent directory \"${PARENT_B}\" is not writable (needed to replace file B with symlink)"
      return
    fi
    V_OVERWRITTEN="${OVERWRITTEN}"
    return
  fi

  # - --aggressive: regular file under path B of a directory pair - replaced with symlink
  if [[ "${OPT_AGGRESSIVE}" == "1" && -f "${RES_B}" ]]; then
    if ! is_writable_dir "${PARENT_B}"; then
      err_b "Parent directory \"${PARENT_B}\" is not writable (needed to replace file B with symlink)"
      return
    fi
    V_OVERWRITTEN="Path B was a regular file, not a symlink"
    return
  fi

  # - anything else under path B (regular file in directory pair, socket, ...)
  err_b "Path exists but is not a symlink: \"${RES_B}\""
}

# ---------------------------------------------------------------------------------------------
# execution phase
# ---------------------------------------------------------------------------------------------

# Execution of symlink pair loaded with load_pair. Validation phase guarantees path B is missing,
# is a symlink resolving to A or (file pair) is a regular file with the same content as file A.
#   - B missing                      -> create parent dirs and symlink
#   - B exactly as expected          -> skip
#   - B resolves to A in other form  -> replace atomically
#   - B regular file                 -> replace atomically
#   - B anything else replaceable    -> replace atomically (only with --aggressive, validation phase let it through)
# Prints final proof: where B resolves to vs path A.
# Returns 1 with the reason in EXEC_ERR. EXEC_CHANGED: "1" when something was changed on disk.
function execute_symlink_pair {
  local CHANGED="${GREEN}CHANGED${RESET}"
  local CURRENT
  local REAL_B
  local ERR

  EXEC_CHANGED="1"

  if ! lexists "${RES_B}"; then
    # - make sure parent directory of symlink B exist, if not then create it
    make_parent_dir "${RES_B}" || return 1
    # - create symlink B -> A
    ERR="$(ln -s -- "${TARGET}" "${RES_B}" 2>&1)" || {
      EXEC_ERR="${ERR}"
      return 1
    }
    printf '%s\n' "   ${CHANGED}: Created symlink B -> \"${TARGET}\""
  elif [[ -L "${RES_B}" ]]; then
    CURRENT="$(readlink "${RES_B}")"
    if [[ "${CURRENT}" == "${TARGET}" ]]; then
      printf '%s\n' "   Already linked (symlink B -> \"${CURRENT}\")"
      EXEC_CHANGED="0"
    else
      # - symlink resolves to A but has different form - replace it atomically
      replace_atomically "${RES_B}" symlink "${TARGET}" || return 1
      printf '%s\n' "   ${CHANGED}: Replaced symlink B \"${CURRENT}\" -> \"${TARGET}\""
    fi
  else
    # - regular file with the content of file A (validation phase checked that) - replace it atomically with symlink
    replace_atomically "${RES_B}" symlink "${TARGET}" || return 1
    printf '%s\n' "   ${CHANGED}: Replaced file B with symlink B -> \"${TARGET}\""
  fi

  if ! real_path "${RES_B}"; then
    EXEC_ERR="cannot resolve real path of \"${RES_B}\""
    return 1
  fi
  REAL_B="${RET}"
  if ! real_path "${RES_A}"; then
    EXEC_ERR="cannot resolve real path of \"${RES_A}\""
    return 1
  fi
  printf '%s\n' "   (B resolves to: ${REAL_B}, path A: ${RET})"
}

# Execution of hardlink pair loaded with load_pair. Validation phase guarantees path B is missing,
# is already a hardlink to file A, or leads to a file with the same content as file A.
# (with --aggressive: or is anything else validation phase let through - it is replaced the same way).
# Prints final proof: inodes of file A and file B.
# Returns 1 with the reason in EXEC_ERR. EXEC_CHANGED: "1" when something was changed on disk.
function execute_file_pair {
  local CHANGED="${GREEN}CHANGED${RESET}"
  local A_DEV
  local A_INO
  local WHAT="file B"
  local ERR

  EXEC_CHANGED="1"

  if ! stat_get "${RES_A}" follow; then
    EXEC_ERR="cannot stat \"${RES_A}\""
    return 1
  fi
  A_DEV="${ST_DEV}"
  A_INO="${ST_INO}"

  if lexists "${RES_B}"; then
    stat_get "${RES_B}"

    # - check if file A and file B are hardlinks to the same inode if yes, then just skip this line form config.md and move on to next line in config.md
    if [[ ! -L "${RES_B}" && "${A_DEV}" == "${ST_DEV}" && "${A_INO}" == "${ST_INO}" ]]; then
      printf '%s\n' "   Already linked (inode A: ${A_INO}, inode B: ${ST_INO})"
      EXEC_CHANGED="0"
      return 0
    fi

    if [[ -L "${RES_B}" ]]; then
      WHAT="symlink B"
    fi

    # - if file A and file B are not hardlinks to the same inode then we know from validation phase that contents of file A and file B are the same because we wouldn't reach this point if they were not the same. in that case remove file B and create hardlink from file A to file B
    #
    # Replace atomically: hardlink A under temporary name next to B and rename it over B.
    # rename is atomic, so B is never missing even if something fails midway
    # (unlink B + link A -> B would leave B removed when link fails).
    replace_atomically "${RES_B}" hardlink "${RES_A}" || return 1
    stat_get "${RES_B}"
    printf '%s\n' "   ${CHANGED}: Replaced ${WHAT} with hardlink to file A (inode A: ${A_INO}, inode B: ${ST_INO})"
    return 0
  fi

  # if file B doesn't exist:
  # - make sure parent directory of file B exist, if not then create it
  make_parent_dir "${RES_B}" || return 1
  # - create hardlink from file A to file B
  ERR="$(ln "${RES_A}" "${RES_B}" 2>&1)" || {
    EXEC_ERR="${ERR}"
    return 1
  }
  stat_get "${RES_B}"
  printf '%s\n' "   ${CHANGED}: Created hardlink from file A to file B (inode A: ${A_INO}, inode B: ${ST_INO})"
}

# Delete mode (--delete): remove path B of every pair - regular file (also hardlink to A) or symlink
# (the symlink itself, never what it points to). Nothing is linked, path A is not checked and never touched.
# Two phases like link mode: validation of all pairs (all errors at once, nothing removed), then execution.
#   - B doesn't exist            -> fine, "Nothing to delete"
#   - B is a real directory      -> error (never removed, also not an empty one)
#   - B is the same file as A    -> error (the same path, or other path leading to the same place)
#   - parent of B not writable   -> error
# Exits by itself (fail) when validation or removing fails.
function delete_pairs {
  local DELETED="${GREEN}DELETED${RESET}"
  local I
  local REAL_A
  local SAME
  local WHAT
  local ERR
  local -a DELETE_ERRORS

  DELETE_ERRORS=()

  # # validation phase
  for ((I = 0; I < ${#P_LINE[@]}; I++)); do
    load_pair "${I}"

    NAME_B="Symlink"
    if [[ "${KIND}" == "hardlink" ]]; then
      NAME_B="File"
    fi

    # - nothing under path B - nothing to delete
    if ! lexists "${RES_B}"; then
      continue
    fi

    # - path B is path A (as written, or - when B is not a symlink - after resolving all symlinks on the way):
    #   deleting it would delete the source
    SAME="0"
    if [[ "${RES_B}" == "${RES_A}" ]]; then
      SAME="1"
    elif [[ ! -L "${RES_B}" ]] && real_path "${RES_A}"; then
      REAL_A="${RET}"
      if real_path "${RES_B}" && [[ "${REAL_A}" == "${RET}" ]]; then
        SAME="1"
      fi
    fi
    if [[ "${SAME}" == "1" ]]; then
      err_b "Path B is the same file as path A - deleting it would delete the source: \"${RES_B}\""
      DELETE_ERRORS+=("${V_ERR}")
      continue
    fi

    # - real directory is never removed
    if [[ ! -L "${RES_B}" && -d "${RES_B}" ]]; then
      err_b "Path is a real directory - --delete removes only files and symlinks, remove it manually: \"${RES_B}\""
      DELETE_ERRORS+=("${V_ERR}")
      continue
    fi

    # - removing path B is an operation on its parent directory
    path_dirname "${RES_B}"
    if ! is_writable_dir "${RET}"; then
      err_b "Parent directory \"${RET}\" is not writable (needed to delete path B)"
      DELETE_ERRORS+=("${V_ERR}")
    fi
  done

  if [[ "${#DELETE_ERRORS[@]}" -gt 0 ]]; then
    # every error followed by empty line
    printf '%s\n\n' "${DELETE_ERRORS[@]}" >&2
    exit 1
  fi

  # # execution phase
  for ((I = 0; I < ${#P_LINE[@]}; I++)); do
    load_pair "${I}"

    printf '\n%s\n' "${RAW_LINE}"

    # (also the second of two identical pairs lands here)
    if ! lexists "${RES_B}"; then
      printf '%s\n' "   Nothing to delete (path B does not exist)"
      continue
    fi

    WHAT="file B"
    if [[ -L "${RES_B}" ]]; then
      WHAT="symlink B"
    fi

    # rm (no -r) removes the symlink itself, never what it points to (and fails on a directory)
    ERR="$(rm -f -- "${RES_B}" 2>&1)" || {
      trim "${RAW_LINE}"
      fail "Error: failed on line \"${RET}\": ${ERR}"$'\n'"   Lines above were already processed, this line and lines below were not."
    }
    printf '%s\n' "   ${DELETED}: Removed ${WHAT}"
  done
}

# Unlink mode: turn file B of every hardlinked pair back into independent copy of file A.
# Very lenient - anything unusual (missing file, directory, symlink, not hardlinked, symlink pair) is skipped
# and only what was unlinked is reported.
# File B is replaced atomically (copy under temporary name + rename), it is never missing.
# Number of pairs which should have been unlinked but failed in UNLINK_FAILURES.
function unlink_pairs {
  local UNLINKED="${GREEN}UNLINKED${RESET}"
  local I
  local A_DEV
  local A_INO
  local TMP
  local ERR

  UNLINK_FAILURES="0"

  for ((I = 0; I < ${#P_LINE[@]}; I++)); do
    load_pair "${I}"

    # symlink pairs ("~>" and "~~>") and directories are not handled by --unlink - skip them
    if [[ "${KIND}" != "hardlink" || "${IS_DIR}" == "1" ]]; then
      continue
    fi

    if ! stat_get "${RES_A}" follow; then
      continue
    fi
    A_DEV="${ST_DEV}"
    A_INO="${ST_INO}"

    # Check if both file A and file B exist and both are regular files
    # file B has to be a real file, symlink leading to file A is not a hardlink
    if [[ ! -f "${RES_A}" || -L "${RES_B}" || ! -f "${RES_B}" ]]; then
      continue
    fi

    # Check if they are hardlinks to the same inode
    if ! stat_get "${RES_B}"; then
      continue
    fi
    if [[ "${A_DEV}" != "${ST_DEV}" || "${A_INO}" != "${ST_INO}" ]]; then
      continue
    fi

    TMP="${RES_B}.unlink_tmp_$$_${RANDOM}"
    # cp -p: permissions of file A are preserved
    # mv replaces file B atomically - no unlink first, so file B is never missing
    if ERR="$(cp -p "${RES_A}" "${TMP}" 2>&1 && mv -f "${_MV_NO_DEREF}" "${TMP}" "${RES_B}" 2>&1)"; then
      stat_get "${RES_B}"
      printf '\n%s\n' "${RAW_LINE}"
      printf '%s\n' "   ${UNLINKED}: Disconnected hardlink, preserved independent file B (inode A: ${A_INO}, inode B: ${ST_INO})"
    else
      rm -f "${TMP}" 2> /dev/null
      UNLINK_FAILURES="$((UNLINK_FAILURES + 1))"
      printf '%s\n' "Error unlinking \"${RES_B}\": ${ERR}" >&2
    fi
  done
}

# ---------------------------------------------------------------------------------------------
# gitignore
# ---------------------------------------------------------------------------------------------

# Turn path B into entry for given gitignore file (path relative to the directory of that gitignore).
#   - returns 1 when path B is not inside of the directory of gitignore - gitignore has no way to reach it
#   - entry without "/" gets leading "/": "b.txt" would ignore b.txt on every level, "/b.txt" only this one
#     (entry with "/" in the middle is already anchored to the directory of gitignore)
#   - characters special for gitignore are escaped: \ * ? [ leading # and !, trailing spaces
#
#   gitignore_entry <directory of gitignore> <path B>      entry in RET
function gitignore_entry {
  local REL
  local OUT=""
  local CHAR
  local SPACES
  local I

  path_relative "${1}" "${2}"
  REL="${RET}"

  if [[ -z "${REL}" || "${REL}" == ".." || "${REL}" == "../"* ]]; then
    return 1
  fi

  for ((I = 0; I < ${#REL}; I++)); do
    CHAR="${REL:${I}:1}"
    case "${CHAR}" in
      "\\" | "*" | "?" | "[")
        OUT="${OUT}\\${CHAR}"
        ;;
      *)
        OUT="${OUT}${CHAR}"
        ;;
    esac
  done

  # trailing spaces (gitignore drops them unless escaped)
  SPACES="${OUT##*[! ]}"
  if [[ -n "${SPACES}" ]]; then
    OUT="${OUT%"${SPACES}"}"
    for ((I = 0; I < ${#SPACES}; I++)); do
      OUT="${OUT}\\ "
    done
  fi

  if [[ "${OUT}" != */* ]]; then
    OUT="/${OUT}"
  elif [[ "${OUT}" == "#"* || "${OUT}" == "!"* ]]; then
    OUT="\\${OUT}"
  fi

  RET="${OUT}"
}

# Update gitignore file to include entries from global array GITIGNORE_ENTRIES.
# With both delimiters in the file new entries are inserted inside of the block, otherwise appended to the end.
# Entries which were really added in global array GITIGNORE_ADDED.
#
#   update_gitignore <path to gitignore>
function update_gitignore {
  local FILE="${1}"
  local -a FILE_LINES
  local -a UNIQUE
  local LINE
  # "0" when the last line of the file has no new line at the end
  local ENDS_WITH_NEW_LINE="1"
  local START="-1"
  local END="-1"
  local FROM
  local TO
  local I
  local ENTRY
  local ENTRY_TRIMMED
  local FOUND

  FILE_LINES=()
  UNIQUE=()
  GITIGNORE_ADDED=()

  while IFS= read -r LINE; do
    FILE_LINES+=("${LINE%$'\r'}")
  done < "${FILE}"
  if [[ -n "${LINE}" ]]; then
    FILE_LINES+=("${LINE%$'\r'}")
    ENDS_WITH_NEW_LINE="0"
  fi

  for ((I = 0; I < ${#FILE_LINES[@]}; I++)); do
    trim "${FILE_LINES[${I}]}"
    if [[ "${START}" == "-1" && "${RET}" == "${GITIGNORE_START}" ]]; then
      START="${I}"
    fi
    if [[ "${END}" == "-1" && "${RET}" == "${GITIGNORE_END}" ]]; then
      END="${I}"
    fi
  done

  # the same entry requested twice (duplicated line in config.md) is added once
  for ENTRY in "${GITIGNORE_ENTRIES[@]}"; do
    FOUND="0"
    for LINE in "${UNIQUE[@]}"; do
      if [[ "${LINE}" == "${ENTRY}" ]]; then
        FOUND="1"
        break
      fi
    done
    if [[ "${FOUND}" == "0" ]]; then
      UNIQUE+=("${ENTRY}")
    fi
  done

  # where to look for already present entries: inside of the block, or in the whole file
  if [[ "${START}" != "-1" && "${END}" != "-1" && "${START}" -lt "${END}" ]]; then
    FROM="$((START + 1))"
    TO="${END}"
  else
    END="-1"
    FROM="0"
    TO="${#FILE_LINES[@]}"
  fi

  for ENTRY in "${UNIQUE[@]}"; do
    trim "${ENTRY}"
    ENTRY_TRIMMED="${RET}"
    FOUND="0"
    for ((I = FROM; I < TO; I++)); do
      trim "${FILE_LINES[${I}]}"
      if [[ "${RET}" == "${ENTRY_TRIMMED}" ]]; then
        FOUND="1"
        break
      fi
    done
    if [[ "${FOUND}" == "0" ]]; then
      GITIGNORE_ADDED+=("${ENTRY}")
    fi
  done

  if [[ "${#GITIGNORE_ADDED[@]}" -eq 0 ]]; then
    return 0
  fi

  if [[ "${END}" == "-1" ]]; then
    # no block - append to the end
    {
      if [[ "${ENDS_WITH_NEW_LINE}" == "0" ]]; then
        printf '\n'
      fi
      printf '%s\n' "${GITIGNORE_ADDED[@]}"
    } >> "${FILE}"
  else
    # insert just above the closing delimiter, file is written in place (the same inode)
    {
      for ((I = 0; I < ${#FILE_LINES[@]}; I++)); do
        if [[ "${I}" == "${END}" ]]; then
          printf '%s\n' "${GITIGNORE_ADDED[@]}"
        fi
        if [[ "$((I + 1))" == "${#FILE_LINES[@]}" && "${ENDS_WITH_NEW_LINE}" == "0" ]]; then
          printf '%s' "${FILE_LINES[${I}]}"
        else
          printf '%s\n' "${FILE_LINES[${I}]}"
        fi
      done
    } > "${FILE}"
  fi
}

# ---------------------------------------------------------------------------------------------
# main
# ---------------------------------------------------------------------------------------------

parse_args "${@}"

# # template mode - only creates example config, so anything else next to it is most likely a mistake
if [[ "${OPT_TEMPLATE}" == "1" && "${OPT_HELP}" == "0" ]]; then
  if [[ "${OPT_HAS_CONFIG}" == "1" || "${OPT_UNLINK}" == "1" || "${OPT_AGGRESSIVE}" == "1" || "${OPT_DELETE}" == "1" || "${OPT_HAS_GITIGNORE}" == "1" || "${OPT_HAS_PWD}" == "1" || "${OPT_USE_CWD}" == "1" ]]; then
    fail "Error: --template cannot be used together with config file nor with other options (usage: --template [path])."
  fi
  if [[ "${OPT_HAS_TEMPLATE_PATH}" == "1" ]]; then
    create_template "${OPT_TEMPLATE_PATH}"
  else
    create_template "${DEFAULT_TEMPLATE_PATH}"
  fi
  printf '%s\n' "Created example config: \"${RET}\""
  exit 0
fi

if [[ "${OPT_HELP}" == "1" || -z "${OPT_CONFIG}" ]]; then
  show_help
fi

if [[ "${OPT_UNLINK}" == "1" && "${OPT_HAS_GITIGNORE}" == "1" ]]; then
  fail "Error: --unlink flag cannot be used together with --gitignore flag."
fi

if [[ "${OPT_DELETE}" == "1" && ("${OPT_UNLINK}" == "1" || "${OPT_AGGRESSIVE}" == "1" || "${OPT_HAS_GITIGNORE}" == "1") ]]; then
  fail "Error: --delete flag cannot be used together with --unlink, --aggressive nor --gitignore flag."
fi

if [[ "${OPT_AGGRESSIVE}" == "1" && "${OPT_UNLINK}" == "1" ]]; then
  fail "Error: --aggressive flag cannot be used together with --unlink flag."
fi

expand_home "${OPT_CONFIG}"
path_resolve "${_CWD}" "${RET}"
CONFIG_PATH="${RET}"

# Determine resolution base directory and the reason
if [[ "${OPT_HAS_PWD}" == "1" ]]; then
  expand_home "${OPT_PWD}"
  path_resolve "${_CWD}" "${RET}"
  BASE_DIR="${RET}"
  REASON="--pwd parameter with explicit path \"${OPT_PWD}\""
elif [[ "${OPT_USE_CWD}" == "1" ]]; then
  BASE_DIR="${_CWD}"
  REASON="--pwd flag using current working directory"
else
  path_dirname "${CONFIG_PATH}"
  BASE_DIR="${RET}"
  REASON="config.md location (${BASE_DIR})"
fi
printf '%s\n' "Resolved paths relative to: ${BASE_DIR} (reason: ${REASON})"

# Check if --gitignore exists immediately after determining base directory
RESOLVED_GITIGNORE=""
if [[ "${OPT_HAS_GITIGNORE}" == "1" ]]; then
  expand_home "${OPT_GITIGNORE}"
  path_resolve "${_CWD}" "${RET}"
  RESOLVED_GITIGNORE="${RET}"
  if [[ ! -e "${RESOLVED_GITIGNORE}" ]]; then
    fail "Error: Gitignore file \"${OPT_GITIGNORE}\" does not exist: \"${RESOLVED_GITIGNORE}\""
  fi
  if [[ ! -f "${RESOLVED_GITIGNORE}" ]]; then
    fail "Error: Gitignore path \"${OPT_GITIGNORE}\" is not a file: \"${RESOLVED_GITIGNORE}\""
  fi
  if [[ ! -w "${RESOLVED_GITIGNORE}" ]]; then
    fail "Error: Gitignore file \"${RESOLVED_GITIGNORE}\" is not writable."
  fi
fi

# Check if config.md exists, is file, and is readable
if [[ ! -e "${CONFIG_PATH}" ]]; then
  fail "Error: Config file \"${OPT_CONFIG}\" does not exist."
fi
if [[ ! -f "${CONFIG_PATH}" ]]; then
  fail "Error: Config path \"${OPT_CONFIG}\" is not a file."
fi
if [[ ! -r "${CONFIG_PATH}" ]]; then
  fail "Error: Config file \"${OPT_CONFIG}\" is not readable."
fi

parse_config_file "${CONFIG_PATH}" "${BASE_DIR}"

# # unlink mode
if [[ "${OPT_UNLINK}" == "1" ]]; then
  unlink_pairs
  if [[ "${UNLINK_FAILURES}" -gt 0 ]]; then
    fail "Error: failed to unlink ${UNLINK_FAILURES} pair(s) - see errors above."
  fi
  exit 0
fi

# # delete mode
if [[ "${OPT_DELETE}" == "1" ]]; then
  delete_pairs
  exit 0
fi

# # validation phase
ERRORS=()

# only with --aggressive: what was wrong with path B of the pair with the same index (it will be replaced), "" when nothing
P_OVERWRITTEN=()

# "1" for optional pair of the same index when path A doesn't exist - nothing is checked nor done for it
P_SKIPPED=()

# entries for gitignore are computed here (not after execution phase),
# so path B which gitignore can't reach is reported before anything is changed
GITIGNORE_ENTRIES=()
GITIGNORE_DIR=""
if [[ -n "${RESOLVED_GITIGNORE}" ]]; then
  path_dirname "${RESOLVED_GITIGNORE}"
  GITIGNORE_DIR="${RET}"
fi

for ((I = 0; I < ${#P_LINE[@]}; I++)); do
  load_pair "${I}"

  P_OVERWRITTEN[${I}]=""
  P_SKIPPED[${I}]=""

  LABEL_B="Symlink B"
  if [[ "${KIND}" == "hardlink" ]]; then
    LABEL_B="File B"
  fi

  # - the same path B used by two pairs with different path A (or different arrow) - only one of them can win,
  #   and the second one would replace B without content check (B didn't exist yet during validation)
  #   FIRST: index of the first pair using this path B
  FIRST="-1"
  for ((J = 0; J < I; J++)); do
    if [[ "${P_RES_B[${J}]}" == "${RES_B}" ]]; then
      FIRST="${J}"
      break
    fi
  done
  if [[ "${FIRST}" != "-1" ]]; then
    if [[ "${P_RES_A[${FIRST}]}" != "${RES_A}" || "${P_IS_DIR[${FIRST}]}" != "${IS_DIR}" || "${P_KIND[${FIRST}]}" != "${KIND}" ]]; then
      ERRORS+=("${LABEL_B} [${RAW_B}] error:"$'\n'"   Path B is used by more than one pair with different path A or different arrow: [${P_RAW_A[${FIRST}]} ${P_ARROW[${FIRST}]}] and [${RAW_A} ${ARROW}]: \"${RES_B}\"")
      continue
    fi
  fi

  # hardlink pair ("->")           - checks in the order described in PLAN.md live in validate_file_pair()
  # symlink pair ("~>" or "~~>")   - path B has to be (or become) a symlink to file/directory A
  #   --aggressive: path B which is in the way is not an error, the reason why it will be replaced lands in V_OVERWRITTEN
  if [[ "${OPTIONAL}" == "1" && ! -e "${RES_A}" ]]; then
    # optional pair ("->?", "~>?", "~~>?") and nothing under path A: not an error, the pair is skipped.
    # Path B is not checked (and never touched), only its entry for gitignore is still added below
    P_SKIPPED[${I}]="1"
  else
    if [[ "${KIND}" == "hardlink" ]]; then
      validate_file_pair
    else
      validate_symlink_pair
    fi
    if [[ -n "${V_ERR}" ]]; then
      ERRORS+=("${V_ERR}")
      continue
    fi
    P_OVERWRITTEN[${I}]="${V_OVERWRITTEN}"
  fi

  # - with --gitignore: path B has to be inside of the directory of gitignore file
  if [[ -n "${RESOLVED_GITIGNORE}" ]]; then
    # for symlinks to directories no trailing "/" on purpose, git sees symlink as a file and "link/" would not match it
    if gitignore_entry "${GITIGNORE_DIR}" "${RES_B}"; then
      GITIGNORE_ENTRIES+=("${RET}")
    else
      ERRORS+=("${LABEL_B} [${RAW_B}] error:"$'\n'"   Path is outside of the directory of gitignore file \"${RESOLVED_GITIGNORE}\" - gitignore cannot ignore it: \"${RES_B}\"")
      continue
    fi
  fi
done

if [[ "${#ERRORS[@]}" -gt 0 ]]; then
  # every error followed by empty line
  printf '%s\n\n' "${ERRORS[@]}" >&2
  exit 1
fi

# # execution phase
for ((I = 0; I < ${#P_LINE[@]}; I++)); do
  load_pair "${I}"

  printf '\n%s\n' "${RAW_LINE}"

  if [[ "${P_SKIPPED[${I}]}" == "1" ]]; then
    printf '%s\n' "   Skipped: optional pair (\"${ARROW}\"), path A does not exist: \"${RES_A}\""
    continue
  fi

  EXEC_ERR=""
  if [[ "${KIND}" == "hardlink" ]]; then
    execute_file_pair
  else
    # symlink pair - symlink B -> A
    execute_symlink_pair
  fi || {
    # something changed on disk between validation and execution (or validation missed something)
    trim "${RAW_LINE}"
    fail "Error: failed on line \"${RET}\": ${EXEC_ERR}"$'\n'"   Lines above were already processed, this line and lines below were not."
  }

  # --aggressive: say what was wrong with path B which was just replaced
  # (not for the second of two identical pairs - the first one already replaced it)
  if [[ "${EXEC_CHANGED}" == "1" && -n "${P_OVERWRITTEN[${I}]}" ]]; then
    printf '%s\n' "   ${GREEN}OVERWRITTEN${RESET}: ${P_OVERWRITTEN[${I}]}"
  fi
done

# Gitignore update phase
if [[ -n "${RESOLVED_GITIGNORE}" ]]; then
  printf '\n%s\n' "Gitignore check: \"${RESOLVED_GITIGNORE}\""
  update_gitignore "${RESOLVED_GITIGNORE}"
  if [[ "${#GITIGNORE_ADDED[@]}" -gt 0 ]]; then
    printf '%s\n' "   ${GREEN}CHANGED${RESET}: Added to gitignore:"
    printf '      + %s\n' "${GITIGNORE_ADDED[@]}"
  else
    printf '%s\n' "   No changes: all target paths already present in gitignore"
  fi
fi
