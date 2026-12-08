---
name: skill-update
description: skill-update
license: GPL-2.0-only
metadata:
  author: stopsopa
  version: "1.0.0"
  website: https://github.com/stopsopa/stopsopa.github.io
  created: "2026-12-08 15:16:37"
---

When I want to update a skill in the and as a general instruciton how to do it I will refer to this skill I want these steps to happen:

First read the skill, then see if it has any assets (Associated files or Skill resources - the files right next to SKILL.md file) delivered with that skill and then try to find any file by that name in the project to find them, then just take assets from skill and copy to these locations.
Remember that there might be some extra comments added to those target files - repack them to updated versions.

## How to apply the update

- Do the update yourself with the file tools (Read, Write, Edit). Never hand the copy step to the user
  and never use shell commands (cp, sed, ...) for it. Writing files is not "running commands".
- For each target file:
  1. Read the skill asset and the target file.
  2. Find what is project specific in the target (extra comments, changed paths in usage examples, ...).
  3. Write the asset content to the target with those project specific parts put back in.
- Asking the user to run a command is allowed only to find where the target files are
  (e.g. `find`), never to do the update itself.
- Done means the target files are written. Before reporting "done", list every target file you wrote.
