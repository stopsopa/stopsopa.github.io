---
name: hardlink
description: Keep files/directories linked (hardlink, relative symlink, absolute symlink) from a markdown config of "A <arrow> B" pairs using bash/hardlink/hardlink.ts. Use when the user wants to share one file under many paths, mentions hardlink.ts, hardlink.md, a config with "->" / "~>" / "~~>" pairs, or asks to add, change, unlink or debug such a link.
---

# hardlink.ts

`bash/hardlink/hardlink.ts` (also available as `hardlink.sh` and `hardlink.js`, see below) keeps path B linked to path A for every `A <arrow> B` pair listed in a markdown config file.
One source of truth (A), any number of other places (B) where it has to be visible: a shared script used by few
projects, a config living in the home directory, a library directory mounted in another directory.

The kind of link is always explicit, chosen by the arrow, never guessed. It is safe to run again and again:
pairs already linked are skipped, and nothing is replaced when content would be lost (unless asked with `--aggressive`).

The full and authoritative documentation is the help page - when this file and the help page differ, the help page wins:

```
NODE_OPTIONS= node bash/hardlink/hardlink.ts --help
```

## Make sure the script is in the project

Source: the script is shipped with this skill, nothing to download. It lies next to this `SKILL.md` file
(below `<skill-dir>` = directory of this `SKILL.md`) in three versions with the same config format, options and messages:

| file          | run with                                 | needs                                                |
| ------------- | ---------------------------------------- | ---------------------------------------------------- |
| `hardlink.ts` | `NODE_OPTIONS= node .../hardlink.ts ...` | node running TypeScript directly (type stripping)    |
| `hardlink.sh` | `/bin/bash .../hardlink.sh ...`          | only bash 3.2+ (so also /bin/bash on macOS), no node |
| `hardlink.js` | `NODE_OPTIONS= node .../hardlink.js ...` | any node, also one too old to run TypeScript         |

Each is a single file (node versions use only built-in modules) - no `npm install`.

In every project where it is used, the script has to be saved in that project as `bash/hardlink/hardlink.*`
(`bash/hardlink/hardlink.ts`, `bash/hardlink/hardlink.sh` or `bash/hardlink/hardlink.js`).

Which version to copy - the user is free to choose, when there is no preference then first matching from the top:

1. `hardlink.ts` - preferred, when node with type stripping is available (`--experimental-strip-types`, on by default
   in node 22.18+ / 23.6+, TypeScript support in node is stable since 25.2.0)
2. `hardlink.sh` - when node is not available
3. `hardlink.js` - last, when node is available but can't run TypeScript

Before the first use check if `bash/hardlink/hardlink.*` exists in the project, copy it only when it is missing
(never overwrite an existing copy silently - it might be modified locally, ask first):

```
if [ -f bash/hardlink/hardlink.ts ]; then
  echo "bash/hardlink/hardlink.ts already exists"
else
  mkdir -p bash/hardlink
  cp "<skill-dir>/hardlink.ts" bash/hardlink/hardlink.ts
fi

NODE_OPTIONS= node bash/hardlink/hardlink.ts --help
```

- for the other versions the same with `hardlink.sh` / `hardlink.js`
- update to the newest version: the same `cp` without the `if` (overwrites the local copy)
- when `node bash/hardlink/hardlink.ts --help` fails with a syntax error, node is too old to run TypeScript -
  use `hardlink.sh` or `hardlink.js`
- commit the copied file to the project, so the project doesn't depend on this skill being installed
- commands below use `node bash/hardlink/hardlink.ts ...` - with the other versions replace it with
  `/bin/bash bash/hardlink/hardlink.sh ...` or `node bash/hardlink/hardlink.js ...`

## Arrows

| pair      | link             | A can be                                     |
| --------- | ---------------- | -------------------------------------------- |
| `A -> B`  | hardlink         | file only, A and B on the same filesystem    |
| `A ~> B`  | relative symlink | file, or directory when path A ends with `/` |
| `A ~~> B` | absolute symlink | file, or directory when path A ends with `/` |

