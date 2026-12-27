# files

file SublimeMergeConfig is hardlink to "~/Library/Application Support/Sublime Merge/Packages/User/Default (OSX).sublime-keymap" which is link to main sublime merge config
So when I ask you to work on SublimeMergeConfig think of it as config for sublime merge because it is that.

# Commit notes: cmd+s, cmd+e, cmd+d, cmd+u

How commits are made from Sublime Merge without typing the message. While working, AI (or a human) writes the message
of the next commit to `.git/__commits/<branch>` ("notes", rules: section "Commit notes" in `AGENTS.md`).
The keys below use it, or add changes to the last commit when there are no notes.

## Keys

| key     | command                                                | in short                                              |
| ------- | ------------------------------------------------------ | ----------------------------------------------------- |
| `cmd+s` | `git add-q --commit`                                   | commit, careful: never changes a pushed commit        |
| `cmd+e` | `git add-q --commit --rewrite-even-when-commit-pushed` | commit, aggressive: never asks for a message          |
| `cmd+d` | `git add-q`                                            | next marker in the last commit message, pushed or not |
| `cmd+u` | `git push`                                             | ordinary push of the current branch, never forced     |

`cmd+s` and `cmd+e` work on staged changes only, nothing is staged automatically.
Nothing staged and at least one message waiting: no commit, a window of the terminal shows the list of waiting
messages with the prompt for an AI agent (`commits_manager.sh view`), only to copy it. `esc` closes it.

### cmd+s

First matching row wins:

| message typed in Sublime Merge | notes | last commit | result                                                                |
| ------------------------------ | ----- | ----------- | --------------------------------------------------------------------- |
| yes                            | any   | any         | ordinary commit with the typed message, notes are not used, they stay |
| no                             | yes   | any         | new commit, message = notes, notes are deleted                        |
| no                             | no    | not pushed  | staged changes are added to the last commit, its message stays        |
| no                             | no    | pushed      | nothing is changed, only the message below                            |

```
Create commit message manually - use meta+e to use --amend mode or type commit message yourself
```

"notes" = messages of the queue `.git/__commits/<branch>`. One message: the commit is created with it at once.
**Two or more: a window of a terminal pops up with the list of them** (TUI of `commits_manager.sh`,
`COMMITS_MANAGER_TUI.md`): `tab` / `space` picks messages in any order, `enter` creates the commit with the message
composed from them (they are removed from the queue), `del` removes a message, `esc` leaves without a commit.
Which terminal: `COMMITS_MANAGER_TERMINAL` (top comment of `add_q.sh`).

So one set of notes can be used for many `cmd+s`: the first one creates the commit, next ones add to it,
until it is pushed or new notes appear.

