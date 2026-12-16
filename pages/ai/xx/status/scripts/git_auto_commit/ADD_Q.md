# Commit notes: cmd+s, cmd+e, cmd+d, ctrl+r

How commits are made from Sublime Merge without typing the message. While working, AI (or a human) writes the message
of the next commit to `.git/__commits/<branch>` ("notes", rules: section "Commit notes" in `AGENTS.md`).
The keys below use it, or add changes to the last commit when there are no notes.

## Keys

| key      | command                                              | in short                                             |
| -------- | ---------------------------------------------------- | ---------------------------------------------------- |
| `cmd+s`  | `git add-q --commit`                                 | commit, careful: never changes a pushed commit       |
| `cmd+e`  | `git add-q --commit --rewrite-even-when-commit-pushed` | commit, aggressive: never asks for a message       |
| `cmd+d`  | `git add-q`                                          | next marker in the message of the last commit        |
| `ctrl+r` | `git add-q --rewrite-even-when-commit-pushed`        | the same as `cmd+d`, also for a pushed commit        |

All of them work on staged changes only, nothing is staged automatically.

### cmd+s

First matching row wins:

| message typed in Sublime Merge | notes | last commit | result                                                              |
| ------------------------------ | ----- | ----------- | ------------------------------------------------------------------- |
| yes                            | any   | any         | ordinary commit with the typed message, notes are not used, they stay |
| no                             | yes   | any         | new commit, message = notes, notes are deleted                      |
| no                             | no    | not pushed  | staged changes are added to the last commit, its message stays      |
| no                             | no    | pushed      | nothing is changed, only the message below                          |

```
Create commit message manually - use meta+e to use --amend mode or type commit message yourself
```

So one set of notes can be used for many `cmd+s`: the first one creates the commit, next ones add to it,
until it is pushed or new notes appear.

The typed message is recognised by Sublime Merge, not by the script (a script can't read the message box):
the cursor has to be in the message box, in a line which is not empty. Otherwise the typed message is ignored.

### cmd+e

| notes | result                                                                                  |
| ----- | --------------------------------------------------------------------------------------- |
| yes   | new commit, message = notes, notes are deleted                                          |
| no    | staged changes are added to the last commit, its message stays, **also when it is pushed** |

A typed message is always ignored.

### cmd+d, ctrl+r

Switch the marker at the end of the first line of the last commit message: no marker -> lines of `list.txt` in order ->
no marker. Only the message is changed, staged changes and notes stay. Markers are read by
`.github/workflows/pipeline.yml` (skip tests, job for skills).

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
--amend (not pushed), only message: feat: add popover -> feat: add popover q
```

Under every report, after 2 empty lines, there is a list of all keys from the key bindings file of Sublime Merge.
It is read from the file every time, so a new key appears there by itself. Commands of `add_q.sh` have descriptions in
function `report_keys`, other ones are printed as they are.

Errors and refusals go to stderr, exit code `1`. A commit with a typed message is made by Sublime Merge, not by the script,
so there is no such report.

## After changing a pushed commit

`cmd+e` without notes and `ctrl+r` change the commit only locally. It gets a new hash, so an ordinary push is rejected:

```sh
git push --force-with-lease
```

Don't pull before that, it brings the old version of the commit back. Scripts never push.

## Parts

- `add_q.sh` - everything behind the keys
- `list.txt` - markers for `cmd+d`, one per line
- `prepare-commit-msg`, `post-commit` - git hooks: replace message `.` with notes / delete used notes. Copies are in
  `.git/hooks`, installed by `ai status` -> `git auto commit message` (`../git_auto_commit.sh`)
- global alias, because keys of Sublime Merge can run only git commands:
  ```sh
  git config --global alias.add-q '!/bin/bash "/Users/szdz/Workspace/SPECIAL_web/SPECIAL_web/pages/ai/xx/status/scripts/git_auto_commit/add_q.sh"'
  ```
- keys: `~/Library/Application Support/Sublime Merge/Packages/User/Default (OSX).sublime-keymap`.
  `cmd+s` is there three times on purpose, see below

## Why cmd+s is registered three times

Sublime Merge checks bindings of the pressed key **from the last one in the file to the first** and runs only the first
one whose all `context` conditions are true. So one key can do different things, and one press never runs two commands.

| checked | place in the file | command                        | runs when                                                     |
| ------- | ----------------- | ------------------------------ | ------------------------------------------------------------- |
| 1st     | last              | built-in `commit`              | message is typed, there is text **after** the cursor          |
| 2nd     | last but one      | built-in `commit`              | message is typed, there is text **before** the cursor         |
| 3rd     | first             | `git add-q --commit` (script)  | none of the above: no typed message, or cursor somewhere else |
| 4th     | defaults of the app | `save` / `stash`             | `save` in the merge tool, `stash` never: the 3rd one is first |

Why it can't be one binding:

- the script doesn't see the message box, only Sublime Merge knows if something is typed there. A typed message has to
  be committed by its own command `commit`, the same which is behind the commit button
- there is no condition "message box is not empty". There is only text before and text after the cursor (in its line),
  and conditions in one `context` are joined with AND. OR needs two bindings

Conditions used:

| condition                                | true when                                                             |
| ---------------------------------------- | --------------------------------------------------------------------- |
| `merge_mode` `not_equal`                 | not in the merge tool, `cmd+s` is "save" there                        |
| `is_editing_commit` `not_equal`          | message of an existing commit is not being edited                     |
| `can_commit`                             | Sublime Merge allows to commit                                        |
| `setting.commit_message`                 | the cursor is in the message box                                      |
| `preceding_text` / `following_text` `\\S` | there is any character other than white space before / after the cursor |

`preceding_text` and `following_text` are not in the docs of Sublime Merge, they come from Sublime Text. If a typed
message is ever ignored, check them first.

Order in the file matters: both `commit` bindings have to stay below the one with the script. Moved above it they would
never run. Other keys (`cmd+e`, `cmd+d`, `ctrl+r`) don't look at the message box, so one binding is enough.

## Good to know

- Amending is done by the script, not by the hook: a hook can't amend while a commit is running.
  That is why message `.` typed by hand (or `ai commit`) without notes ends with `Create commit message manually`
- "Pushed" = the commit is on any remote branch known locally (`git branch -r --contains HEAD`)
- `cmd+s` replaced "stash", `cmd+e` "use selection for find" and `cmd+d` "select next occurrence" of Sublime Merge. In its merge tool the keys work as before
