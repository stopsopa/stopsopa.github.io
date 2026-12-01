
#
# Read only: report of git settings - for each setting its values: default, global, local.
# Plain text (one block per setting, nothing is cut, no table) or json (--json).
# Above the settings: the command to run to get the same output, and remotes of the repository
# in $(pwd) (all of them).
# Works on $(pwd). Outside of a git repository "local" is empty and there are no remotes.
#
# Where the values come from:
#   default - git has NO command printing default values, so they come from the list maintained by hand
#             in this script (function known_defaults, common settings only).
#             "?" (json: null) = setting is not on that list
#   system  - git config --system --includes --list   (e.g. the config shipped with git itself),
#             in text shown only for settings which have it
#   global  - git config --global --includes --list   (~/.gitconfig + files included from it)
#   local   - git config --local --includes --list    (.git/config of the repository in $(pwd))
#
# Settings listed: all from the list of known defaults + everything set in system, global or local config.
# Effective value of a setting = the last not empty of: default, system, global, local.
#
# Everything is sorted: settings by name, many values of one setting (e.g. remote.origin.fetch) by value,
# remotes by name. In text many values are joined with " | ", in json they are arrays.
#
# Usage:
#
#   ai git "config table"
#   /bin/bash /abs/path/to/pages/ai/xx/git/config_table.sh
#
#   # Filters: any number of arguments, a setting is listed when it matches any of them (case insensitive):
#   #   with *        -> pattern for the whole name. QUOTE IT - otherwise the shell tries to expand it
#   #                    to names of files (zsh: "no matches found")
#   #   with a dot    -> exact name, always listed (also when not set anywhere and default is not known)
#   #   anything else -> part of the name
#   ai git "config table" gpg
#   ai git "config table" tag.sort user.email
#   ai git "config table" 'user.*' 'tag.*' '*.gpgsign' 'remote.*.url'
#   /bin/bash /abs/path/to/pages/ai/xx/git/config_table.sh --json tag.sort user.email
#   /bin/bash /abs/path/to/pages/ai/xx/git/config_table.sh --json 'user.*' 'tag.*'
#
#   # json on stdout, nothing else (no colors) - keys sorted, values sorted:
#   #   {
#   #     "command": "/bin/bash /abs/path/config_table.sh --json",
#   #     "remotes": [ { "name": "origin", "type": "fetch", "url": "..." }, ... ],
#   #     "settings": {
#   #       "user.signingkey": { "default": "(not set)", "global": ["..."], "local": ["..."], "system": [] },
#   #       ...
#   #     }
#   #   }
#   ai git "config table" --json
#   /bin/bash /abs/path/to/pages/ai/xx/git/config_table.sh --json gpg
#
# New known default: add a line "name<TAB>default" to function known_defaults (name in lower case).
#
# Exit codes:
#   0 - report printed
#   1 - error (git not installed)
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

GRAY=$'\033[38;5;244m'
GREEN=$'\033[32m'
YELLOW=$'\033[33m'
BOLD=$'\033[1m'
RESET=$'\033[0m'