The typed message is recognised by Sublime Merge, not by the script (a script can't read the message box):
the cursor has to be in the message box, in a line which is not empty. Otherwise the typed message is ignored.

### cmd+e

| notes | result                                                                                     |
| ----- | ------------------------------------------------------------------------------------------ |
| yes   | new commit, message = notes, notes are deleted                                             |
| no    | staged changes are added to the last commit, its message stays, **also when it is pushed** |

A typed message is always ignored.

### cmd+d

Switch the marker in the first line of the last commit message: no marker -> markers of the list in order ->
no marker. It works the same **no matter if the commit is pushed or not**.

Place of the marker, first matching row wins:

| first line                                                                                     | marker goes           | example                         |
| ---------------------------------------------------------------------------------------------- | --------------------- | ------------------------------- |
| starts with header of Conventional Commits: `type:`, `type(scope):`, `type!:`, `type(scope)!:` | just after the header | `feat(ai): [no ci] add popover` |
| anything else                                                                                  | the very beginning    | `[no ci] Merge branch 'a'`      |

"After the first `:`" is not enough, so the header has to be: one word (letters), optional `(scope)`, optional `!`, then `:`
followed by a space or the end of the line. Not a header, marker goes to the beginning: `fix the bug: details`
(more words before `:`), `http://x.com is down` (no space after `:`), `Merge branch 'a'`, `Revert "feat: x"`.

A marker at the end of the line (the place used in the past) is recognised too and moved to the new place.

Only the message is changed, staged changes and notes stay. Markers are read by
`.github/workflows/pipeline.yml` (skip tests, job for skills).

The list comes from the first place which has it:

1. section `# add_q` of `ai.md` in the root of the repository, own list of the project:

   ```md
   # add_q

   - [no ci]
   - q
   - [skill]
   - q [skill]
   ```

2. the same section in `list.md` next to the script, common for all projects. Then the output ends with a command creating the section above
   (with the current markers), ready to paste in the root of the project

Only list items of the section are markers. Other text and code blocks are ignored, so the file can have comments.

### cmd+u

Ordinary `git push`, our script is not involved. Rejected when a pushed commit was changed, see "After changing a pushed commit".
A new branch without upstream is rejected too, unless git has `push.autoSetupRemote` set: `git push -u origin <branch>`.

## Output

After success the script says on stdout what it did (max 20 files are listed):

```
new commit, message from notes: feat: add popover

- pages/a.html
- js/b.js
```

```
--amend (even though pushed), message stays: feat: add popover

- js/b.js

to replace it on remote: git push --force-with-lease
```

```
--amend (not pushed), only message: feat: add popover -> feat: q add popover
```

Under every report and every error or refusal, after an empty line, there is a list of keys of Sublime Merge.
It is not defined in the script: function `report_help` of `add_q.sh` prints the first code block of section `# help`
at the end of this file, read every time. `git add-q --help` (`/bin/bash add_q.sh --help`) prints only that list.

Errors and refusals go to stderr, exit code `1`. A commit with a typed message is made by Sublime Merge, not by the script,
so there is no such report.

## After changing a pushed commit

`cmd+e` without notes and `cmd+d` change the commit only locally. It gets a new hash, so an ordinary push is rejected:

```sh
git push --force-with-lease
```

Don't pull before that, it brings the old version of the commit back. Scripts never push.

## Parts

- `add_q.sh` - everything behind the keys. Commits and deletes notes by itself, so the keys work in every repository,
  also without the hooks below
- `commits_manager.sh` - the only way to touch `.git/__commits/<branch>`: it is a FIFO queue of commit messages separated by
  a line `-- >8 --` (read loosely: `-` one or more, spaces or tabs, `>8`, spaces or tabs, `-` one or more). The file exists only
  while there is at least one message. Commands: `add` (adds lines to the last message, unless they are there already),
  `push` (new message = separate future commit), `pull` (prints and removes the first one), `peek` (prints the first one),
  `count`. Every change prints `remaining in queue: N`. Scripts of `pages/ai` report their changes with
  `echo "- my change" | /bin/bash commits_manager.sh add` (`pages/ai/PROMPT.md`)
- `list.md` - markers for `cmd+d` in section `# add_q` (the same format as in `ai.md`), for projects without section `# add_q` in `ai.md`
- `prepare-commit-msg`, `post-commit` - git hooks, only for commits made without the keys (plain `git commit`, `git commit -m .`,
  message `.` typed by hand): put the first message of the queue (`peek`) into the commit message / pull it from the queue
  after the commit (`commits_manager.sh` is copied next to them). Without them message `.` stays `.`. Copies are in
  `.git/hooks`, installed by `ai status` -> `git auto commit message` (`../git_auto_commit.sh`)
- global alias, because keys of Sublime Merge can run only git commands:
  ```sh
  git config --global alias.add-q '!/bin/bash "/Users/szdz/Workspace/SPECIAL_web/SPECIAL_web/pages/ai/xx/status/scripts/git_auto_commit/add_q.sh"'
  ```
- `cmd+h` runs `bash/git/homepage_link.sh --open` (link to the repository worked out from url of remote `origin`).
  No global alias: the alias is defined in `argv` of the binding itself, `git -c 'alias.homepage=!/bin/bash ~/.../homepage_link.sh --open' homepage`.
  Home directory is `~`, expanded by the shell running the alias, for that it can't be in quotes (so no spaces in the path).
  `$HOME` in that place gave `/Workspace/...`: see "Shell of Sublime Merge has no HOME" below
  The binding wins over "Hide Sublime Merge" of macOS, the window is not hidden
- keys: `~/Library/Application Support/Sublime Merge/Packages/User/Default (OSX).sublime-keymap`.
  Every object of it is described below

## Key bindings file, object by object

`~/Library/Application Support/Sublime Merge/Packages/User/Default (OSX).sublime-keymap` is a list of objects,
one object = one binding. There are six of them, the order matters only for `cmd+s` (see the next section).

Fields of every object:

| field     | meaning                                                                                                                                                                   |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `keys`    | the shortcut, `super` = `cmd`                                                                                                                                             |
| `command` | command of Sublime Merge: `git` = run git, `commit` = the same as pressing the commit button                                                                              |
| `args`    | for `git`: `argv`, words after `git`. `["add-q", "--commit"]` = `git add-q --commit`, `add-q` is our global alias running `add_q.sh`                                      |
| `context` | conditions, all have to be true, otherwise the object is skipped. `"merge_mode", "not_equal"` is in all of them: in the merge tool these keys keep their original meaning |

### 1. `super+s` -> script, lenient

```json
{
  "keys": ["super+s"],
  "command": "git",
  "args": { "argv": ["add-q", "--commit"] },
  "context": [{ "key": "merge_mode", "operator": "not_equal" }]
}
```

Runs when there is no typed message (objects 4 and 5 didn't match). Notes exist: new commit with notes as the message.
No notes: staged changes are added to the last commit, but when it is pushed nothing is changed and the script says
to type the message or use `cmd+e`.

### 2. `super+d` -> script, rotate marks

```json
{
  "keys": ["super+d"],
  "command": "git",
  "args": { "argv": ["add-q"] },
  "context": [{ "key": "merge_mode", "operator": "not_equal" }]
}
```

No `--commit`, so files are not touched: only the mark in the first line of the last commit message (after its `type(scope):` header) is
switched to the next one from the list (`ai.md` or `list.md`), also when the commit is pushed.

### 3. `super+e` -> script, aggressive

```json
{
  "keys": ["super+e"],
  "command": "git",
  "args": { "argv": ["add-q", "--commit", "--rewrite-even-when-commit-pushed"] },
  "context": [{ "key": "merge_mode", "operator": "not_equal" }]
}
```

The same as object 1 with one difference made by the second argument: without notes it adds staged changes to the last
commit also when it is pushed. It never looks at a typed message.

### 4. `super+s` -> typed message, cursor after some text

```json
{
  "keys": ["super+s"],
  "command": "commit",
  "args": { "mode": "commit" },
  "context": [
    { "key": "merge_mode", "operator": "not_equal" },
    { "key": "is_editing_commit", "operator": "not_equal" },
    { "key": "can_commit" },
    { "key": "setting.commit_message" },
    { "key": "preceding_text", "operator": "regex_contains", "operand": "\\S" }
  ]
}
```

Doesn't use our script at all: Sublime Merge commits staged changes with the message typed in its message box.
Notes are not used and stay for the next commit. The last condition means "there is text before the cursor",
the usual case right after typing.

### 5. `super+s` -> typed message, cursor before some text

The same as object 4, only the last condition is different:

```json
{ "key": "following_text", "operator": "regex_contains", "operand": "\\S" }
```

"There is text after the cursor": needed when the cursor was moved to the beginning of the line.

### 6. `super+u` -> push

```json
{
  "keys": ["super+u"],
  "command": "git",
  "args": { "argv": ["push"] },
  "context": [{ "key": "merge_mode", "operator": "not_equal" }]
}
```

Plain `git push`, without our script and without `--force-with-lease`.

## Why cmd+s is registered three times

Sublime Merge checks bindings of the pressed key **from the last one in the file to the first** and runs only the first
one whose all `context` conditions are true. So one key can do different things, and one press never runs two commands.

| checked | place among `cmd+s` bindings | command                       | runs when                                                     |
| ------- | ---------------------------- | ----------------------------- | ------------------------------------------------------------- |
| 1st     | last                         | built-in `commit`             | message is typed, there is text **after** the cursor          |
| 2nd     | last but one                 | built-in `commit`             | message is typed, there is text **before** the cursor         |
| 3rd     | first                        | `git add-q --commit` (script) | none of the above: no typed message, or cursor somewhere else |
| 4th     | defaults of the app          | `save` / `stash`              | `save` in the merge tool, `stash` never: the 3rd one is first |

Why it can't be one binding:

- the script doesn't see the message box, only Sublime Merge knows if something is typed there. A typed message has to
  be committed by its own command `commit`, the same which is behind the commit button
- there is no condition "message box is not empty". There is only text before and text after the cursor (in its line),
  and conditions in one `context` are joined with AND. OR needs two bindings

Conditions used:

| condition                                 | true when                                                               |
| ----------------------------------------- | ----------------------------------------------------------------------- |
| `merge_mode` `not_equal`                  | not in the merge tool, `cmd+s` is "save" there                          |
| `is_editing_commit` `not_equal`           | message of an existing commit is not being edited                       |
| `can_commit`                              | Sublime Merge allows to commit                                          |
| `setting.commit_message`                  | the cursor is in the message box                                        |
| `preceding_text` / `following_text` `\\S` | there is any character other than white space before / after the cursor |

`preceding_text` and `following_text` are not in the docs of Sublime Merge, they come from Sublime Text. If a typed
message is ever ignored, check them first.

Order in the file matters: both `commit` bindings have to stay below the one with the script. Moved above it they would
never run. Other keys (`cmd+e`, `cmd+d`, `cmd+u`) don't look at the message box, so one binding is enough.

## Shell of Sublime Merge has no HOME

Commands of the keys are not run in a shell like the one of a terminal: Sublime Merge spins its own, different one,
and env var `HOME` is not there (empty). So `$HOME/Workspace/...` in a binding or in a script becomes `/Workspace/...`:

```
/bin/bash: /Workspace/SPECIAL_web/SPECIAL_web/bash/git/homepage_link.sh: No such file or directory
```

Fix, added to `~/.any_shell_common.sh`, the file which is run for every type of shell:

```sh
if [ "${HOME}" = "" ]; then
  # in sublime merge for example there is no HOME env var
  export HOME="~"
fi
```

`~` in the snippet above stands for the real absolute path of the home directory (`/Users/<user>`), written this way only
to not have the name of the user in this file. In the real file it has to be the absolute path: `~` in quotes is not
expanded, and without quotes it is expanded from `HOME`, which is the thing missing.

## Good to know

- Amending is done by the script, not by the hook: a hook can't amend while a commit is running.
  That is why message `.` typed by hand (or `git commit -m .`) without notes ends with `Create commit message manually`
- "Pushed" = the commit is on any remote branch known locally (`git branch -r --contains HEAD`)
- `cmd+s` replaced "stash", `cmd+e` "use selection for find", `cmd+d` "select next occurrence" and `cmd+u` "soft undo" of Sublime Merge. In its merge tool the keys work as before

# help

The first code block of this section is the source of truth for the list of keys: `add_q.sh` prints it under every
output and for `--help` (function `report_help`). Nothing of it is hardcoded in the script.

**Always update that block when `SublimeMergeConfig` changes** (key added, removed, changed or bound to another command)
and when the list of marks in `list.md` changes (line of `cmd+d`). Nothing generates it, so a key missing here
is missing in the output too.

Rules: one key = first line `key + description`, next lines of the description indented under it, an empty line between keys.
Text outside of the block (like this one) and next code blocks of the section are not printed.

```
cmd+s    use note .git/__commits/<branch>, --amend if not pushed and .git/__commits/<branch> is not there
         nothing staged: only shows the list of waiting messages (esc closes it)
         stops when no .git/__commits/<branch> and pushed
         (LENIENT MODE - avoiding push --force)

cmd+d    rotate marks '', '[no ci]', 'q', '[skill]', 'q [skill]' (always, also when pushed)

cmd+e    use .git/__commits/<branch>, if it doesn't exist then --amend
         (AGGRESSIVE MODE)

cmd+a    git add .

cmd+shift+a    git reset (unstage everything, files are not changed)

cmd+g    git push

cmd+n    git commit -m [no ci

cmd+y    git pull

cmd+h    open homepage of the repository (GitHub, Bitbucket...) in the browser

```
