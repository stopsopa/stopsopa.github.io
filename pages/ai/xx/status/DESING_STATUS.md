# "ai status" - menu of check / fix scripts

Context for AI agents working in `pages/ai/xx/status/`. Mechanism and contract only, for the list of checks read
top comments of `scripts/*.sh`. Read first: [pages/ai/PROMPT.md](../../PROMPT.md) - how everything behind alias `ai`
works together (menus `xx.ts`, leaves, config dir vs cwd, rules for scripts).

- `status.sh` - the menu, knows nothing about particular checks. Works on cwd
- `scripts/*.sh` - one file = one check + its fix. Presence of the file is the registration
  Name of the file decides about the position in the menu (alphabetical order). `git_0_`, `git_1_` = checks which should
  be fixed before other git ones: `core.hooksPath` decides where hooks of gitz and git auto commit have to be

Callers of `status.sh`: command `status` in `pages/ai/xx.ts` (leaf of the root menu),
`pages/ai/xx/linkrepo/linkrepo.sh` (last step: `--check`, menu only when something is not `CORRECT`) and
`pages/ai/xx/git/gitignore_source.sh --select` (last step, when `local` was selected).

## Flow of status.sh

Loop over scripts sorted alphabetically, executed with `/bin/bash` in cwd:

1. `script.sh --label` of every script -> one line each, shown as it is:
   ```
   ERROR   git core.hooksPath: is set to >.git/.sshhooks<, pick to remove it
   CORRECT git core.hooksPath: not set (default)
   ```
2. menu of these lines (`bash/prompt/radio.sh`), esc = end, exit code `0`
3. `script.sh` of the picked one, its exit code is ignored
4. back to 1: labels are recalculated, the new prefix is the result of the fix

- `--check`, or no terminal on stdin (AI agent, CI, `< /dev/null`): labels are printed, nothing is executed.
  Exit code `0` = all `CORRECT`, `1` = at least one is not.
- `--label` failed or printed nothing: the position is shown as `ERROR   <file>: --label failed`.
- Duplicated labels or no scripts: error, exit code `1`.

## Contract of scripts/\*.sh

| call                | does                                                                                                |
| ------------------- | --------------------------------------------------------------------------------------------------- |
| `script.sh --label` | changes nothing, prints one line: `ERROR   ` or `CORRECT ` + subject + current state. Exit code `0` |
| `script.sh`         | fixes if needed, prints result and current state, pause. Exit code `0` = done, other = failed       |

- The check is a function inside the script, shared by both calls: prefix of the label, and "is there anything to fix".
- `script.sh` is safe to run any time and repeatedly. Picked when `CORRECT`: changes nothing, prints the state.
  Exception: `add_gitignore.sh` always opens the menu switching global / local gitignore (`pages/ai/xx/git/gitignore_source.sh`),
  also when `CORRECT`. It is `ERROR` only when section `# gitignore_source.sh` of `ai.md` says `local` and local is not used.
- Fix which changes committed files (not only `.git/`) adds a commit note, see "Commit notes" in `pages/ai/PROMPT.md`.
- Fix which can't be automatic (GitHub account, global config): `script.sh` only prints a report with commands
  to run by hand and the label says "pick to see the fix" (`git_1_gpgsign.sh`, it automates only loading of the key to ssh-agent).
- No questions: picking from the menu is the consent, so the `ERROR` label says what picking will do.
  Exceptions, they present what will be changed and ask first, no is default (so without a terminal nothing is changed):
  `vite_watch.sh` (changes code of the project), `agents_md.sh` (runs `~/.config/agentsmd-studio/agentsmd`, opens AgentsMD Studio), `gitz.sh` (stages / commits), `vscode_settings.sh` (untracking of `__linked`, yes is default there).
- Pause (any key) ends the main logic, also after an error, otherwise the menu covers the output.
  Only under `[[ -t 0 ]]`, so calls without a terminal don't hang.
- Check impossible (e.g. not a git repository): `--label` prints `ERROR` + reason, `script.sh` fails with a message.
- Label: no colors (menu calculates width from the text), unique, short, prefix padded to 8 characters.
- `--label` runs on every return to the menu: fast, no network.

## For AI agents

- New check: copy `scripts/git_0_hooks_path.sh` as the pattern. `status.sh` and `xx.ts` stay untouched.
- See the state: `/bin/bash status.sh < /dev/null` in the target directory.
- Apply a fix without the menu: `/bin/bash scripts/<name>.sh < /dev/null` in the target directory,
  only when the user asked for it.