# Built in defaults of common git settings: name (lower case - git prints names this way), TAB, default.
# Maintained by hand - git can't print them.
function known_defaults {
  cat <<'EEE'
advice.detachedhead	true
branch.autosetupmerge	true
branch.autosetuprebase	never
branch.sort	(not set: by name)
color.ui	auto
column.ui	never
commit.cleanup	default
commit.gpgsign	false
commit.template	(not set)
commit.verbose	false
core.abbrev	auto
core.attributesfile	~/.config/git/attributes
core.autocrlf	false
core.bare	(set by git init / clone)
core.compression	-1 (zlib default)
core.editor	(not set: $VISUAL, $EDITOR, vi)
core.eol	native
core.excludesfile	~/.config/git/ignore
core.filemode	true
core.fsmonitor	false
core.hookspath	(not set: .git/hooks)
core.ignorecase	false (set by git init / clone)
core.logallrefupdates	true (bare: false)
core.pager	(not set: $PAGER, less)
core.precomposeunicode	false (macOS: set by git init)
core.quotepath	true
core.safecrlf	warn
core.sshcommand	(not set: ssh)
core.symlinks	true
core.untrackedcache	keep
core.whitespace	blank-at-eol,blank-at-eof,space-before-tab
credential.helper	(not set)
diff.algorithm	myers
diff.colormoved	no
diff.mnemonicprefix	false
diff.renames	true
diff.tool	(not set)
feature.manyfiles	false
fetch.parallel	1
fetch.prune	false
fetch.prunetags	false
fetch.recursesubmodules	on-demand
gc.auto	6700
gc.autodetach	true
gpg.format	openpgp
gpg.program	gpg
gpg.ssh.allowedsignersfile	(not set)
gpg.ssh.program	ssh-keygen
help.autocorrect	0
http.postbuffer	1048576
http.sslverify	true
init.defaultbranch	master
init.templatedir	(not set)
log.date	default
log.decorate	auto
log.showsignature	false
merge.autostash	false
merge.conflictstyle	merge
merge.ff	true
merge.tool	(not set)
protocol.version	2
pull.ff	(not set)
pull.rebase	false
push.autosetupremote	false
push.default	simple
push.followtags	false
push.gpgsign	false
push.useforceifincludes	false
rebase.autosquash	false
rebase.autostash	false
rebase.stat	false
rebase.updaterefs	false
rerere.enabled	(not set)
safe.directory	(not set)
status.branch	false
status.short	false
status.showuntrackedfiles	normal
submodule.recurse	false
tag.forcesignannotated	false
tag.gpgsign	false
tag.sort	(not set: by name)
transfer.fsckobjects	false
user.email	(not set)
user.name	(not set)
user.signingkey	(not set)
EEE
}

# Prints settings of one scope (first argument: system, global or local) as lines: scope TAB name TAB value.
# -z output of git (name NEWLINE value NUL) is used, so values with new lines don't break anything -
# new lines and tabs inside of a value are replaced with spaces.
function scope_lines {
  local REC=""
  local NAME=""
  local VALUE=""
  while IFS= read -r -d '' REC || [[ -n "${REC}" ]]; do
    NAME="${REC%%$'\n'*}"
    VALUE=""
    # setting without value (just the name in the config file) has no new line in the record
    if [[ "${REC}" == *$'\n'* ]]; then
      VALUE="${REC#*$'\n'}"
    fi
    VALUE="${VALUE//$'\n'/ }"
    VALUE="${VALUE//$'\t'/ }"
    printf '%s\t%s\t%s\n' "${1}" "${NAME}" "${VALUE}"
  done < <(git config "--${1}" --includes -z --list 2>/dev/null)
}

# awk function used by both json generators: text -> json string with quotes around.
# Character by character on purpose: escaping backslashes with gsub works differently in different awks.
AWK_JSON='
  function json(TEXT,    OUT, I, C) {
    OUT = ""
    for (I = 1; I <= length(TEXT); I++) {
      C = substr(TEXT, I, 1)
      if (C == "\\") {
        OUT = OUT "\\\\"
      } else if (C == "\"") {
        OUT = OUT "\\\""
      } else if (C >= " ") {
        OUT = OUT C
      }
    }
    return "\"" OUT "\""
  }
'

if ! command -v git >/dev/null 2>&1; then
  echo "${0} error: git is not installed (called in _PWD=>${_PWD}<)"
  exit 1
fi

# arguments: --json (anywhere) and any number of filters of names of settings (see "Filters" in the top comment).
# COMMAND: full command giving the same output, safe to copy and paste (arguments quoted when needed)
# CONFIG_FILTERS: filters one per line, exported for awk (ENVIRON) - no problems with special characters
JSON="0"
CONFIG_FILTERS=""
COMMAND="/bin/bash $(printf '%q' "${_DIR}/${_0}")"
# the command without arguments - for examples printed above the report
BASE_COMMAND="${COMMAND}"
for ARG in "${@}"; do
  COMMAND="${COMMAND} $(printf '%q' "${ARG}")"
  if [[ "${ARG}" == "--json" ]]; then
    JSON="1"
  elif [[ -n "${ARG}" ]]; then
    CONFIG_FILTERS="${CONFIG_FILTERS}${ARG}"$'\n'
  fi
