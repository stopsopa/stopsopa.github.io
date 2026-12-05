# linkrepo - design notes

Notes for future work (human or AI) on `ai linkrepo`. Details of the linking itself (steps, modes, exit codes)
are in the top comment of `linkrepo.sh` - not repeated here. Keep this file updated when the design changes.

Paths are relative to the project root.

## Purpose

`ai linkrepo` links other repositories from `WORKSPACE_DIR` as symlinks in `./__linked` of the current project.
Reason: to show AI agent working in one repository things from other projects (enrich the context of conversation).

## Files (all in pages/ai/xx/linkrepo/)

| file                                           | role                                                                                                |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `linkrepo.sh`                                  | main script, registered in `pages/ai/xx.ts` as command `linkrepo`                                   |
| `linkrepo_find.sh`                             | default list of directories to choose from (`WORKSPACE_DIR_LIST`)                                   |
| `linkrepo_ide_patch.sh`                        | optional step before the picker: IDE detector + dispatcher                                          |
| `linkrepo_ide_patch/[ide].patch.sh`            | patch for one IDE, name of the file = name of detected IDE (forks of vscode are mapped to `vscode`) |
| `linkrepo_ide_patch/vscode.patch.sh`           | patch for vscode: `.vscode/settings.json` of current directory                                      |
| `linkrepo_ide_patch/vscode.patch.rules.json`   | what `vscode.patch.sh` adds to settings.json (rules for `jsonInPlace.ts`)                           |
| `linkrepo_ide_patch/add_to_gitignore.sh`       | shared step of all IDE patches: `__linked` ignored by git                                           |
| `bash/node/json/jsonInPlace.ts` (project root) | universal tool: adds keys / elements to json in place, keeps comments                               |
| `env/`                                         | dumps of env vars (vscode terminal, iTerm, diff) used to design detection                           |
| `linkrepo.md`                                  | this file                                                                                           |

`pages/ai/xx.ts` is not used directly, it is behind alias `ai='xx --config ".../pages/ai/xx.ts"'`,
so scripts run in the directory where `ai` was typed. Scripts find each other through own location (`_DIR`),
never through the current directory. "Current directory" below = project where `ai linkrepo` was called.

## Flow

```
ai linkrepo
  linkrepo.sh
    linkrepo_ide_patch.sh exists?                (picker mode only, not: restore / stdin)
      no  -> continue
      yes -> run it, wait until it exits, ignore its exit code
               IDE not recognised           -> blue message for 2 sec (no interaction)
               IDE recognised, script found -> /bin/bash linkrepo_ide_patch/[ide].patch.sh
               IDE recognised, no script    -> name of IDE + path of expected script, waits for any key
    picker, links, __linked.json ...             (always, whatever happened above)
```

## Optional step: presence of linkrepo_ide_patch.sh is the switch

- exists next to `linkrepo.sh`: executed just before the picker with the terminal attached (it can ask questions),
  `linkrepo.sh` waits until it exits and then continues. Its exit code is ignored.
- missing (renamed, moved, deleted): silently skipped, flow continues like nothing happened.
  This is the way to switch whole IDE patching off (e.g. `linkrepo_ide_pat[simplest].sh` is such parked copy).

## Problem solved by IDE patching

`./__linked` contains whole other repositories. IDE treats them as part of the project:
indexing, file watchers, search, git - heavy on cpu / memory and it pollutes search results.

Goal: IDE ignores `./__linked` for anything heavy, but the directory stays
**visible and explorable in the file explorer** (left panel).

## IDE detection (linkrepo_ide_patch.sh)

Rule of the owner: **only env vars** injected by IDE to its builtin terminal, no sniffing in files / processes.
Consequence: works only when `ai linkrepo` is called from the terminal built in the IDE.
Called from iTerm = "not recognised", even when the project is opened in vscode at the same time (accepted).

First match wins:

| env                                      | detected as                                            |
| ---------------------------------------- | ------------------------------------------------------ |
| `LINKREPO_IDE=[name]`                    | `[name]` - manual override (testing, not detected IDE) |
| `TERMINAL_EMULATOR=JetBrains-JediTerm`   | `jetbrains`                                            |
| `ZED_TERM` defined or `TERM_PROGRAM=zed` | `zed`                                                  |
| `TERM_PROGRAM=vscode`                    | `vscode` or its fork, see below                        |
| nothing of above                         | not recognised                                         |

Forks of vscode set `TERM_PROGRAM=vscode` too. They are told apart by `__CFBundleIdentifier` (macOS only, lowercased):
`com.microsoft.vscode*` -> `vscode`, `*cursor*` / `com.todesktop.230313mzl4w4u92` / env `CURSOR_TRACE_ID` -> `cursor`,
`*windsurf*` -> `windsurf`, `*antigravity*` -> `antigravity`, `*vscodium*` -> `vscodium`,
anything else or not defined (linux, remote) -> `vscode`.

Verified on real env: only vscode (`TERM_PROGRAM=vscode`, `__CFBundleIdentifier=com.microsoft.VSCode`, see `env/`).
The rest comes from documentation / knowledge - correct it when it fails.

Forks read `.vscode/settings.json` too ("basically this is vscode after all"), so a fork doesn't get own file:
the detector maps its name to `vscode.patch.sh` (`case` setting `PATCH_NAME` in `linkrepo_ide_patch.sh`).
Done for: `antigravity`. Other forks (cursor, windsurf, vscodium) are not mapped yet, so they end in "no script"
branch - to enable one add its name to that `case`.

New IDE: add detection rule (if needed) and create `linkrepo_ide_patch/[name].patch.sh`.
It is executed with `/bin/bash`, cwd = current directory, terminal attached.

