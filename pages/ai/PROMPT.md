# "ai" - tree of menus leading to a script, callable from any directory

Context for AI agents working in `pages/ai/`. It explains the mechanism, not the current list of tools -
the list grows, the mechanism stays. For the current state read the `xx.ts` files themselves.
Read the `xx` skill first for the format of a single `xx.ts`.

## The idea

A set of automated operations (scripts) which I need in many projects, kept in ONE place (this directory),
but executed WHERE I currently am (any directory of the host system). No copying of scripts to projects,
no remembering of paths: I type `ai`, walk through a tree of choices and the picked script runs
on the directory I am standing in.

## Entry point

One alias registered system wide (`~/.bashrc` / `~/.zshrc`, after the line defining alias `xx`):

```sh
alias ai='NODE_OPTIONS= xx --config "/Users/szdz/Workspace/SPECIAL_web/SPECIAL_web/pages/ai/xx.ts"'
```

- `xx --config <absolute path>` - xx normally looks for `xx.ts` in the current directory. `--config` tells it
  to take the menu from the given file instead, **but the picked command is still executed in the current directory**.
  That one flag is the whole trick: menu from here, work there.
- `NODE_OPTIONS=` - cleared, so node options exported by the project I am in don't break xx.

## Two independent locations

Everything in this formation has to keep these two apart:

|                | what it is                          | where it comes from                                     | used for                             |
| -------------- | ----------------------------------- | ------------------------------------------------------- | ------------------------------------ |
| **config dir** | directory of the `xx.ts` being used | `ctx.configPath` / `ctx.configDir` inside `xx.ts`       | finding scripts and next level menus |
| **cwd**        | directory where `ai` was typed      | `$(pwd)` inside a script, never changed on the way down | the thing the script works on        |

A script is FOUND through config dir and WORKS on cwd. Mixing them up is the typical bug:
a relative path in `command` resolves against cwd (some random project), not against `pages/ai`.

## The tree

```
alias ai
  └─ xx.ts                      root menu
       ├─ command  ──────────►  script            (leaf: does the work in cwd)
       ├─ command  ──────────►  script
       └─ command  ──────────►  xx.ts             (branch: next menu)
                                  ├─ command ───► script
                                  └─ command ───► xx.ts   (branch again, any depth)
                                                    └─ ...
```

- **node** = one `xx.ts` = one menu. Each node lives in its own directory together with the scripts of its leaves.
- **leaf** = command which runs a script.
- **branch** = command which runs xx again with the config of another node. Nothing special in xx supports
  "submenus" - a branch is just a command whose script happens to call `xx --config <next xx.ts>`.

Because a branch is only an ordinary command, depth is not limited and every node is a complete, standalone
xx config: it can be opened directly with `xx --config path/to/that/xx.ts` without going through the root.

### Leaf

```ts
// inside export default (setup, ctx) => { ... }
const dir = ctx.configPath.replace(/\/[^/]*$/, ""); // directory of THIS xx.ts (the same as ctx.configDir)

[`some tool`]: {
  command: `
set -e
/bin/bash "${dir}/some-tool.sh" "\${@}"
`,
  description: `what it does  [args: ...]`,
},
```

`${dir}` is evaluated by node when the menu is built (absolute path of the script),
`\${@}` is left for bash (arguments given by the user).

### Branch

```ts
[`some group`]: {
  command: `
set -e
shopt -s expand_aliases && source ~/.bashrc
xx --config "${dir}/xx/some-group/xx.ts" "\${@}"
`,
  description: `group of commands for ...`,
},
```

- `shopt -s expand_aliases && source ~/.bashrc` - `xx` is an alias and a command is executed by `/bin/bash`
  as a separate, non interactive process where aliases don't exist. This line brings `xx` back.
- `xx --config "<next node>"` - opens the next menu. cwd is inherited, so the next level still
  works on the directory where `ai` was typed.
- `"\${@}"` - hands the rest of the arguments to the next node (see below).

## Walking the tree: menu or arguments

Every node behaves like xx always does: no argument = show menu, first argument = name of the command to run,
the rest = arguments of that command. Since every branch passes `"\${@}"` down, a path through the tree
can be picked interactively, given fully in arguments, or anything between:

```sh
cd /any/project/directory

ai                              # root menu -> pick branch -> next menu -> ... -> leaf
ai <group>                      # skip root menu, show menu of the group
ai <group> <command>            # no menu at all, straight to the leaf
ai <group> "<command with spaces>" arg1 arg2    # the leaf gets arg1 arg2
```

