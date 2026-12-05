---
name: skill-builder
description: Use (1) every time a skill is created or tweaked - it adds the "# skill-builder" section to that skill's SKILL.md when the skill ships asset files, and (2) every time a skill you are using has a "# skill-builder" section in its SKILL.md - this skill says what that section means - the file linked there is where the log of usage of that skill is kept in the project the files are copied to.
license: GPL-2.0-only
metadata:
  author: stopsopa
  version: "1.0.0"
  website: https://github.com/stopsopa/stopsopa.github.io
  created: "2026-12-05 16:03:51"
---

# What this skill is about

One thing only: a skill which ships asset files (css, js, ts, scripts, templates ... anything next to its
`SKILL.md` which a project copies or loads) makes every project using it keep a **log of usage** in the
project's copy of one of those files.

- Creating or tweaking a skill: [mark]
- Using a skill which has a `# skill-builder` section: [log]

A skill which has only `SKILL.md` and not a single asset file: nothing here applies to it. Do not add the
section, do not mention the log, ignore this skill.

# [mark] Creating or tweaking a skill

Every time, also when the tweak is about something else:

1. List the files of the skill's directory, `SKILL.md` aside. None: stop here (remove a `# skill-builder`
   section if the skill has one).
2. At least one: make sure its `SKILL.md` has exactly this section (add it, or correct it), with one of the
   asset files designated:

   ```md
   # skill-builder

   Log file: [popover.css](popover.css)

   This section is explained by the `skill-builder` skill: read it before copying or loading any file of
   this skill.
   ```

3. Which file to designate, in this order: the one every use of the skill needs (always copied); not generated
   from another file; a format which has comments (not `.json`, not binary). Keep the file an existing section
   already designates, unless it is gone.

Write nothing else about the log in that skill: the rules are here, in [log].

# [log] Using a skill which has a `# skill-builder` section

The file linked in that section ("Log file") is the designated log file of that skill. In the project you are
working on:

1. Before copying a file of that skill, search the project for it (skip `node_modules` and other dependency
   directories). If it is there, use that copy and read the log: never copy or load a file twice.
2. The log is one comment at the very top of the project's copy of the designated file, in the comment syntax of
   that file. It covers ALL files of that skill in the project.
3. Create it with the first copy. **Update it in the same change** every time a file of that skill is copied,
   loaded in a new place, or no longer loaded somewhere.
4. When the copy is replaced with a newer version from the skill, keep the comment.

```css
/* -------------------------------------------------------------
   Copy of popover.css from https://github.com/stopsopa/popover (skill "popover").

   Files of the skill in this project:
     css/popover/popover.css   css/popover/popover.js

   Loaded in:
     pages/orders/index.html   <link rel="stylesheet" href="/css/popover/popover.css" />
     pages/orders/index.html   <script type="module" src="/css/popover/popover.js"></script>
     src/main.tsx              import "./popover/popover.css";

   How to use it in this project:
     - (how this project loads such files, its conventions, what must not be done: a few lines)

   Where it is used, search for:  data-popover  popovertarget
   ------------------------------------------------------------- */
```

One line per place and file, paths relative to the root of the project.