done
export CONFIG_FILTERS

IN_REPO="0"
if git rev-parse --git-dir >/dev/null 2>&1; then
  IN_REPO="1"
fi

# remotes as sorted lines: name TAB type (fetch / push) TAB url
REMOTES=""
if [[ "${IN_REPO}" == "1" ]]; then
  # git remote -v:  origin<TAB>git@github.com:owner/repo.git (fetch)
  REMOTES="$(git remote -v | sed -E 's/^([^[:space:]]+)[[:space:]]+(.*) \((fetch|push)\)$/\1'$'\t''\3'$'\t''\2/' | LC_ALL=C sort)"
fi

# Prints all settings as sorted lines: scope (default / system / global / local) TAB name TAB value.
# Sorted by name, then scope, then value - so the awk generators get all lines of one setting together
# and many values of one setting in one scope already in order.
function setting_lines {
  {
    known_defaults | while IFS=$'\t' read -r NAME VALUE; do
      printf 'default\t%s\t%s\n' "${NAME}" "${VALUE}"
    done
    scope_lines system
    scope_lines global
    if [[ "${IN_REPO}" == "1" ]]; then
      scope_lines local
    fi
  } | awk -F '\t' '
    # Filters (one per line in env var CONFIG_FILTERS), a setting is listed when it matches any of them:
    #   with *        -> pattern for the whole name:  user.*   *.gpgsign   remote.*.url
    #   with a dot    -> exact name:                  tag.sort
    #   anything else -> part of the name:            gpg
    # Names are compared case insensitive.
    BEGIN {
      COUNT = split(ENVIRON["CONFIG_FILTERS"], LIST, "\n")
      for (I = 1; I <= COUNT; I++) {
        FILTER = tolower(LIST[I])
        if (FILTER == "") {
          continue
        }
        FILTERS++
        TEXT[FILTERS] = FILTER
        if (index(FILTER, "*") > 0) {
          # pattern -> regular expression: * is "anything", a dot is just a dot
          REGEX = ""
          for (J = 1; J <= length(FILTER); J++) {
            C = substr(FILTER, J, 1)
            if (C == "*") {
              REGEX = REGEX ".*"
            } else if (C == ".") {
              REGEX = REGEX "[.]"
            } else {
              REGEX = REGEX C
            }
          }
          TYPE[FILTERS] = "pattern"
          TEXT[FILTERS] = "^" REGEX "$"
        } else if (index(FILTER, ".") > 0) {
          TYPE[FILTERS] = "exact"
          # exact name is always listed, also when it is not set anywhere and its default is not known
          print "requested\t" FILTER "\t"
        } else {
          TYPE[FILTERS] = "part"
        }
      }
    }
    {
      if (FILTERS == 0) {
        print
        next
      }
      NAME = tolower($2)
      for (I = 1; I <= FILTERS; I++) {
        if ( \
          (TYPE[I] == "pattern" && NAME ~ TEXT[I]) || \
          (TYPE[I] == "exact" && NAME == TEXT[I]) || \
          (TYPE[I] == "part" && index(NAME, TEXT[I]) > 0) \
        ) {
          print
          next
        }
      }
    }
  ' | LC_ALL=C sort -t $'\t' -k2,2 -k1,1 -k3
}

# ---------------------------------------------------------------------------------------------
# json
# ---------------------------------------------------------------------------------------------

