# just put this script in the place of pages/ai/xx/linkrepo_ide_patch.sh



# Optional interactive step executed by pages/ai/xx/linkrepo.sh (ai linkrepo) just before the picker.
#
# PRESENCE OF THIS FILE IS THE SWITCH:
#   file exists next to linkrepo.sh  -> linkrepo.sh runs it, waits until it exits, then continues to the picker
#   file renamed / moved / deleted   -> linkrepo.sh continues straight to the picker like nothing happened
#
# Executed only in picker mode (not for: restore, stdin), with stdin/stdout attached to the terminal
# and with current directory = directory where "ai linkrepo" was called.
# Exit code of this script is ignored by linkrepo.sh - it always continues.
#
# For now it is only placeholder: it asks a question and waits for the answer.
#
# Usage:
#   /bin/bash /path/to/pages/ai/xx/linkrepo_ide_patch.sh
#
#   ai linkrepo      # called automatically before the picker
#
YELLOW=$'\033[33m'
GREEN=$'\033[32m'
RESET=$'\033[0m'

cat <<EEE
${YELLOW}
linkrepo_ide_patch.sh: step before the picker
current directory: $(pwd)
${RESET}
EEE

printf '%s' "type anything and press Enter to continue to the picker: "

read -r ANSWER

echo "${GREEN}linkrepo_ide_patch.sh: given >${ANSWER}< - continuing${RESET}"