- path A of a directory has to end with `/`, path A of a file can't
- hardlink to a directory is not possible - use `~>` or `~~>`
- relative symlink: path to A relative to the directory of B

### Optional pair: `->?`, `~>?`, `~~>?`

`?` glued to the end of the arrow: the pair is skipped (line `Skipped: optional pair ...`, not an error) when path A
doesn't exist. For path A which is only on some machines, e.g. config of an application which is not installed in CI:

```
~/Library/Application Support/Tool/config.json ->? ./tool_config.json
```

- path A exists: exactly like the arrow without `?`, the same checks and errors
- path A missing: path B is not checked and not touched (also with `--aggressive`), but with `--gitignore` it is
  still added, so gitignore is the same on every machine
- use it only for such pairs: ordinary arrow reports missing path A, which is what catches a typo in the path

## Usage

```
node bash/hardlink/hardlink.ts --template                     # create ./hardlink.md with example config
node bash/hardlink/hardlink.ts --template path/to/config.md   # the same under given path (never overwrites)

node bash/hardlink/hardlink.ts ./config.md                    # link everything from the config
node bash/hardlink/hardlink.ts ./config.md --pwd              # paths relative to current working directory
node bash/hardlink/hardlink.ts ./config.md --pwd /base/dir    # paths relative to given directory
node bash/hardlink/hardlink.ts ./config.md --gitignore ./.gitignore   # also make sure every path B is git ignored
node bash/hardlink/hardlink.ts ./config.md --unlink           # turn hardlinked B back into independent copies
node bash/hardlink/hardlink.ts ./config.md --aggressive       # link, and REPLACE path B which is in the way (A wins)
node bash/hardlink/hardlink.ts ./config.md --delete           # remove path B of every pair, link nothing
```

| option               | effect                                                                                          |
| -------------------- | ----------------------------------------------------------------------------------------------- |
| (none)               | paths are resolved relative to the directory of the config file                                 |
| `--pwd`              | resolve relative to current working directory                                                   |
| `--pwd <path>`       | resolve relative to `<path>` (also `--pwd=<path>`)                                              |
| `--gitignore <path>` | add every path B to that gitignore (file has to exist), also `--gitignore=<path>`               |
| `--unlink`           | only `->` pairs: B becomes independent copy of A. Symlink pairs skipped. Not with `--gitignore` |
| `--aggressive`       | link mode where B "in the way" is replaced instead of reported, see below. Not with `--unlink`  |
| `--delete`           | remove path B of every pair (file or symlink), link nothing, see below. Only with `--pwd`       |
| `--template [path]`  | create example config and exit. Not with config file nor other options                          |
| `--help`, `-h`       | help page                                                                                       |

Unknown options and more than one config file are errors. Exit code 1 on any error (and for the help page).

## Config file

Any markdown file. Typical workflow: `--template`, replace the examples with real pairs, run.

```md
any markdown here (but not pairs)

<!-- prettier-ignore-start -->
./lib/test.ts -> ./bin/test.ts
[label a](./lib/test.ts) ~> [label b](./bin/relative link.ts)
"./lib/with space.ts" ~~> "./bin/absolute link.ts"
~/.config/tool.json ~~> ./tool.json
./lib/ ~> ./bin/lib
<!-- prettier-ignore-end -->
```

- one pair per line, spaces around the arrow are required (`?` of an optional pair belongs to the arrow: `A ->? B`)
- path: plain, in quotes (spaces in path) or markdown link `[label](path)`; `~` is the home directory
- **pairs have to be inside of `<!-- prettier-ignore-start -->` ... `<!-- prettier-ignore-end -->`**
  (any number of blocks) - otherwise prettier escapes `*` and `_` in paths.
  Pair outside of a block, not closed block, end without start, start inside of opened block = error