Each level consumes one argument (the name it has to pick) and passes the rest down. That makes every leaf
scriptable - usable in other scripts and by AI agents, which can't operate an interactive menu.

A branch which doesn't pass `"\${@}"` always shows its menu - don't create such branches.

## What happens when I pick a leaf (full path of execution)

1. shell expands alias `ai` -> `xx --config .../pages/ai/xx.ts [args]`, cwd = where I am
2. xx loads root `xx.ts`: the exported function gets `ctx` (`configPath`, `configDir`, `cwd`, `args`)
   and returns the commands with absolute paths already baked into their scripts
3. I pick a command (menu or first argument). xx writes its script to a file and runs it with `/bin/bash` in cwd
4. if it is a branch: the script calls `xx --config <next node> [rest of args]` -> back to step 2 for that node,
   still in the same cwd
5. if it is a leaf: the script calls `/bin/bash <absolute path>/tool.sh [args]`, the tool does its job on `$(pwd)`
6. exit code of the tool travels back up through all levels

## Rules for scripts (leaves)

- **Work on `$(pwd)`**, not on the location of the script: `_PWD="$(pwd)"` and build paths from it.
  Don't define `_DIR` / `_ROOT` to reach the target of the work. `_DIR` is allowed only to reach a helper file
  living next to the script.
- **Assume nothing about cwd**: it may be any project, not a git repository, without `.env`, without node_modules.
  Check what is required and fail with a clear message naming the directory:
  `echo "${0} error: ... (called in _PWD=>${_PWD}<)"`.
- **Self-contained**: no dependency on files of this repository other than what lives next to the script.
- **Callable directly too**: `/bin/bash /abs/path/to/tool.sh` must give the same result as going through `ai`.
- Top comment: purpose, steps, usage (direct call and through `ai ...`), exit codes.
- Safe to run many times where it makes sense (idempotent), never destroys data it doesn't own.
- Changes files of the project in cwd -> reports it with a commit note (see "Commit notes").
- Follow the `bash-scripting` skill.

## Rules for menus (nodes)

- Follow the `xx` skill: top of the file untouched, flat list of commands, `...setup` at the end.
- Paths only through `ctx.configPath` / `ctx.configDir`, never relative, never hardcoded absolute.
- One directory per node: `xx.ts` + scripts of its leaves. A branch points to `xx.ts` in a subdirectory.
- `description` of a branch says it is a group and what is inside, `description` of a leaf mentions its arguments.

## Commit notes: a leaf which changes the project reports it

Message of the next commit is collected while working, in `.git/__commits/<branch>` ("notes", a queue of messages managed only by `commits_manager.sh`), and used by one key or `git commit -m .`
(design: `xx/status/scripts/git_auto_commit/ADD_Q.md`). Changes made by leaves land in the same commit as everything else, so a leaf
which doesn't report them leaves files in the commit which nobody described. That is why **every leaf which changes files of the
project in cwd has to add a note at the end**, with `xx/status/scripts/git_auto_commit/commits_manager.sh`:

```sh
# commit note, see pages/ai/PROMPT.md "Commit notes". Optional: never changes the result of this script
COMMITS_MANAGER="${_DIR}/../status/scripts/git_auto_commit/commits_manager.sh"

echo "chore(skills): update local skills" | /bin/bash "${COMMITS_MANAGER}" add --if-changed .agents .claude/skills skills-lock.json || true
```

- **in the script, not in `command` of `xx.ts`**: only the script knows if it changed anything, and direct calls report too
- **only after a real change**: not after "nothing to do", a refused question or `--dry-run`. Changed and failed later = still reported
- **`--if-changed <paths>` always**, with the files the leaf writes: no note when git doesn't see changes there (ignored files,
  nothing changed), and it is silent outside of a git repository, where leaves have to work too
- **`|| true`**: the note is an extra, it never breaks the leaf or changes its exit code
- **message**: one line of Conventional Commits, constant text (no names, dates, counters): the same text isn't added twice, so
  the leaf can be run many times before the commit. When notes have a subject already it becomes a line of the body

Type is the bump of the version of the project in cwd, not importance of the change:

