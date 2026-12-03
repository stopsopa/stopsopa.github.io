#
# IDE detector: optional step executed by pages/ai/xx/linkrepo/linkrepo.sh (ai linkrepo) just before the picker.
# Detects in which IDE's builtin terminal we are and passes control to the script patching config
# of that IDE: pages/ai/xx/linkrepo/linkrepo_ide_patch/[ide].patch.sh
# Purpose of the patch: make IDE ignore ./__linked (search, watchers, indexing) but keep it visible in explorer.
# Whole design: pages/ai/xx/linkrepo/linkrepo.md
#
# PRESENCE OF THIS FILE IS THE SWITCH:
#   file exists next to linkrepo.sh  -> linkrepo.sh runs it, waits until it exits, then continues to the picker
#   file renamed / moved / deleted   -> linkrepo.sh continues straight to the picker like nothing happened
#
# Executed only in picker mode (not for: restore, stdin), with stdin/stdout attached to the terminal
# and with current directory = directory where "ai linkrepo" was called.
# Exit code of this script is ignored by linkrepo.sh - it always continues.
#
# Detection is based only on env vars injected by IDE to its builtin terminal (no sniffing in files):
#   LINKREPO_IDE=[name]                      -> [name]      (manual override, for testing or for not detected IDE)
#   TERMINAL_EMULATOR=JetBrains-JediTerm     -> jetbrains
#   ZED_TERM defined or TERM_PROGRAM=zed     -> zed
#   TERM_PROGRAM=vscode                      -> vscode or one of its forks (they all set TERM_PROGRAM=vscode),
#                                               told apart by __CFBundleIdentifier (macOS only):
#                                                 com.microsoft.VSCode*  -> vscode
#                                                 *cursor* / com.todesktop.230313mzl4w4u92 / CURSOR_TRACE_ID -> cursor
#                                                 *windsurf*             -> windsurf
#                                                 *antigravity*          -> antigravity
#                                                 *vscodium*             -> vscodium
#                                                 anything else, not defined (linux, remote) -> vscode
#   none of above (iTerm, Terminal.app ...)  -> not recognised
#   Only vscode was verified on real env (TERM_PROGRAM=vscode, __CFBundleIdentifier=com.microsoft.VSCode),
#   the rest comes from documentation / knowledge - correct when you see it failing.
#
# Script for detected IDE: linkrepo_ide_patch/[ide].patch.sh, with one exception:
#   antigravity -> vscode.patch.sh (fork reading the same .vscode/settings.json, no separate file needed)
#
# Outcomes:
#   IDE not recognised                 -> blue message for 2 sec, exit (linkrepo.sh continues)
#   IDE recognised, script exists      -> /bin/bash linkrepo_ide_patch/[ide].patch.sh (cwd unchanged), exit with its code
#   IDE recognised, no script for it   -> name of IDE + path of missing script, waits for any key, exit
#
# Usage:
#   /bin/bash /path/to/pages/ai/xx/linkrepo/linkrepo_ide_patch.sh
#   LINKREPO_IDE=vscode /bin/bash /path/to/pages/ai/xx/linkrepo/linkrepo_ide_patch.sh    # force vscode.patch.sh
#   LINKREPO_IDE=zed    /bin/bash /path/to/pages/ai/xx/linkrepo/linkrepo_ide_patch.sh    # "no script" branch
#   TERM_PROGRAM= TERMINAL_EMULATOR= ZED_TERM= /bin/bash /path/to/pages/ai/xx/linkrepo/linkrepo_ide_patch.sh  # "not recognised"
#
#   ai linkrepo      # called automatically before the picker
#
BLUE=$'\033[34m'
YELLOW=$'\033[33m'
BOLD=$'\033[1m'
RESET=$'\033[0m'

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

#
# Prints name of detected IDE (lowercase, used as name of the script: [name].patch.sh)
# or nothing when not recognised. Only env vars are inspected. Rules: see comment at the top.
#
#   IDE="$(detect_ide)"
#
function detect_ide {

  if [[ -n "${LINKREPO_IDE}" ]]; then

    printf '%s' "${LINKREPO_IDE}"

    return 0
  fi

  if [[ "${TERMINAL_EMULATOR}" == "JetBrains-JediTerm" ]]; then

    printf '%s' "jetbrains"

    return 0
  fi

  if [[ -n "${ZED_TERM}" || "${TERM_PROGRAM}" == "zed" ]]; then

    printf '%s' "zed"

    return 0
  fi

  if [[ "${TERM_PROGRAM}" == "vscode" ]]; then

    # forks of vscode set TERM_PROGRAM=vscode too, bundle id of the application (macOS) tells them apart
    local BUNDLE
    BUNDLE="$(printf '%s' "${__CFBundleIdentifier}" | tr '[:upper:]' '[:lower:]')"

    if [[ -n "${CURSOR_TRACE_ID}" ]]; then

      BUNDLE="cursor"
    fi

    case "${BUNDLE}" in
      com.microsoft.vscode*)
        printf '%s' "vscode"
        ;;
      *cursor* | com.todesktop.230313mzl4w4u92)
        printf '%s' "cursor"
        ;;
      *windsurf*)
        printf '%s' "windsurf"
        ;;
      *antigravity*)
        printf '%s' "antigravity"
        ;;
      *vscodium*)
        printf '%s' "vscodium"
        ;;
      *)
        printf '%s' "vscode"
        ;;
    esac

    return 0
  fi
}

IDE="$(detect_ide)"

if [[ -z "${IDE}" ]]; then

  # splash screen only, no interaction: this is the normal case for plain terminal (iTerm ...)
  cat <<EEE
${BLUE}${BOLD}
  IDE not recognised - nothing to patch
${RESET}
EEE

  sleep 2

  exit 0
fi

# which script patches detected IDE: by default the one named like the IDE.
# Forks of vscode reading the same .vscode/settings.json reuse vscode.patch.sh - add next ones here (antigravity | cursor)
PATCH_NAME="${IDE}"

case "${IDE}" in
  antigravity)
    PATCH_NAME="vscode"
    ;;
esac

PATCH_SCRIPT="${_DIR}/linkrepo_ide_patch/${PATCH_NAME}.patch.sh"

if [[ -f "${PATCH_SCRIPT}" ]]; then

  /bin/bash "${PATCH_SCRIPT}"

  exit "${?}"
fi

cat <<EEE
${YELLOW}
  IDE detected: ${BOLD}${IDE}${RESET}${YELLOW}
  but there is no script to patch it, expected:

    ${PATCH_SCRIPT}

  ./__linked will not be excluded from search / indexing of this IDE
${RESET}
EEE

printf '%s' "press any key to continue..."

read -r -n 1 -s

echo ""
