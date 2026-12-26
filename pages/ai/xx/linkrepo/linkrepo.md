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
| `linkrepo_gitignore_patch.sh`                  | optional step before the picker: `__linked` ignored by git                                          |
| `linkrepo_vite_patch.sh`                       | optional step before the picker (after gitignore): vite config, `server.watch.ignored`              |
| `linkrepo_vite_patch.ts`                       | tool of `linkrepo_vite_patch.sh`: finds what is missing in vite config and adds it in place         |
| `bash/node/json/jsonInPlace.ts` (project root) | universal tool: adds keys / elements to json in place, keeps comments                               |
| `linkrepo.md`                                  | this file                                                                                           |

`pages/ai/xx.ts` is not used directly, it is behind alias `ai='xx --config ".../pages/ai/xx.ts"'`,
so scripts run in the directory where `ai` was typed. Scripts find each other through own location (`_DIR`),
never through the current directory. "Current directory" below = project where `ai linkrepo` was called.

## Flow

```
ai linkrepo
  linkrepo.sh
    linkrepo_gitignore_patch.sh exists?          (picker mode only, not: restore / stdin)
      no  -> continue
      yes -> run it, wait until it exits, ignore its exit code
               no .git here, or ignored already  -> gray line (no interaction)
               not ignored                       -> question, no = default
    linkrepo_vite_patch.sh exists?               (picker mode only)
      no  -> continue
      yes -> run it, wait until it exits, ignore its exit code
               no vite.config.* (find, with subdirs)  -> gray line (no interaction)
               nothing missing                       -> gray line (no interaction)
               something missing                     -> what was found + what will be added, question, no = default
               shape of config not supported         -> message + what to add by hand, waits for any key
    picker, links, __linked.json ...             (always, whatever happened above)
    status.sh --check                            (all modes, at the end)
      all CORRECT -> gray line
      not         -> picker mode: menu "ai status", restore / stdin: only prints what is wrong
```

## Optional steps: presence of the file is the switch

- `linkrepo_gitignore_patch.sh` / `linkrepo_vite_patch.sh` exists next to `linkrepo.sh`: executed just before the picker
  with the terminal attached (it can ask questions), `linkrepo.sh` waits until it exits and then continues.
  Its exit code is ignored.
- missing (renamed, moved, deleted): silently skipped, flow continues like nothing happened.

The same check is also a position of `ai status`: `pages/ai/xx/status/scripts/vite_watch.sh` (uses this tool, one question for all configs).

## vscode settings: not here, in "ai status"

`.vscode/settings.json` ignoring `__linked` (search, watchers, git scan) is checked and fixed by
`pages/ai/xx/status/scripts/vscode_settings.sh`, position of the menu `ai status`. `ai linkrepo` doesn't touch it
and there is no detection of IDE. But it runs the check of `ai status` at the end and opens its menu when something is not `CORRECT`.

## gitignore (linkrepo_gitignore_patch.sh)

- no `.git` in current directory: skipped (gray line)
- `git check-ignore __linked/x` says ignored (any place: `.gitignore`, `.git/info/exclude`, global excludes;
  any spelling: `__linked`, `/__linked/` ...): gray line, no questions
- ignored but something from it is tracked (committed before the rule existed): yellow warning, nothing is changed here.
  `ai status` (`vscode_settings.sh`) offers to untrack it
- not ignored: question `[y/N]`, y = line `/__linked/` appended to `./.gitignore` (created if missing)
- only the directory is ignored. `__linked.json` is not touched on purpose - it can be committed.

## vite patch (linkrepo_vite_patch.sh + linkrepo_vite_patch.ts)

Called by `linkrepo.sh` right after `linkrepo_gitignore_patch.sh`. The same switch: presence of the file.

Problem: watcher of vite dev server follows symlinks, `./__linked` links whole repositories (which link further ones):
node at 140% of cpu, gigabytes of memory, every request waiting hundreds of ms. Target in vite config:

```ts
server: {
  watch: {
    ignored: ['**/__linked/**', '**/build/**', '**/cdn/**'],
  },
},
```

`build/` and `cdn/` are products of the build - decision of the owner to have all three always.
The list is in `REQUIRED` at the top of `linkrepo_vite_patch.ts` (also in messages of the `.sh` and in docs).

- detection: only name of the file, `find` in current directory **and all subdirectories** (monorepo):
  `vite.config.js`, `.mjs`, `.ts`, `.cjs`, `.mts`, `.cts`. Never entered: `node_modules`, `.git`, `.venv`, `__linked`
  (configs of linked repositories are not ours to patch). Every config found is checked, each has own question.
  Not covered: `vitest.config.*`, config with other name given with `vite --config`.
- presented before the question: file found, how it was detected, names looked for, state of `server`,
  `server.watch`, `server.watch.ignored` (found at line / not found, elements), what is missing, text to add and line
- the first missing level is added with everything below it (as first property of its parent),
  for existing array only missing elements are appended. Exactly the same string literal = present.
- the config is code, so (like `jsonInPlace.ts`: no library) own scanner: comments / strings / regex are masked,
  then positions are found and text is inserted. Nothing existing is rewritten.
- supported shapes of config: `defineConfig({})`, `defineConfig(() => ({}))`, `defineConfig(() => { return {} })`,
  `export default {}`, `module.exports = {}`, and config in a variable (`const config = {}` + `defineConfig(config)` /
  `export default config` / `module.exports = config`). Anything not literal on the way (`server: variable`, `watch: null`,
  `ignored` not an array, `mergeConfig(...)`) = error with rules to add by hand, nothing is guessed.
- before writing the result is analysed again, still something missing = nothing written

Test it on a copy (exit codes in top comment of the tool):
`NODE_OPTIONS= node pages/ai/xx/linkrepo/linkrepo_vite_patch.ts check|write path/to/copy/vite.config.ts`

## Rule for every question: Enter = do nothing and continue

Desired behaviour (decision of the owner) for all `linkrepo_*_patch.sh` and all future scripts like these:

- every decision is presented as yes / no question with **no as default**: `apply? [y/N]`
- only explicit `y` / `Y` does the presented action
- Enter alone (and anything else) = the action is NOT done, nothing is modified, and **the flow continues**:
  next step of the same script, next script, and finally the picker of `linkrepo.sh`. Rejecting never stops `ai linkrepo`.
- so "Enter, Enter, Enter" through all questions is always safe: nothing is changed and the picker shows up
- nothing to do (already in place) = no question at all, one gray line

How it is achieved now: script of rejected step exits with 1, but callers ignore that exit code
(`linkrepo.sh` ignores `linkrepo_gitignore_patch.sh` and `linkrepo_vite_patch.sh`).
New script has to keep both sides: default no in its own questions and not stopping when a step it calls was rejected.

"Press any key to continue" (error) is not a decision - it only makes sure the message was seen.

## Status

- [x] hook in `linkrepo.sh` (presence of the file = switch)
- [x] `__linked` added to `.gitignore` (`linkrepo_gitignore_patch.sh`)
- [x] json tool made universal: `bash/node/json/jsonInPlace.ts`
- [ ] automated tests of `bash/node/json/jsonInPlace.ts` (so far tested by hand on copies)
- [x] vite patch: `server.watch.ignored` (`linkrepo_vite_patch.sh`)
- [ ] automated tests of `linkrepo_vite_patch.ts`