## Shared step of every IDE patch: add_to_gitignore.sh

Every `linkrepo_ide_patch/[ide].patch.sh` calls `/bin/bash "${_DIR}/add_to_gitignore.sh"` at its beginning
(new patch script has to do the same). Its exit code doesn't stop the patch.
Consequence of this placement: IDE not recognised / no script = `.gitignore` is not checked.

- no `.git` in current directory: skipped (gray line)
- `git check-ignore __linked/x` says ignored (any place: `.gitignore`, `.git/info/exclude`, global excludes;
  any spelling: `__linked`, `/__linked/` ...): gray line, no questions
- not ignored: question `[y/N]`, y = line `/__linked/` appended to `./.gitignore` (created if missing)
- only the directory is ignored. `__linked.json` is not touched on purpose - it can be committed.

## vscode patch (linkrepo_ide_patch/vscode.patch.sh)

Target: `.vscode/settings.json` of current directory (workspace settings).

| setting                            | added                          | effect                                              |
| ---------------------------------- | ------------------------------ | --------------------------------------------------- |
| `search.exclude`                   | `"**/__linked": true`          | search and quick open (Cmd+P) don't go there        |
| `files.watcherExclude`             | `"**/__linked/**": true`       | no file watchers                                    |
| `git.repositoryScanIgnoredFolders` | `["node_modules", "__linked"]` | linked repositories don't show up in Source Control |

`files.exclude` is NOT used on purpose - it would hide the directory in explorer.

Not covered by settings.json: TypeScript / JavaScript language server. It reads what `tsconfig.json` / `jsconfig.json`
includes - when the project config includes everything (`**/*`), add `__linked` to its `exclude` by hand.

Steps:

0. `add_to_gitignore.sh` (see above)
1. `jsonInPlace.ts check .vscode/settings.json vscode.patch.rules.json` - what is missing
2. nothing missing: one gray line, **no questions** (important: this step runs on every `ai linkrepo`)
3. something missing: list of what will be added (or that the file will be created) + ONE question `[y/N]`
4. error (file can't be parsed, key exists with unexpected type): message + rules to add by hand, waits for any key,
   file not modified

### Editing settings.json: bash/node/json/jsonInPlace.ts + vscode.patch.rules.json

`settings.json` is json **with comments** and comments + formatting have to survive, so `JSON.parse` + `JSON.stringify`
is out. Decision of the owner: **no library** (`jsonc-parser` was considered and rejected), own small node script instead.
It started as `linkrepo_ide_patch/vscode.patch.settings.ts` with hardcoded rules, then it was made universal
(rules given as json: "make sure this key / element exists at this path") and moved to `bash/node/json/jsonInPlace.ts`
to be reused for other things. Format of rules and examples: top comment of that file.
What vscode needs is in `vscode.patch.rules.json`: to change / add a setting edit only that file.
The tool only adds, it can't modify or remove.

How it works: own minimal jsonc parser (comments, trailing commas) finds only positions of things, then missing pieces
are inserted to the text at these positions. Nothing existing is rewritten or removed.

- file doesn't exist / is empty: created (with `.vscode` directory) as plain json
- key missing: added at the end of the root object
- key exists: only missing element is added at the end of that object / array.
  Other spelling counts as present (`aliases` in the rules): `__linked`, `__linked/`, `/__linked/`, `**/__linked/**` ...
  Present but not `true`: left alone + warning
- `git.repositoryScanIgnoredFolders` missing: created as `["node_modules", "__linked"]` (`create` in the rule),
  because defining it replaces default of vscode (`["node_modules"]`)
- comma is added right after the last element, so comment at the end of that line stays in place
- before writing the result is parsed again and checked, wrong = nothing written

Test it on a copy (exit codes in top comment of the tool):
`NODE_OPTIONS= node bash/node/json/jsonInPlace.ts check|write path/to/settings.json pages/ai/xx/linkrepo/linkrepo_ide_patch/vscode.patch.rules.json`

## Rule for every question: Enter = do nothing and continue

Desired behaviour (decision of the owner) for all scripts in `linkrepo_ide_patch/` and all future scripts like these:

- every decision is presented as yes / no question with **no as default**: `apply? [y/N]`
- only explicit `y` / `Y` does the presented action
- Enter alone (and anything else) = the action is NOT done, nothing is modified, and **the flow continues**:
  next step of the same script, next script, and finally the picker of `linkrepo.sh`. Rejecting never stops `ai linkrepo`.
- so "Enter, Enter, Enter" through all questions is always safe: nothing is changed and the picker shows up
- nothing to do (already in place) = no question at all, one gray line

How it is achieved now: script of rejected step exits with 1, but callers ignore that exit code
(`vscode.patch.sh` ignores `add_to_gitignore.sh`, `linkrepo.sh` ignores `linkrepo_ide_patch.sh`).
New script has to keep both sides: default no in its own questions and not stopping when a step it calls was rejected.

"Press any key to continue" (no script for detected IDE, error) is not a decision - it only makes sure the message was seen.

## Status

- [x] hook in `linkrepo.sh` (presence of the file = switch)
- [x] IDE detection by env vars + dispatcher
- [x] vscode patch
- [x] antigravity (mapped to `vscode.patch.sh` in the detector)
- [ ] scripts for other IDEs (cursor, windsurf, vscodium, jetbrains, zed)
- [x] `__linked` added to `.gitignore` (`add_to_gitignore.sh`)
- [x] json tool made universal: `bash/node/json/jsonInPlace.ts`
- [ ] automated tests of `bash/node/json/jsonInPlace.ts` (so far tested by hand on copies)
