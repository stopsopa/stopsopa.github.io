// github edit  : https://github.com/stopsopa/xx/edit/main/templates/xx.ts

/**
 * Commands of matcher (see MATCHER.md). Every command is just a call of the script with the same name
 * lying next to this file, so it works the same from any directory:
 *
 *   xx install
 *   xx compile
 *   xx path
 *   xx test
 *   # needs env vars AGENTS_MD_MATCHER_SOCKET and AGENTS_MD_SNIPPETS_DIR (.env of the project), see request.sh
 *   echo '{"cmd":"tags"}' | xx request
 *
 *   # from another directory
 *   xx --config pages/ai/xx/agents_md/matcher path
 */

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

type Ctx = {
  args: string[];
  rest: string[];
  cwd: string;
  configPath: string;
  configDir: string;
};

export default (setup: Commands, ctx: Ctx): Commands => {
  return {
    [`install`]: {
      command: `
/bin/bash "${ctx.configDir}/install.sh" "\${@}"
`,
      description: `prepare the environment: check cargo / jq / nc, download dependencies (cargo fetch), compile the binary  [./install.sh]`,
    },
    [`compile`]: {
      command: `
/bin/bash "${ctx.configDir}/compile.sh" "\${@}"
`,
      description: `compile matcher (cargo build --release), binary lands in target/release/matcher  [./compile.sh]`,
    },
    [`path`]: {
      command: `
/bin/bash "${ctx.configDir}/path.sh" "\${@}"
`,
      description: `print path to the matcher binary relative to pwd (no new line at the end), compiles silently when the binary is missing  [./path.sh]`,
    },
    [`test`]: {
      command: `
/bin/bash "${ctx.configDir}/test.sh" "\${@}"
`,
      description: `compile and run all tests from tests/  [./test.sh]`,
    },
    [`request`]: {
      command: `
/bin/bash "${ctx.configDir}/request.sh" "\${@}"
`,
      description: `send json from stdin to the matcher process (started when not running), needs env AGENTS_MD_MATCHER_SOCKET and AGENTS_MD_SNIPPETS_DIR: echo '{"cmd":"tags"}' | xx request  [./request.sh]`,
    },
    ...setup,
  };
};
