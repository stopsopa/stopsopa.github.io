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
 * eval runs in the same shell, so "\${@}", "\${XX_REST[@]}" and aliases (xx) work as before
 * Only in the presented line (XX_SHOW) "\${@}" and "\${XX_REST[@]}" are replaced with the real arguments,
 * or removed when no arguments were given - so it shows exactly what is called.
 *
 *   command: `
 * set -e
 * ${run(`/bin/bash "${dir}/context.sh" "\${@}"`)}
 * `,
 */
const run = (cmd: string) => `XX_CMD='${cmd.replace(/'/g, `'\\''`)}'
XX_SHOW=\${XX_CMD}
XX_PAT=' "\${@}"'
XX_ARGS=""
if [[ \${#} -gt 0 ]]; then XX_ARGS="$(printf ' %q' "\${@}")"; fi
XX_SHOW=\${XX_SHOW//"\${XX_PAT}"/"\${XX_ARGS}"}
XX_PAT=' "\${XX_REST[@]}"'
XX_ARGS=""
if [[ \${#XX_REST[@]} -gt 0 ]]; then XX_ARGS="$(printf ' %q' "\${XX_REST[@]}")"; fi
XX_SHOW=\${XX_SHOW//"\${XX_PAT}"/"\${XX_ARGS}"}
printf '%s\\n' "${GRAY}\${XX_SHOW}${RESET}" >&2
eval "\${XX_CMD}"`;

type Ctx = {
  // arguments given after the name of the command: xx <name> [args]
  args: string[];
  // directory xx was called in
  cwd: string;
  // path of this file
  configPath: string;
};

/**
 * Menu of AI related tools available from ANY directory under alias "ai".
 *
 * This config is not used the normal way (by calling "xx" in this directory).
 * It is pointed to with "xx --config", so the menu comes from here
 * but the commands are executed in the directory where "ai" was typed
 * (report is about that directory, links are created in that directory).
 *
 * Setup - add to ~/.bashrc or ~/.zshrc (after the line which defines alias xx):
 *
 *   alias ai='xx --config "/Users/szdz/Workspace/SPECIAL_web/SPECIAL_web/pages/ai/xx.ts"'
 *
 *   # required by: ai linkrepo. Directory with repositories
 *   export WORKSPACE_DIR="/Users/szdz/Workspace"
 *
 *   # optional, used by: ai linkrepo. Script executed in WORKSPACE_DIR, it prints directories
 *   # to choose from, one per line (absolute, or relative to WORKSPACE_DIR but without ./ at the beginning).
 *   # Not defined = pages/ai/xx/linkrepo/linkrepo_find.sh (direct subdirectories of WORKSPACE_DIR).
 *   # Own script is needed e.g. for layout WORKSPACE_DIR/[group]/[repository]:
 *   #     find "$(pwd)" -mindepth 2 -maxdepth 2 -type d | sort
 *   export WORKSPACE_DIR_LIST="/Users/szdz/Workspace/SPECIAL_web/SPECIAL_web/pages/ai/xx/linkrepo/linkrepo_find.sh"
 *
 * Usage:
 *   cd /any/project/directory
 *   ai                      # menu
 *   ai commit               # git commit -m . (message from .git/__commits/[current branch])
 *   ai commits              # pages/ai/xx/status/scripts/git_auto_commit/commits_manager_interactive.sh
 *   ai commits --branch feat/x
 *   ai report               # pages/ai/xx/report.sh
 *   ai linkrepo             # pages/ai/xx/linkrepo/linkrepo.sh
 *   ai linkrepo restore
 *   ai linkrepo --help
 *   ai status               # pages/ai/xx/status/status.sh
 *   ai context              # pages/ai/context.sh
 *   ai agents_md            # menu of pages/ai/xx/agents_md/xx.ts
 *   ai agents_md -- new_project   # pages/ai/xx/agents_md/cli/new_project.sh
 *
 * New tool: create script in pages/ai/xx/ and register it below as next command.
 * Scripts are found through ctx.configPath (path of this file), never through the current directory.
 */

export default (setup: Commands, ctx: Ctx): Commands => {
  // directory of this file: pages/ai
  const dir = ctx.configPath.replace(/\/[^/]*$/, "");

  return {
    [`commit`]: {
      command: `
set -e
${run(`git commit -m .`)}
`,
      description: `git commit -m .   commits staged changes with the message from .git/__commits/[current branch], hooks have to be installed: ai status -> git auto commit message`,
    },
    [`commits`]: {
      command: `
set -e
${run(`/bin/bash "${dir}/xx/status/scripts/git_auto_commit/commits_manager_interactive.sh" "\${@}"`)}
`,
      description: `interactive manager of the queue of commit messages .git/__commits/[branch]: menus for all commands of commits_manager.sh (add, push, pull, peek, count, view, drop, compose, tui, branch). Arguments: --branch [name] | --help`,
    },
    [`status`]: {
      command: `
set -e
${run(`/bin/bash "${dir}/xx/status/status.sh" "\${@}"`)}
`,
      description: `menu of checks of the repository in current directory: ERROR / CORRECT, pick one to fix it. List comes from pages/ai/xx/status/scripts/*.sh`,
    },
    [`skills`]: {
      command: `
set -e
shopt -s expand_aliases && source ~/.bashrc
${run(`xx --config "${dir}/xx/skills/xx.ts" "\${XX_REST[@]}"`)}
`,
      description: `group of commands for skills (pages/ai/xx/skills/xx.ts): report (table of skills + validation of AGENTS.md / CLAUDE.md), fix claude links. Direct call: ai skills -- [name of command from the group] [its args]`,
    },
    [`linkrepo`]: {
      command: `
set -e
${run(`/bin/bash "${dir}/xx/linkrepo/linkrepo.sh" "\${@}"`)}
`,
      description: `pick directories from WORKSPACE_DIR and link them in ./__linked. Arguments: restore [path/to/__linked.json] | --help`,
    },
    [`git`]: {
      command: `
set -e
shopt -s expand_aliases && source ~/.bashrc
${run(`xx --config "${dir}/xx/git/xx.ts" "\${XX_REST[@]}"`)}
`,
      description: `group of git commands (pages/ai/xx/git/xx.ts): squash, reword, config table... Direct call: ai git -- [name of command from the group] [its args]`,
    },
    [`agents_md`]: {
      command: `
set -e
shopt -s expand_aliases && source ~/.bashrc
${run(`xx --config "${dir}/xx/agents_md/xx.ts" "\${XX_REST[@]}"`)}
`,
      description: `group of commands of agents_md - library of snippets for AGENTS.md / CLAUDE.md (pages/ai/xx/agents_md/xx.ts): new_project (register the repository of the current directory in the UI)... Direct call: ai agents_md -- [name of command from the group] [its args]`,
    },
    [`context`]: {
      command: `
set -e
${run(`/bin/bash "${dir}/context.sh" "\${@}"`)}
`,
      description: `CONTEXT skill: find context directory through ./ai.md (created if missing) and rename memory files listed in [context]/names.yaml from random names to their suggested 'filename' (pages/ai/context.sh)`,
    },
    ...setup,
  };
};
