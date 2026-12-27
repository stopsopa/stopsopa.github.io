# commits_manager.sh tui

Status: **`tui` and `compose` are implemented** in `commits_manager.sh` (see its top comment), next to `add`, `push`,
`pull`, `peek`, `count` and option `--branch`. "From cmd+s of Sublime Merge to the TUI" is implemented in `add_q.sh`
(see its top comment). Still only design: key `cmd+shift+s`, hooks.

## Why

Until now `cmd+s` took the first message of `.git/__commits/<branch>` and committed with it. That is not enough control:
messages pile up, some belong to one commit, some are outdated. The TUI is a manager of that file:

- compose one commit message from any messages, in any order
- delete messages which are not needed
- or leave without doing anything

So the file is not really a FIFO anymore: the order in the file is only the order of the list, I decide what is taken.

## Call

```sh
/bin/bash commits_manager.sh [--branch <name>] tui
```

- `--branch <name>` - work on `.git/__commits/<name>`, not on the file of the branch which is checked out
- the list is drawn on `/dev/tty`, **stdout is only the final message**, so it can be captured: `MSG="$(... tui)"`

Exit code:

| code | meaning                                                                      | stdout             |
| ---- | ---------------------------------------------------------------------------- | ------------------ |
| 0    | `enter` with at least one message picked                                     | the commit message |
| 1    | error (stderr): no file / no messages, not a git repository, no terminal ... | nothing            |
| 2    | left without picking (second `esc`, or the last message was deleted)         | nothing            |

Code 2 is not in the original idea (0 = message, 1 = error). Proposed because "I only deleted two messages and left"
is not an error, and the caller should stay silent then.

## Screen

One row = one message of the file, in the order of the file. Shown: its first line (subject), and a number of more
lines when it has a body.

```
 commits of .git/__commits/master                    3 messages

   2   feat(ai): commit messages are a queue            +5 lines
 > 1   fix(html): wrong urls in handleCheckboxFixed     +2 lines
       chore(skills): update local skills

 tab / space pick   enter commit with picked   del remove   esc clear / exit
```

- first column: empty, or the number in which the row was picked (1, 2, 3 ...)
- `>` is the cursor
- below the list: preview of the message which would be created now (updated after every `tab` / `space`)
- under the line of keys, after an empty line: how to call `commits_manager_interactive.sh` (menus for all commands of `commits_manager.sh`, also how to add messages to the queue)

## Keys

| key                 | effect                                                                                                                                                                                             |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `up` / `down`       | move the cursor                                                                                                                                                                                    |
| `tab` / `space`     | pick the row: it gets the next number. On a row which has a number already: nothing                                                                                                                |
| `esc`               | something is picked: clear all numbers, start again. Nothing is picked: exit with code 2                                                                                                           |
| `enter`             | at least one picked: build the message, remove picked messages from the file, exit with 0. Nothing picked: nothing                                                                                 |
| `del` / `backspace` | remove the message under the cursor from the file **immediately, no confirmation**. Numbers of other rows are kept (renumbered without a gap). Last message removed = file is deleted, exit with 2 |

## How the message is built

One row picked: the message is taken as it is. More rows: number 1 is the top of the commit, the rest are blocks
nested under it:

- number 1: its subject is the subject of the commit, then an empty line, lines of its body indented by 2 spaces
- number 2 and next: an empty line, the subject indented by 2 spaces (whole, with its `type(scope): `), lines of
  its body indented by 4 spaces
- tools of Conventional Commits read only the first line and footers, so indented subjects are plain text for them.
  `BREAKING CHANGE:` lines are never indented, to be still found
- own indentation of lines is kept (added to), empty lines of bodies are dropped

```
perf(agents_md): keep memo of costs of pairs of lines between requests of matcher

  - LineCosts lives in State (state.line_costs()) instead of being created per request
  - OPTIMISE.md: what was done and measured

  docs(agents_md): document why project/list?sync=1 is still slow in OPTIMISE.md
    - measurements per project
    - list of next steps ordered by gain and risk

  docs(agents_md): another stuff
    - and some more
```

## Implementation of the TUI

Pure bash, in `commits_manager.sh` (no new dependency, works with `/bin/bash` 3.2 of macOS):

- alternate screen (`tput smcup` / `rmcup`), cursor hidden, everything restored in a `trap` also after ctrl+c
- keys: `stty -icanon -echo min 1 time 0` and one byte read with `dd bs=1 count=1 | od` (as hex), not `read -rsn1`:
  bash sets own terminal modes for `read -n` and `read -t 0.1` is not available in bash 3.2. Reading blocks until
  a key comes (nothing runs while the list just waits). Lone `esc` and arrows (`esc [ A`) start with the same byte:
  only after `esc` the mode is switched to `min 0 time 1` - the next read waits 0.1 s, nothing came = it was `esc`