| type                         | bump  | when                                                                                                 |
| ---------------------------- | ----- | ---------------------------------------------------------------------------------------------------- |
| `chore`                      | none  | default, all leaves now: tooling, skills, IDE, gitignore, `ai.md`. Users of the project don't notice |
| `fix`                        | patch | the leaf repairs code which is released                                                              |
| `feat`                       | minor | the leaf adds something for users of the project                                                     |
| `feat!` + `BREAKING CHANGE:` | major | the leaf breaks existing usage. Such leaf should rather leave the message to a human                 |

No note when there is nothing to commit:

- read only leaves (`report`, `search`, `who`, `repo size`, `config table` ...)
- only `.git/` is changed: hooks, `core.hooksPath`, signing, `gc prune`
- leaves working on commits, not on files: `commit`, `squash`, `reword`, `fixup`, `reset`, `stash staged`, `purge *` ...
- changes outside of cwd: global skills, `~/.claude`, UI of agents_md. Archive of `backup git` is not meant to be committed

## Patches: a leaf which fixes the project it is called in (how `linkrepo` does it)

Some leaves leave something behind in cwd which other tools of that project choke on. Example: `ai linkrepo`
(`xx/linkrepo/linkrepo.sh`) creates `./__linked` with symlinks to whole other repositories - IDE indexes them,
watcher of vite crawls them. Such leaf also applies **patches**: small steps making sure config files of the project
in cwd are prepared for what the leaf creates. Full design and reasons: `xx/linkrepo/linkrepo.md`.

How `linkrepo.sh` applies them (picker mode only, before the picker, in this order):

1. `linkrepo_gitignore_patch.sh` - `__linked` has to be ignored by git, otherwise it is added to `./.gitignore`
2. `linkrepo_vite_patch.sh` - every `vite.config.*` found in cwd and its
   subdirectories (`find`, skipping `node_modules`, `.git`, `.venv`, `__linked`) ->
   `server.watch.ignored` has to contain `'**/__linked/**', '**/build/**', '**/cdn/**'`

Patch which makes sense on its own, not only together with the leaf, belongs to `ai status` instead
(`xx/status/DESING_STATUS.md`): `.vscode/settings.json` ignoring `__linked` is there
(`xx/status/scripts/vscode_settings.sh`), `.prettierignore` with `/__linked/` too (`xx/status/scripts/prettier_ignore.sh`),
and the vite patch is repeated there, one question for all configs (`xx/status/scripts/vite_watch.sh`). The vscode script makes sure `__linked` is ignored by git:
check = `git check-ignore -q __linked` (asks git, doesn't matter in which gitignore file the rule is),
fix = menu with gitignore files used in that repository (`bash/git/list-gitignores.sh`: `.gitignore` of the root +
file from `core.excludesFile`), `/__linked/` is added to the picked one. When something from `__linked` is tracked already
(rules don't work for tracked files) it asks and runs `git rm -r --cached -- __linked`: files stay on the disk, no commit.

Rules every patch of `linkrepo` follows (new patch has to keep them):

- **presence of the file is the switch**: script exists next to `linkrepo.sh` = executed, renamed / removed = silently skipped
- **check always, ask only when needed**: executed on every `ai linkrepo`. Nothing to patch (no such config in cwd)
  or everything in place = one gray line, no question
- **present before asking**: what was detected and how (which files were looked for), what was found / not found,
  what exactly will be added and where. Then ONE yes / no question with **no as default**
- **only add, in place**: missing pieces are inserted into the existing file, comments and formatting stay.
  Nothing existing is modified or removed. Shape of the file not understood = error + what to add by hand, file untouched
- **never stops the flow**: rejected or failed patch exits with 1, the caller ignores it and continues to the picker
- one target = one script (+ its helper files next to it), top comment and `linkrepo.md` updated

## Growing the tree

New leaf in an existing node:

1. create the script next to the `xx.ts` of that node
2. register it in that `xx.ts` as next command (see "Leaf")
3. it changes files of the project in cwd -> add a commit note (see "Commit notes")

New branch (new group of tools):

1. create a directory for the node, in it `xx.ts` (copy the top of the file from an existing node) and the scripts
2. register it in the parent `xx.ts` as a branch (see "Branch")

Promote a leaf to a branch (a tool grew into several): move the script to a new node directory,
replace the leaf in the parent with a branch of the same name - `ai <name>` keeps working, it just shows a menu now.

Check after any change, from a directory OTHER than this repository (that is how the cwd / config dir mix-up shows):

```sh
cd /tmp
ai                          # root menu loads
ai <group>                  # node loads
ai <group> <command>        # leaf runs and works on /tmp
```
