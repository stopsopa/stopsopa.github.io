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
 * Second level of the "ai" menu: group of commands "agents_md" (the same way as pages/ai/xx/skills/xx.ts) -
 * tools of the library of snippets for AGENTS.md / CLAUDE.md (pages/ai/xx/agents_md/CONTEXT.md).
 * Opened from pages/ai/xx.ts by command "agents_md":
 *
 *   ai                              # main menu -> agents_md -> this menu
 *   ai agents_md                    # this menu straight away
 *   ai agents_md -- new_project     # pages/ai/xx/agents_md/cli/new_project.sh
 *   ai agents_md -- new_project --print   # only prints the url, no browser
 *   ai agents_md -- open_project    # pages/ai/xx/agents_md/cli/open_project.sh
 *   ai agents_md -- open_project --print  # only prints the url, no browser
 *
 * Shared logic of the scripts (env vars, url of the UI, name of a project from a git url): ./cli/lib.sh
 *
 * "--" separates levels: "agents_md" in pages/ai/xx.ts forwards XX_REST (what is after "--") to this config.
 *
 * All commands work on the directory where "ai" was typed, scripts are found through ctx.configPath.
 *
 * New tool: create script in ./cli and register it below as next command.
 */
export default (setup: Commands, ctx: Ctx): Commands => {
  // directory of this file: pages/ai/xx/agents_md
  const dir = ctx.configPath.replace(/\/[^/]*$/, "");

  return {
    [`new_project`]: {
      command: `
set -e
${run(`/bin/bash "${dir}/cli/new_project.sh" "\${@}"`)}
`,
      description: `register the git repository of the current directory as a project of agents_md: opens the form "New project" of the UI (dev server has to run) filled with origin url, directory relative to AGENTS_MD_WORKDIR and AGENTS.md / CLAUDE.md found here. Nothing is saved until "Create project" is pressed. Arguments: --print (only print the url) | --help  [./cli/new_project.sh]`,
    },
    [`open_project`]: {
      command: `
set -e
${run(`/bin/bash "${dir}/cli/open_project.sh" "\${@}"`)}
`,
      description: `open the project of the git repository of the current directory in the UI (tab "Project") for inspection: name of the project is derived from the origin url (git@github.com:owner/repo.git -> github.com:owner__repo.git). Dev server has to run. Arguments: --print (only print the url) | --help  [./cli/open_project.sh]`,
    },
    ...setup,
  };
};
