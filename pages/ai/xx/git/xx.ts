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
 * ${run(`/bin/bash "${dir}/squash.sh" "\${@}"`)}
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

export default (setup: Commands, ctx: Ctx): Commands => {
  const dir = ctx.configPath.replace(/\/[^/]*$/, "");

  return {
    [`squash`]: {
      command: `
${run(`/bin/bash "${dir}/squash.sh" "\${@}"`)}
`,
      description: `squash range of commits (between two hashes, any order) into one, message picked from the range + edited  [args: [--force] [hash hash], message can come from stdin]`,
      confirm: false,
    },

    [`reword`]: {
      command: `
${run(`/bin/bash "${dir}/reword.sh" "\${@}"`)}
`,
      description: `change message of any commit in the editor: commit given as argument, pasted hash or picked from the list of N latest (asked, default 50), later commits are kept (new hashes), no conflicts possible  [args: [commit hash]]`,
    },

    [`fixup`]: {
      command: `
${run(`/bin/bash "${dir}/fixup.sh"`)}
`,
      description: `move staged changes (git add first) into an older commit picked from the last 50, conflicts possible`,
    },

    [`reset`]: {
      command: `
${run(`/bin/bash "${dir}/reset.sh"`)}
`,
      description: `reset current branch to a commit picked from the last 50, soft or hard picked interactively`,
    },

    [`who`]: {
      command: `
${run(`/bin/bash "${dir}/who.sh" "\${@}"`)}
`,
      description: `read only: commits which touched a file or range of lines, enter shows the diff  [args: [file] [first line] [last line]]`,
    },

    [`stash staged`]: {
      command: `
${run(`/bin/bash "${dir}/stash_staged.sh" "\${@}"`)}
`,
      description: `stash only staged changes (they disappear from working tree), not staged + untracked stay  [args: [stash message], asked when not given]`,
    },

    [`coauthor rewrite`]: {
      command: `
${run(`/bin/bash "${dir}/git-coauthor-rewrite.sh" "\${@}"`)}
`,
      description: `DANGER rewrites history: append string (e.g. Co-Authored-By) to commit messages of current branch, one or more strings picked from templates, range picked interactively (two hashes / range from list / checkboxes / all), list of commits + confirm first, nothing pushed  [args: [--force] [hash hash], string can come from stdin]`,
    },
    [`gpgsign status`]: {
      command: `
${run(`/bin/bash "${dir}/gpgsign.sh"`)}
`,
      description: `check if gpgsign is configured`,
    },

    [`gpgsign commits`]: {
      command: `
${run(`/bin/bash "${dir}/gpgsign_commits.sh" "\${@}"`)}
`,
      description: `DANGER rewrites history: sign not signed commits of current branch, commits picked interactively (two hashes / range from list / checkboxes / all), list of commits + confirm first, nothing pushed  [args: [--force] [hash hash]]`,
    },

    [`repo size`]: {
      command: `
${run(`/bin/bash "${dir}/repo_size.sh" "\${@}"`)}
`,
      description: `read only: size of a GitHub repository (reported by GitHub), this repository or any link, asked interactively  [args: [this | link | owner/repo]]`,
    },

    [`config table`]: {
      command: `
${run(`/bin/bash "${dir}/config_table.sh" "\${@}"`)}
`,
      description: `read only: remotes + report of git settings, for each setting: default / global / local, plain text or json  [args: [--json] [filters of names: part (gpg), exact (tag.sort), quoted pattern ('user.*') ...]]`,
    },

    [`gitignore source`]: {
      command: `
${run(`/bin/bash "${dir}/gitignore_source.sh" --select`)}
`,
      description: `switch this repository between private .git/.gitignore_local (created as a copy of global gitignore when missing, reused when exists) and global gitignore (core.excludesFile), current one is preselected`,
    },

    [`gc prune`]: {
      command: `
${run(`/bin/bash "${dir}/gc_prune.sh" "\${@}"`)}
`,
      description: `DANGER can't be undone: shrink local repository (git reflog expire + git gc --prune=now --aggressive), size before / after, biggest files in history, then only PRINTS what to run next (push / force push, GitHub side)  [args: [--force]]`,
    },

    [`purge path`]: {
      command: `
# history is rewritten below: suggest "backup git" first and wait for a key (Esc / ctrl+c = exit).
# Skipped with --force or when there is no terminal (nobody to press the key).
if [[ " \${*} " != *" --force "* && -t 0 ]]; then
  cat <<EEE
${YELLOW}${BOLD}
  ╔══════════════════════════════════════════════════════════════════╗
  ║  BACKUP FIRST                                                    ║
  ║                                                                  ║
  ║  "purge path" rewrites history and it can't be undone.           ║
  ║  Suggested to stop here (Esc) and run first:                     ║
  ║                                                                  ║
  ║      backup git          (ai git -- "backup git")                ║
  ║                                                                  ║
  ╚══════════════════════════════════════════════════════════════════╝
${RESET}
EEE
  ${esc}
fi
${run(`/bin/bash "${dir}/purge_path.sh" "\${@}"`)}
`,
      description: `DANGER rewrites history: search files / directories ever committed (local branches + tags), pick from list with checkboxes, remove them from ALL commits (git filter-branch), confirm first, nothing pushed, then only PRINTS what to run next (force push, gc prune)  [args: [--force] [search phrase]]`,
    },

    [`purge biggest`]: {
      command: `
${run(`/bin/bash "${dir}/purge_biggest.sh" "\${@}"`)}
`,
      description: `DANGER rewrites history: find N biggest files ever committed (local branches + tags, default 100), pick from list with checkboxes (size | path, from the biggest), remove them from ALL commits (git filter-branch), confirm first, nothing pushed, then only PRINTS what to run next (force push, gc prune)  [args: [--force] [number of files]]`,
    },

    [`backup git`]: {
      command: `
${run(`/bin/bash "${dir}/backup_git.sh" "\${@}"`)}
`,
      description: `copy of the whole .git directory: tar -zcvf <target>/.git.[YYYY-MM-DD_HH-MM-SS]_[custom_name_part].tar.gz .git/, target is ../ when name of the directory = name of the parent directory, otherwise ./ (decision printed), custom_name_part asked interactively, prints how to restore  [args: [custom_name_part], asked when not given]`,
    },

    ...setup,
  };
};
