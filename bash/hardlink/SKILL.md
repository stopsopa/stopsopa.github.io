---
name: hardlink
description: Keep files/directories linked (hardlink, relative symlink, absolute symlink) from a markdown config of "A <arrow> B" pairs using bash/hardlink/hardlink.ts. Use when the user wants to share one file under many paths, mentions hardlink.ts, hardlink.md, a config with "->" / "~>" / "~~>" pairs, or asks to add, change, unlink or debug such a link.
---

# hardlink.ts

`bash/hardlink/hardlink.ts` keeps path B linked to path A for every `A <arrow> B` pair listed in a markdown config file.
One source of truth (A), any number of other places (B) where it has to be visible: a shared script used by few
projects, a config living in the home directory, a library directory mounted in another directory.

The kind of link is always explicit, chosen by the arrow, never guessed. It is safe to run again and again:
pairs already linked are skipped, and nothing is replaced when content would be lost.

The full and authoritative documentation is the help page - when this file and the help page differ, the help page wins:

```
node bash/hardlink/hardlink.ts --help
```

## Make sure the script is in the project

Source: https://github.com/stopsopa/stopsopa.github.io/blob/master/bash/hardlink/hardlink.ts

It is a single file using only node built-in modules - no `npm install`, nothing else to download.
Before the first use check if `bash/hardlink/hardlink.ts` exists in the project, download it only when it is missing
(never overwrite an existing copy silently - it might be modified locally, ask first):

```
if [ -f bash/hardlink/hardlink.ts ]; then
  echo "bash/hardlink/hardlink.ts already exists"
else
  mkdir -p bash/hardlink
  curl -fsSL "https://raw.githubusercontent.com/stopsopa/stopsopa.github.io/master/bash/hardlink/hardlink.ts" -o bash/hardlink/hardlink.ts
fi

node bash/hardlink/hardlink.ts --help
```

- wget instead of curl: `wget -q "https://raw.githubusercontent.com/stopsopa/stopsopa.github.io/master/bash/hardlink/hardlink.ts" -O bash/hardlink/hardlink.ts`
- update to the newest version: the same curl without the `if` (overwrites the local copy)
- other directory than `bash/` is fine, the script doesn't depend on its location - then use that path in all
  commands below
- node has to run TypeScript directly (type stripping: node 22.18+ / 23.6+, older 22.x with
  `--experimental-strip-types`). When `node bash/hardlink/hardlink.ts --help` fails with a syntax error, node is too old
- commit the downloaded file to the project, so the project doesn't depend on the network
- no node at all: `bash/hardlink/hardlink.sh` (next to the .ts file in the same repository, download it the same way) is
  a pure bash port (bash 3.2+, so also /bin/bash on macOS) with the same config format, options and messages.
  Call it with `/bin/bash bash/hardlink/hardlink.sh ...` instead of `node bash/hardlink/hardlink.ts ...` in all commands below

## Arrows

| pair      | link             | A can be                                     |
| --------- | ---------------- | -------------------------------------------- |
| `A -> B`  | hardlink         | file only, A and B on the same filesystem    |
| `A ~> B`  | relative symlink | file, or directory when path A ends with `/` |
| `A ~~> B` | absolute symlink | file, or directory when path A ends with `/` |

- path A of a directory has to end with `/`, path A of a file can't
- hardlink to a directory is not possible - use `~>` or `~~>`
- relative symlink: path to A relative to the directory of B

## Usage

```
node bash/hardlink/hardlink.ts --template                     # create ./hardlink.md with example config
node bash/hardlink/hardlink.ts --template path/to/config.md   # the same under given path (never overwrites)

node bash/hardlink/hardlink.ts ./config.md                    # link everything from the config
node bash/hardlink/hardlink.ts ./config.md --pwd              # paths relative to current working directory
node bash/hardlink/hardlink.ts ./config.md --pwd /base/dir    # paths relative to given directory
node bash/hardlink/hardlink.ts ./config.md --gitignore ./.gitignore   # also make sure every path B is git ignored
node bash/hardlink/hardlink.ts ./config.md --unlink           # turn hardlinked B back into independent copies
```

| option               | effect                                                                                           |
| -------------------- | ------------------------------------------------------------------------------------------------ |
| (none)               | paths are resolved relative to the directory of the config file                                  |
| `--pwd`              | resolve relative to current working directory                                                    |
| `--pwd <path>`       | resolve relative to `<path>` (also `--pwd=<path>`)                                               |
| `--gitignore <path>` | add every path B to that gitignore (file has to exist), also `--gitignore=<path>`                |
| `--unlink`           | only `->` pairs: B becomes independent copy of A. Symlink pairs skipped. Not with `--gitignore`  |
| `--template [path]`  | create example config and exit. Not with config file nor other options                           |
| `--help`, `-h`       | help page                                                                                        |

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

- one pair per line, spaces around the arrow are required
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

| state of B                                                  | `->`              | `~>` / `~~>`                    |
| ----------------------------------------------------------- | ----------------- | ------------------------------- |
| doesn't exist                                               | created (+ dirs)  | created (+ dirs)                |
| already linked as expected                                  | skipped           | skipped                         |
| file with the same content as A                             | replaced          | replaced (file pairs only)      |
| symlink to A in other form (relative vs absolute)           | replaced          | replaced                        |
| file with different content                                 | error             | error                           |
| symlink pointing elsewhere / broken symlink                 | error             | error                           |
| real directory                                              | error             | error (remove it manually)      |
| on other filesystem than A                                  | error             | fine                            |

Also an error: the same path B used by two pairs with different path A or different arrow.

So to switch the kind of link just change the arrow in the config and run again.
When the content differs, the operator has to decide which version stays (make B equal to A or remove B) and run again.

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

## Working on the script itself

- there are two implementations which have to stay in sync: `bash/hardlink/hardlink.ts` and its pure bash port
  `bash/hardlink/hardlink.sh`. Every change of logic, option or message goes to both
- one test suite for both, env var `CALL` (required, absolute path to the script) decides which one is tested.
  Run both and extend them after every change (single test: the same with `tests/001/test.sh` at the end):

  ```
  CALL="node $(pwd)/bash/hardlink/hardlink.ts" /bin/bash bash/hardlink/tests/test.sh
  CALL="/bin/bash $(pwd)/bash/hardlink/hardlink.sh" /bin/bash bash/hardlink/tests/test.sh
  ```
- plan and history of decisions: `bash/hardlink/tests/PLAN.md`
- help text lives in `showHelp()` and is the documentation - keep it (and this file) in sync with the logic
- logic is exported (`run`, `parseArgs`, `parseConfigFile`, `updateGitignore`, ...) and throws `HardlinkError`,
  only the entry point at the bottom calls `process.exit()`