- everything else in the file is ignored, but don't write a line with an arrow surrounded by spaces outside of
  a block (in documentation text) - it is parsed as a pair and reported

## How it works

1. Validation of all pairs - nothing is changed, all errors are reported at once.
2. Execution - only when there are no errors. Every pair is printed with the action taken
   (`CHANGED` when something was changed on disk, `Already linked` otherwise).
   Existing path B is replaced atomically (temporary name + rename), it is never missing.
3. Update of gitignore (with `--gitignore`).

What happens with path B:

| state of B                                        | `->`             | `~>` / `~~>`               |
| ------------------------------------------------- | ---------------- | -------------------------- |
| doesn't exist                                     | created (+ dirs) | created (+ dirs)           |
| already linked as expected                        | skipped          | skipped                    |
| file with the same content as A                   | replaced         | replaced (file pairs only) |
| symlink to A in other form (relative vs absolute) | replaced         | replaced                   |
| file with different content                       | error            | error                      |
| symlink pointing elsewhere / broken symlink       | error            | error                      |
| real directory                                    | error            | error (remove it manually) |
| on other filesystem than A                        | error            | fine                       |

Also an error: the same path B used by two pairs with different path A or different arrow.

So to switch the kind of link just change the arrow in the config and run again.
When the content differs, the operator has to decide which version stays: make B equal to A or remove B and run
again, or - when A is the one to keep - run with `--aggressive`.

## Stale copies: `--aggressive` and `--delete`

A hardlink survives only writes made in place. When file A is replaced with a new file (an editor or a tool saving
through a temporary file + rename, `sed -i`, `git checkout` / `pull` / `merge`), the link is broken: file B is a
separate file again and silently keeps the old content. A plain run then stops with
`Content of file B does not match content of file A`.

`--aggressive` = "path A wins". The same validation, but these stop being errors and path B is replaced (atomically),
the line gets `OVERWRITTEN: <what was wrong>` under `CHANGED`:

| pair         | path B which is replaced with `--aggressive`                                                      |
| ------------ | ------------------------------------------------------------------------------------------------- |
| `->`         | file with different content, file not readable, broken symlink, symlink to something not a file   |
| `~>` / `~~>` | symlink pointing elsewhere, regular file with different content, regular file in a directory pair |

Still an error: anything wrong with path A, a real directory under path B (never removed), parent of B not writable,
other filesystem (`->`), the same path B in two different pairs. Whatever was under path B is lost - when unsure run
without `--aggressive` first and read the errors.

`--delete` removes path B of every pair (regular file, hardlink, symlink - never what a symlink points to) and links
nothing. Path A is not checked and never touched. Errors, with nothing removed: B is a real directory, B is the same
file as A, parent of B not writable. Then run without it to link everything from scratch:

```
node bash/hardlink/hardlink.ts ./config.md --delete
node bash/hardlink/hardlink.ts ./config.md
```

Prefer `--aggressive`: one run, path B is never missing, and it stops before changing anything when a path A is gone.

## Gitignore

`--gitignore <path>` adds every path B, relative to the directory of that gitignore, if not present yet.

- with both delimiters in the file new entries go between them, otherwise to the end of the file:

  ```
  # hardlink.ts vvv
  # hardlink.ts ^^^
  ```

- entry without `/` inside gets leading `/`, special characters are escaped,
  symlink to a directory is added without trailing `/`
- path B outside of the directory of the gitignore is an error (reported in validation, before any change)

# most used commands

from prefered on top (.ts when node runs TypeScript, .sh when there is no node, .js last):

```sh

NODE_OPTIONS= node bash/hardlink/hardlink.ts hardlink.md --gitignore .gitignore
/bin/bash bash/hardlink/hardlink.sh hardlink.md --gitignore .gitignore
NODE_OPTIONS= node bash/hardlink/hardlink.js hardlink.md --gitignore .gitignore

```
