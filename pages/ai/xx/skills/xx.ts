// github edit  : https://github.com/stopsopa/xx/edit/main/templates/xx.ts

// in order to run any xx command with custom export env var:
// (shopt -s expand_aliases; export ENVFILE=.env.ci; xx "docker up")

// 🚀 -
// ✅ -
// ⚙️  -
// 🗑️  -
// 🛑 -
// to call other xx commands from inside any xx command use:
//    shopt -s expand_aliases && source ~/.bashrc
// after that just do:
//   xx <command_name>
const S = "\\";
const GRAY = "\x1b[38;5;244m",
  BLACK = "\x1b[30m",
  RED = "\x1b[31m",
  GREEN = "\x1b[32m",
  YELLOW = "\x1b[33m",
  BLUE = "\x1b[34m",
  MAGENTA = "\x1b[35m",
  CYAN = "\x1b[36m",
  WHITE = "\x1b[37m",
  BOLD = "\x1b[1m",
  REVERSE = "\x1b[7m",
  RESET = "\x1b[0m";

const enter = `printf '\n${GREEN}Press Enter to continue (any other key exits)...${RESET}\n';old=$(stty -g);stty -icanon -echo
IFS= read -r -n1 k 2>/dev/null||IFS= read -r k;stty "$old"
[ -n "$k" ]&&exit 0;`;

const esc = `printf '\n${GREEN}Press any key to continue (Esc to exit)...${RESET}\n';old=$(stty -g);stty -icanon -echo
IFS= read -r -n1 k 2>/dev/null||IFS= read -r k;stty "$old"
[ "$k" = "$(printf '\\033')" ]&&exit 0;`;

type Command = {
  // required. Shell script, written to xx_generated.sh and executed with /bin/bash
  command: string;
  // default: name of the command. Shown under the menu for the selected row
  description?: string;
  // default: false = run straight away
  // true = ask "Run command?" first (XX_CONFIRM=false skips the question)
  confirm?: boolean;
  // default: false = executed with /bin/bash as a separate process
  // true = sourced in the current shell (cd, export, source venv/bin/activate stay after it ends)
  source?: boolean;
  // default: 0. Lower goes first: negative = top, positive = bottom
  // commands with the same order stay in the order of this file
  order?: number;
};

type Commands = Record<string, Command>;

/**
 * Generates bash which presents the final command (gray, on stderr - stdout stays clean for pipes) and then executes it.
 * The command is declared once: kept in variable XX_CMD, printed from it and executed from it with eval.
 * eval runs in the same shell, so "\${@}" works as before.
 * Only in the presented line (XX_SHOW) "\${@}" is replaced with the real arguments,
 * or removed when no arguments were given - so it shows exactly what is called.
 *
 *   command: `
 * set -e
 * ${run(`/bin/bash "${dir}/skills.sh" "\${@}"`)}
 * `,
 */
