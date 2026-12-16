# "ai status" - runner of check / fix / status scripts

Context for AI agents working in `pages/ai/xx/status/`. It explains the mechanism and the contract of scripts.
For the current list of checks read `scripts/*.sh`, each has a top comment with its purpose.

Read first: [pages/ai/PROMPT.md](../../PROMPT.md) - how the whole formation behind alias `ai` works (menus `xx.ts`,
leaves, config dir vs cwd, rules for scripts). This file describes only what is specific to `status`.

## Place in the tree

`status` is a **leaf** of the root menu `pages/ai/xx.ts`. It runs `status.sh`, which works on cwd: the directory
where `ai status` was typed. `scripts/*.sh` are not commands of any menu, only `status.sh` calls them.

## Files

- `status.sh` - runner. Knows nothing about particular checks, owns the order, the question and the exit code
- `scripts/*.sh` - one file = one thing to check. Found by the runner, presence of the file is the registration

## Flow of status.sh

Scripts are sorted alphabetically (`LC_ALL=C`), executed with `/bin/bash`, cwd is inherited. Two passes:

1. for each script: `script.sh --check`
   - exit `0` -> next script
   - exit `1` -> menu no / yes (`bash/prompt/radio.sh`, default and esc: no). Yes -> `script.sh` without arguments
   - other code -> error is printed, the fix is NOT offered, next script
2. for each script, always all of them, no matter what happened in pass 1: `script.sh --status`

Exit code: `1` when there are no scripts or any check (code other than 0 / 1), fix or status failed, otherwise `0`.
Rejected fix is not a failure.

## Contract of a script in scripts/

| call                 | must do                                  | exit code                                              |
| -------------------- | ---------------------------------------- | ------------------------------------------------------ |
| `script.sh --check`  | change nothing, print what was found     | `0` as expected, `1` fix needed, other = can't check   |
| `script.sh`          | apply the fix, idempotent                | `0` done, other = failed                               |
| `script.sh --status` | change nothing, print the current state  | `0` printed, other = failed                            |

## Rules

- Never ask questions in `scripts/*.sh`: asking belongs to `status.sh`. Calling a script without arguments is the consent.
- `1` from `--check` means only "fix needed". Anything which makes the check impossible (not a git repository,
  missing tool) has to be another code, e.g. `2`, otherwise the user is offered a fix which can't work.
- New check = new file in `scripts/`. Don't touch `status.sh` or `xx.ts`. Use a prefix in the name if order matters.
- In `status.sh` the list of scripts is read through descriptor 3. Keep it: stdin has to stay the terminal,
  `radio.sh` returns the default ("no") when stdin is not a terminal.
- For the same reason an AI agent or CI running `status.sh` never applies fixes. To apply one without the menu call
  `/bin/bash scripts/<name>.sh` directly in the target directory, only when the user asked for it.
