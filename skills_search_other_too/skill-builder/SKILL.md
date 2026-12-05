---
name: skill-builder
description: Use when creating a new skill, when updating an existing skill, and in any project where other skills are used - it manages the "skill-builder" key in the metadata of a skill's SKILL.md, which names the file where a project keeps the log of usage of that skill's files.
license: GPL-2.0-only
metadata:
  author: stopsopa
  version: "1.0.0"
  website: https://github.com/stopsopa/stopsopa.github.io
  created: "2026-12-05 16:03:51"
---

# The idea

Some skills come with files (css, js, scripts ...) which get copied into a project. Such a skill has one more
key in the metadata of its `SKILL.md`, `skill-builder`. It names one of its files: the **log file**.

In every project which uses the skill, the top of the copy of that file holds a comment listing where the
files of the skill are copied and loaded. That comment is **the log**.

# Which situation are you in?

| You are ...                              | Do                     |
| ---------------------------------------- | ---------------------- |
| creating a new skill                     | [A](#a-new-skill)      |
| updating a skill which already exists    | [B](#b-existing-skill) |
| working in a project, using other skills | [C](#c-in-a-project)   |

Not sure? You are editing a `SKILL.md` or the files next to it: A or B. Otherwise: C.

---

# A. New skill

1. Look at the files of the new skill, other than `SKILL.md`.
2. **No such file: you are done.** Do not add the key, do not mention the log.
3. Otherwise pick the log file ([how](#picking-the-log-file)) and add [the key](#the-key) to the metadata of
   the new `SKILL.md`.
4. [Only one log rule](#only-one-log-rule): the key is the only thing about the log in the new skill.

# B. Existing skill

Do this every time you change a skill, whatever the change is about.

1. Look at the files of the skill, other than `SKILL.md`.
2. **No such file: ignore the skill.** If its metadata has the `skill-builder` key (the skill had files in the
   past and has none now), remove the key.
3. It has files and **no** `skill-builder` key: pick the log file ([how](#picking-the-log-file)) and add
   [the key](#the-key).
4. It has files **and** the key: check that the file it names still exists and still is a good choice.
   Fix the key only when it is not.
5. The skill says somewhere "do not modify the copied file": add the exception "except the log comment at
   its top".
6. [Only one log rule](#only-one-log-rule): remove every other instruction about such a log from the skill.

# C. In a project

Every skill you load in this project: look for the `skill-builder` key in the metadata of its `SKILL.md`.
The metadata is the block between the `---` lines at the top of the file. When a skill is loaded you may be
shown only the text below it: **open the `SKILL.md` file itself and read its top.**

- **No key: nothing to do** for that skill.
- **Has the key:** the file it names is the log file. Keep [the log](#the-log) at the top of the
  project's copy of that file:
  1. Before copying a file of that skill, search the project for it (skip `node_modules` and the like).
     Already there: use that copy, read its log. Never copy or load a file twice.
  2. First copy: create the log.
  3. Every time a file of that skill is copied, loaded in a new place, or no longer loaded somewhere:
     update the log **in the same change**.
  4. The copy is replaced with a newer version of the skill: keep the log.

To make sure this happens in a project, put this in its `AGENTS.md` / `CLAUDE.md`:

```md
Always follow the `skill-builder` skill (part C): for every skill which has the `skill-builder` key in the
metadata of its SKILL.md, keep the log of its usage in the file that key names.
```

---

# The key

One line in the `metadata` of the frontmatter, the path of the log file relative to `SKILL.md`:

```yaml
metadata:
  author: stopsopa
  version: "1.0.0"
  skill-builder: popover.css
```

# Only one log rule

The `skill-builder` key is the only place where a skill says anything about the log. The rules live here, in
this skill. So in the `SKILL.md` you create or update, remove every other instruction to keep such a log,
whatever its form:

- a `# skill-builder` section in the body (the older form of this rule): move the file it names to the key;
- the skill's own rule of that kind, for example "write a comment at the top of the copy with: where it is
  imported, how to use it in this project, how to find the places that use it";
- an example of such a comment, and references to it from other parts of the skill.

Keep what is not about the log: where to copy the files, how to load them, "do not copy it twice".
**Reuse the file the old instructions used.** Before removing them, read where they told to keep the log
(for example "at the top of the copy of gcp-css.css"). If that file still exists and a comment can be written
at its top, name that same file in the key, even when another file would be a slightly better choice: projects
which use the skill already have their logs there. Pick another file ([how](#picking-the-log-file)) only when
the old one is gone or can not hold a comment.

# Picking the log file

One file of the skill. Take the first which fits:

1. it is copied to a project in every use of the skill;
2. a comment can be written at its top (css, js, ts, sh, html ... not json, not an image);
3. it is not generated from another file of the skill.

Two special cases:

- A project copies one of two versions of the file (`x.ts`, or `x.js` generated from it): name both,
  separated with `|`. The log goes to the one the project has.
  `skill-builder: "x.ts | x.js"`
- No file can hold a comment: no key. Treat the skill as one without files.

# The log

One comment at the very top of the project's copy of the log file, in the comment syntax of that file.
It covers **all** files of that skill in the project. One line per place, paths from the root of the project.

```css
/* -------------------------------------------------------------
   Copy of popover.css from https://github.com/stopsopa/popover (skill "popover").

   Files of the skill in this project:
     css/popover/popover.css
     css/popover/popover.js

   Loaded in:
     pages/orders/index.html   <link rel="stylesheet" href="/css/popover/popover.css" />
     pages/orders/index.html   <script type="module" src="/css/popover/popover.js"></script>
     src/main.tsx              import "./popover/popover.css";

   How to use it in this project:
     - (how this project loads such files, what must not be done: a few lines)

   Where it is used, search for:  data-popover  popovertarget
   ------------------------------------------------------------- */
```
