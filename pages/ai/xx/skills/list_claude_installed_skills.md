# Prints names of skills installed globally for Claude, one per line, sorted alphabetically.

#

# Skill = directory ~/.claude/skills/<name> with SKILL.md directly inside (symlinks are followed, -L).

# Output is the list of <name>, the same list pages/ai/xx/status/scripts/claude_skills_name_only.sh uses to fill "skillOverrides"

# of ~/.claude/settings.json.

#

# Despite .md extension it is a shell script, call it with bash (from any directory):

# /bin/bash pages/ai/xx/skills/list_claude_installed_skills.md

#

# Example output:

# ace-editor-web-component

# bash-scripting

# envprocessor

find -L ~/.claude/skills -mindepth 2 -maxdepth 2 -type f -name "SKILL.md" -exec dirname {} \; | xargs -n 1 basename | sort