- `ctrl+c` = leaving without picking, exit code 2
- more messages than rows of the terminal: the list scrolls with the cursor
- input and output go to `/dev/tty`. No terminal = exit 1
- every change of the file through the same functions as other commands (lock, temporary file + mv)
- the list is loaded once on start. `del` and `enter` take the lock, load the file again and match messages by content,
  so a message added by an agent in the meantime is not lost
- non interactive piece, used by the TUI and testable without it: `commits_manager.sh compose 2 1` prints the
  message built from messages number 2 and 1 (positions in the file), the file is not changed
- after `del` the list is the file as it is now: messages added by an agent in the meantime show up
- empty lines of bodies of messages number 2 and next are dropped (the body of the commit stays one block)

## From cmd+s of Sublime Merge to the TUI

Problem: keys of Sublime Merge can run only git commands (`git add-q --commit` -> `add_q.sh`), and such process has
no terminal. The TUI needs one, so `add_q.sh` has to open a window, wait for it and read the result.

Flow of `cmd+s` (`add_q.sh --commit`):

1. no file / no messages: as today (`--amend` rules of LENIENT / AGGRESSIVE mode), no window
2. create a temporary directory with two files to be written: `message` and `code`
3. open a terminal window which runs:
   `/bin/bash commits_manager.sh --branch <branch> tui > message; echo "${?}" > code` (cwd = the repository)
4. wait until `code` exists (poll every 0.5 s: only a check if a file exists, no need to be faster, at most half a second of delay after the window closes). No time limit: the window can stay open as long as I want
5. the window closes itself, Sublime Merge gets focus back (`osascript -e 'tell application "Sublime Merge" to activate'`)
6. `code` = 0: `git commit --cleanup=whitespace -F message`. Commit failed (rejected by a hook): the message is put back
   with `commits_manager.sh push`, nothing is lost. `code` = 2: print "nothing picked", exit 0. Other: print the error, exit 1
7. as always: `remaining in queue: N` and the list of keys

Exactly one message in the file: proposal to skip the window and commit with it directly, as today. The window only
when there is something to choose from. (Deleting the only message is then possible with `cmd+shift+s`, see below.)

### Which terminal: env var

`COMMITS_MANAGER_TERMINAL`: env var, or a line of `${REPO_DIR}/.env` (`add_q.sh` reads it from there with `grep`,
because Sublime Merge started from the Dock doesn't have variables of my shell). The command of the window is
a generated `run.sh` in a temporary directory (nothing to escape for AppleScript), it also writes its pid: when the
window is closed by hand (process gone, no `code`) `add_q.sh` stops waiting, the same as "nothing picked":

| value                              | how the window is opened                                                                                                                                                                                    |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `iterm` (default, it is installed) | `osascript`: `tell application "iTerm" to create window with default profile command "<command>"`. The window belongs to the command: it closes by itself when the command ends                             |
| `terminal`                         | `osascript`: `tell application "Terminal" to do script "<command>; exit"`, and after `code` appears the window is closed by AppleScript (Terminal.app by default leaves it open with "[Process completed]") |
| anything else                      | treated as a command template, `{}` = the command to run. For terminals which can run a command in a new window and wait: `wezterm start -- {}`, `kitty {}`, `alacritty -e {}`, `ghostty -e {}`             |
| `none`                             | no window, `cmd+s` works as before: commits with the first message                                                                                                                                          |

Recommended: `iterm` + a dedicated profile `commits_manager` (small window, bigger font, no "close confirmation"),
picked with `create window with profile "commits_manager"` when such profile exists. That is the "pops out, I do what
I need, it disappears" behaviour.

First use: macOS asks once to allow Sublime Merge to control iTerm / Terminal (Automation in Privacy settings).

### Other options considered

- native dialog (`osascript ... choose from list`): no terminal needed, but multiple choice has no order and no delete.
  Not enough
- text editor with the list (like `git rebase -i`): reorder / delete lines, save, close. Works in Sublime Text with
  `subl --wait`, no terminal at all, but it is typing, not tab / enter. Possible fallback
- the TUI inside a pane of Sublime Merge: not possible, it has no terminal

### Keys

- `cmd+s`, `cmd+e`: as above, the window when there are 2+ messages
- `cmd+s`, `cmd+e` with nothing staged and 1+ messages: the window with `commits_manager.sh view` - the same list and
  the prompt for an AI agent, but nothing can be picked or removed, `esc` closes it and nothing is committed
- proposal `cmd+shift+s`: always the window, also with one message (to delete it or to look), nothing is committed
  without `enter`

## Open questions

1. `--git [present]` from the request: not clear what it should do, not implemented. Path to another repository
   (like `git -C <path>`)? Or a flag "commit right after enter"?
2. `-` or `- ` in front of reduced messages
3. exit code 2 for "left without picking": ok?
4. one message in the file: skip the window (proposed) or always show it?
5. name of the env var `COMMITS_MANAGER_TERMINAL` and its default `iterm`
6. hooks (`prepare-commit-msg` / `post-commit`, for plain `git commit` and `git commit -m .`) keep taking the first message.
   They have no place for a window. Ok?