const run = (cmd: string) => `XX_CMD='${cmd.replace(/'/g, `'\\''`)}'
XX_SHOW=\${XX_CMD}
XX_PAT=' "\${@}"'
XX_ARGS=""
if [[ \${#} -gt 0 ]]; then XX_ARGS="$(printf ' %q' "\${@}")"; fi
XX_SHOW=\${XX_SHOW//"\${XX_PAT}"/"\${XX_ARGS}"}
printf '%s\\n' "${GRAY}\${XX_SHOW}${RESET}" >&2
eval "\${XX_CMD}"`;

type Ctx = {
  // arguments given after the name of the command: xx <name> [args]
  args: string[];
  // directory xx was called in. The script of the command is executed there,
  // also when this file lives somewhere else (xx --config <path>, XX_CONFIG)
  cwd: string;
  // absolute path of this file
  configPath: string;
  // absolute path of the directory of this file, to reach files living next to it:
  //   command: `/bin/bash "${ctx.configDir}/xx/tool.sh" "\${@}"`
  configDir: string;
};

/**
 * Second level of the "ai" menu: group of commands "skills" (the same way as pages/ai/xx/git/xx.ts).
 * Opened from pages/ai/xx.ts by command "skills":
 *
 *   ai                           # main menu -> skills -> this menu
 *   ai skills                    # this menu straight away
 *   ai skills -- help               # prints cheat sheet of raw "npx skills" commands (update, list local / global)
 *   ai skills -- report             # pages/ai/xx/skills/skills.sh
 *   ai skills -- manage             # pages/ai/xx/skills/manage.sh
 *   ai skills -- update             # pages/ai/xx/skills/update.sh
 *   ai skills -- install            # pages/ai/xx/skills/install.sh
 *   ai skills -- auto_reconcile     # pages/ai/xx/skills/reconcile_skill.sh
 *   ai skills -- "fix claude links" # pages/ai/xx/skills/fix-claude-links.sh
 *   ai skills -- "find SKILL.md"    # pages/ai/xx/skills/find-skill-md.sh
 *   ai skills -- search             # pages/ai/xx/skills/search.sh (+ search.ts)
 *   ai skills -- search tabs        # the same, starts with phrase "tabs"
 *   ai skills -- "tweak ~/.claude/settings.json" # pages/ai/xx/skills/tweak_claude_settings.sh
 *
 * "--" separates levels: "skills" in pages/ai/xx.ts forwards XX_REST (what is after "--") to this config.
 *
 * All commands work on the directory where "ai" was typed, scripts are found through ctx.configPath.
 *
 * New tool: create script in this directory and register it below as next command.
 */
export default (setup: Commands, ctx: Ctx): Commands => {
  // directory of this file: pages/ai/xx/skills
  const dir = ctx.configPath.replace(/\/[^/]*$/, "");

  return {
    // only prints, nothing is executed. Quoted heredoc ('EEE') - bash leaves $PWD and the rest as is
    [`help`]: {
      command: `
cat <<'EEE'

# update all skills (global)
  NODE_OPTIONS= npx -y skills@1.10.1 update -p -y -g

# list skills locally (skills from ./skills/ are skipped)
  NODE_OPTIONS= npx skills ls --json | jq --arg pwd "$PWD" '[.[] | select(.path | startswith($pwd + "/skills/") | not)]'

# the same, but plain text instead of json: name <tab> path
  NODE_OPTIONS= npx skills ls --json | jq -r --arg pwd "$PWD" '.[] | select(.path | startswith($pwd + "/skills/") | not) | [.name, .path] | @tsv'

# list skills globally
  NODE_OPTIONS= npx skills ls -g --json

# list of all skills in given repository
  npx skills add stopsopa/skills --list

# to investigate skills run in claude
  /skills

# links

  https://www.skills.sh/
  https://github.com/vercel-labs/skills/releases
  https://stopsopa.github.io/skills/

EEE
`,
      description: `cheat sheet: raw "npx skills" commands for update and for listing local / global skills (prints only)`,
    },

    [`report`]: {
      command: `
set -e
${run(`/bin/bash "${dir}/skills.sh" "\${@}"`)}
`,
      description: `table of skills (global and local) + validation of AGENTS.md / CLAUDE.md in home and in current directory`,
    },

    [`manage`]: {
      command: `
set -e
${run(`/bin/bash "${dir}/manage.sh" "\${@}"`)}
`,
      description: `interactive list of skills with two checkboxes per skill (global / local): untick to remove, tick to install from the other copy, duplicated are red, commands shown + confirm first`,
    },

    [`update`]: {
      command: `
set -e
${run(`/bin/bash "${dir}/update.sh" "\${@}"`)}
`,
      description: `update installed skills (npx skills update -p -y [-g]): local, global or both - asked interactively  [args: [local | global | both]]`,
    },

    [`install`]: {
      command: `
set -e
${run(`/bin/bash "${dir}/install.sh" "\${@}"`)}
`,
      description: `install all skills from skills-lock.json of current directory (npx skills experimental_install --frozen-lockfile), error when the file is missing`,
    },

    [`auto_reconcile`]: {
      command: `
set -e
${run(`/bin/bash "${dir}/reconcile_skill.sh" "\${@}"`)}
`,
      description: `remove from current directory every installed skill which is also installed globally (skills in ./skills are never touched), then print commands reinstalling all global skills  [args: [--dry-run]]`,
    },

    [`fix claude links`]: {
      command: `
set -e
${run(`/bin/bash "${dir}/fix-claude-links.sh" "\${@}"`)}
`,
      description: `recreate links .claude/skills/<name> -> ../../.agents/skills/<name> for every skill in .agents/skills of current directory, removes dead ones`,
    },

    [`find SKILL.md`]: {
      command: `
set -e
${run(`/bin/bash "${dir}/find-skill-md.sh" "\${@}"`)}
`,
      description: `list all SKILL.md files in current directory (recursively), skips node_modules, .git and __linked directories`,
    },

    [`search`]: {
      command: `
set -e
${run(`/bin/bash "${dir}/search.sh" "\${@}"`)}
`,
      description: `search as you type through installed skills (global and local) by name and description, up/down to move, Enter prints path to SKILL.md  [args: [initial phrase]]`,
    },

    [`tweak ~/.claude/settings.json`]: {
      command: `
set -e
${run(`/bin/bash "${dir}/tweak_claude_settings.sh" "\${@}"`)}
`,
      description: `add "<name>": "name-only" to "skillOverrides" of ~/.claude/settings.json for every skill in ~/.claude/skills, existing keys skipped, every change printed`,
    },

    ...setup,
  };
};
