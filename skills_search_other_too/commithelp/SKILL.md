---
name: commithelp
description: commithelp
license: GPL-2.0-only
metadata:
  author: stopsopa
  version: "1.0.0"
  website: https://github.com/stopsopa/stopsopa.github.io
  created: "2026-12-20 01:15:00"
---

# gitfix

Here is the list (the lines above "gitfix").

I have a bunch of files in `git status` and I need to create as many commits as I gave you lines in this format.
Each line is a commit I should create, but I can't figure out which change from `git status` belongs to which one.
Help me to create these commits.

How:

- look at `git status` / `git diff` and match the changes to the lines, then commit them one by one, in the order
  of the list. One line = one commit, only with the files (or hunks) which belong to it
- `>` in front of a line is only a cursor, ignore it. `+N lines` means the message has more lines than I pasted.
  The whole message of the first waiting line is printed by:

  ```sh
  /bin/bash "${REPO_DIR}/pages/ai/xx/status/scripts/git_auto_commit/commits_manager.sh" peek
  ```

  commit with exactly that text (`git commit -F <file with it>`), and after a successful commit run the same script
  with `pull` in place of `peek`: it takes the line off my list and the next one becomes the first

Keep in mind:

- yes, here you are allowed to run `git commit`. Don't push, don't touch files in `.git/__commits` by hand
- a change which fits no line: leave it not committed and tell me about it at the end
- a line with no changes left for it, when you are sure why (its changes are committed already - name the commit,
  its files are gitignored, or it repeats another line): don't stop, drop it without a commit and go on:

  ```sh
  /bin/bash "${REPO_DIR}/pages/ai/xx/status/scripts/git_auto_commit/commits_manager.sh" drop 1
  ```

  `drop <number>` removes the line at that position of my list (1 = the first waiting one) and prints its text.
  Tell me at the end which lines you dropped and why
- a line with no changes left for it and you are not sure why: stop and ask me
- at the end tell me which commits you created, which lines you dropped and what is left

If files are staged then first unstage them and then add to stage what goes to first commit and commit with right message, 
then another changes to stage and commit ... and so on