if [[ "${JSON}" == "1" ]]; then

  echo "{"

  printf '%s\n' "${COMMAND}" | awk "${AWK_JSON}"'{ printf "  \"command\": %s,\n", json($0) }'

  echo "  \"remotes\": ["
  if [[ -n "${REMOTES}" ]]; then
    printf '%s\n' "${REMOTES}" | awk -F '\t' "${AWK_JSON}"'
      {
        printf "%s    { \"name\": %s, \"type\": %s, \"url\": %s }", (NR > 1 ? ",\n" : ""), json($1), json($2), json($3)
      }
      END { printf "\n" }
    '
  fi
  echo "  ],"

  echo "  \"settings\": {"
  setting_lines | awk -F '\t' "${AWK_JSON}"'
    # json array with values of one scope of the current setting
    function list(SCOPE,    OUT, I) {
      OUT = ""
      for (I = 1; I <= COUNT[SCOPE]; I++) {
        OUT = OUT (I > 1 ? ", " : "") json(VALUE[SCOPE, I])
      }
      return "[" OUT "]"
    }
    # prints the setting collected so far
    function flush() {
      if (NAME == "") {
        return
      }
      printf "%s    %s: { \"default\": %s, \"global\": %s, \"local\": %s, \"system\": %s }", \
        (PRINTED > 0 ? ",\n" : ""), json(NAME), \
        (COUNT["default"] > 0 ? json(VALUE["default", 1]) : "null"), list("global"), list("local"), list("system")
      PRINTED++
      COUNT["default"] = 0; COUNT["system"] = 0; COUNT["global"] = 0; COUNT["local"] = 0
    }
    {
      if ($2 != NAME) {
        flush()
        NAME = $2
      }
      COUNT[$1]++
      VALUE[$1, COUNT[$1]] = $3
    }
    END {
      flush()
      if (PRINTED > 0) {
        printf "\n"
      }
    }
  '
  echo "  }"

  echo "}"

  exit 0
fi

# ---------------------------------------------------------------------------------------------
# text
# ---------------------------------------------------------------------------------------------

cat <<EEE

${BOLD}Command to get this report:${RESET}

  ${COMMAND}

  ${GRAY}# the same as json${RESET}
  ${COMMAND} --json

  ${GRAY}# only some settings: exact names, patterns with * (quote them!) or part of the name - any number, mixed${RESET}
  ${BASE_COMMAND} tag.sort user.email
  ${BASE_COMMAND} 'user.*' 'tag.*'
  ${BASE_COMMAND} --json user.email 'tag.*' gpg
EEE

if [[ "${IN_REPO}" == "1" ]]; then
  if [[ -z "${REMOTES}" ]]; then
    REMOTES="(no remotes)"
  fi
  cat <<EEE

${BOLD}Remotes of repository${RESET} ${GRAY}$(git rev-parse --show-toplevel 2>/dev/null)${RESET}

${REMOTES}
EEE
else
  cat <<EEE

${YELLOW}directory >${_PWD}< is not inside of a git repository - no remotes, "local" is empty${RESET}
EEE
fi

cat <<EEE

${BOLD}Settings${RESET} ${GRAY}(default: from the list in this script - git can't print defaults, ? = not on the list)${RESET}

EEE

# one block per setting, values never cut
setting_lines | awk -F '\t' \
  -v GRAY="${GRAY}" -v GREEN="${GREEN}" -v YELLOW="${YELLOW}" -v BOLD="${BOLD}" -v RESET="${RESET}" '
  # values of one scope of the current setting joined with " | "
  function list(SCOPE,    OUT, I) {
    OUT = ""
    for (I = 1; I <= COUNT[SCOPE]; I++) {
      OUT = OUT (I > 1 ? " | " : "") VALUE[SCOPE, I]
    }
    return OUT
  }
  # prints the setting collected so far
  function flush() {
    if (NAME == "") {
      return
    }
    print BOLD NAME RESET
    print "    default: " GRAY (COUNT["default"] > 0 ? VALUE["default", 1] : "?") RESET
    if (COUNT["system"] > 0) {
      print "    system:  " list("system")
    }
    print "    global:  " YELLOW list("global") RESET
    print "    local:   " GREEN list("local") RESET
    print ""
    PRINTED++
    COUNT["default"] = 0; COUNT["system"] = 0; COUNT["global"] = 0; COUNT["local"] = 0
  }
  {
    if ($2 != NAME) {
      flush()
      NAME = $2
    }
    COUNT[$1]++
    VALUE[$1, COUNT[$1]] = $3
  }
  END {
    flush()
    print GRAY (PRINTED + 0) " settings, effective value = the last not empty of: default, system, global, local" RESET
    print ""
  }
'
