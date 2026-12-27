# Change of the content of a snippet -> md files of projects

Status: **implemented** (matcher: `matcher/src/propagate.rs`, `matcher/src/journal.rs`, `matcher/src/crud.rs`
"update"; tests: `matcher/tests/012`; shell: `cli/matcher.sh`; express: `express/snippet/put.ts`,
`express/lib/envCheck.ts`; UI: `ui/SnippetEditor.tsx`, `ui/SnippetPropagate.tsx`). Differences between this design
and the code are listed at the end ("Implementation notes"). Context: [CONTEXT.md](CONTEXT.md), [matcher/MATCHER.md](matcher/MATCHER.md),
[express/ENDPOINTS.md](express/ENDPOINTS.md), [ui/UI.md](ui/UI.md).

A snippet saved with a changed body leaves every md file which contains it out of sync (flag "not in sync" in the
UI, cmd `snippets` of matcher). The save of a snippet updates those md files itself, and leaves a report which can
finish the job later for the md files it could not update.

# 1. Overview

When a snippet is saved with a changed body through matcher (cmd `update`, `PUT /agents_md/snippet`), the matcher
process:

1. goes over all projects it keeps in memory - the same iteration as the rename of a snippet
   (`rename_snippet()` of `matcher/src/projects.rs`)
2. finds every md file of every project which lists the snippet in its `snippets`
3. replaces the content of the snippet in each of those md files with the new content
4. writes a report: a directory with a runnable script which checks / repeats the update for every md file

The old body is known to matcher at the moment of the save (state in memory), nothing comes from the browser.

- only when the body really changed. Change of the description / tags / path alone: nothing to update, saved as
  today.
- nothing lists the snippet: saved as today, no report.
- only md files which **list** the snippet. An md file where the snippet only matches (not in `snippets` - `extra`
  of cmd `projects`) is never touched and is not in the report.
- move + change of the body in one `PUT`: rename in projects first (as today), then the update with the new path.
  The name of the report: the new path.
- more than one occurrence of the snippet in one md file: not handled here. The position matcher reports is
  replaced. Duplicates are a matter of the md file being in sync, reviewed there.

# 2. Report: one directory per save

In `AGENTS_MD_STORAGE/reports` (point 10) every such save creates one directory,
`[yyyy-mm-dd_hh-mm-ss]_[snippet_name]/`:

```
reports/
  journal.json                          (point 11)
  2026-12-13_10-15-02_css__nesting/
    update.sh
    old.md
    new.md
    diffs/
      github.com:a__b.git__AGENTS.md.diff
```

| file        | content                                                                             |
| ----------- | ----------------------------------------------------------------------------------- |
| `update.sh` | runnable script: checks / updates every md file which lists the snippet (point 6)   |
| `old.md`    | body of the snippet before the save - what to look for                              |
| `new.md`    | body of the snippet after the save - what to put instead                            |
| `diffs/`    | `[project]__[md_file].diff` - what was replaced in an md file, one file per replace |

- name of the directory: local time (as `created` of snippets, `clock.rs`) + the path of the snippet with `/` ->
  `__` and without `.md`: `css/nesting.md` -> `2026-12-13_10-15-02_css__nesting/`
- `old.md` / `new.md` hold the body only, without the metadata section - the body is what is in md files
- reports are kept: one directory per save, nothing cleans `AGENTS_MD_STORAGE/reports`

## Reports are snapshots, replayed in order

`new.md` is frozen at the moment of the save. Snippets are always changed through this mechanism, so for
a repository which was not cloned here at the time (or was not updated for a while) running the reports one after
another brings its `AGENTS.md` / `CLAUDE.md` to the latest state step by step: the `new.md` of one report is the
`old.md` of the next report of that snippet. An old report putting an older version of the snippet to an md file is
expected - `new.md` is never compared with the library.

The names of the directories start with the time, so the alphabetical order is the order of creation:

```bash
for REPORT in /abs/reports/*/update.sh; do /bin/bash "${REPORT}" --force; done
```

A report which was already applied answers `already updated`, one whose time has passed for that md file (it has
a later version already) answers `not found` - nothing is broken by replaying too much.

# 3. When an md file is updated

Checks for one md file, in this order:

1. the md file exists and can be written
2. its project is in sync (below)
3. it already has the new body -> nothing to do
4. the old body is found with at least `similarity_threshold_percentage` -> replaced

| state of the md file                                                | result        | real run    | exit code of `cli/matcher.sh` | printed                                      |
| ------------------------------------------------------------------- | ------------- | ----------- | ----------------------------- | -------------------------------------------- |
| old body found, exact (`100`)                                       | `replaced`    | replaced    | `0`                           | green, path, diff                            |
| old body found, similar: `similarity_threshold_percentage` ... `99` | `replaced`    | replaced    | `0`                           | the same + "was not exact: N%" (yellow)      |
| new body already there (exact)                                      | `already`     | not touched | `0`                           | green "already updated", path                |
| old body below the threshold / no position                          | `not_found`   | not touched | `1`                           | red, path, the best similarity found         |
| project of the md file is `"in_sync": false`                        | `not_in_sync` | not touched | `1`                           | red, path, `missing` / `extra` / `conflicts` |
| md file / directory of the project doesn't exist, no access         | `error`       | not touched | `1`                           | red, path, the reason                        |

## Found: `similarity_threshold_percentage`

The snippet is replaced whenever matcher finds a position for the old body and its similarity is at least
`similarity_threshold_percentage` of `config.json` - the same rule which makes a snippet "matching" an md file
everywhere else in the tool. The value is read from the config on every run (dry run and the real one).

## The diff is always shown

- every answer about an md file has `similarity`, lines of the match (`start`, `end`) and **`diff`**: what is / would
  be replaced with what - in the dry run and in the real run. The replaced range is one block, so it is a plain
  unified diff of that block (`@@ -12,7 +12,9 @@`, lines of the md file with `-`, lines of the new body with `+`).
  The same text is used by the terminal and by the UI.
- a match which is not exact replaces also the lines somebody changed inside of the snippet in that md file. They
  are in the diff (the `-` lines are the text of the md file, not of `old.md`), and the diff of every replace is
  written to `diffs/[project]__[md_file].diff` of the report - the replaced text is never lost, also when that md
  file had changes which were not committed.

## Only projects which are in sync are touched

The change is applied only to projects with **`"in_sync": true`** - exactly the check of cmd `projects`
(`GET /agents_md/project/list?sync=1`, `Projects::status()` of `matcher/src/projects.rs`):

```json
{
  "name": "github.com:stopsopa__play-app.git",
  "in_sync": true,
  "sync": [
    {
      "md_file": "AGENTS.md",
      "exists": true,
      "in_sync": true,
      "missing": [],
      "extra": [],
      "conflicts": [],
      "error": null
    }
  ]
}
```

A project is in sync when every md file of it exists, every listed snippet is matching its md file
(`similarity_threshold_percentage`), there is no matching snippet which is not listed (`extra`) and no snippets
overlapping each other (`conflicts`). Only then it is known where every snippet is and that the replaced range
belongs to this snippet and to nothing else.

**Nothing is run on a project with `"in_sync": false`**: none of its md files is touched, result `not_in_sync` for
each of them, with `missing` / `extra` / `conflicts` of the project in the answer and in the output of `update.sh`.
Bring the project to sync first (fix the md file or the `snippets` list), then run `update.sh` again.

In sync with the library as it was **before** the change. After the save the library has the new body, and an md
file which was not updated yet is measured against it - a big change makes the snippet `missing` there, although
nothing is wrong with the file. So:

- on save (dry run and the real one): the check is done before the new body gets to the memory of matcher
- later (`update.sh`): the same check, but for this one snippet the body of `old.md` is used where the md file
  still has the old one. That is why the command names the snippet: `--snippet css/nesting.md`.

# 4. `update_from_snippet`

Cmd of matcher which updates **one md file of one project**. Called through `cli/matcher.sh`, used by `update.sh`.

```bash
# what would be done + the diff, nothing is written
/bin/bash /abs/pages/ai/xx/agents_md/cli/matcher.sh update_from_snippet \
  --snippet css/nesting.md --project github.com:stopsopa__play-app.git --md_file AGENTS.md --old old.md --new new.md --dryrun

# the same without --dryrun: the md file is updated
/bin/bash /abs/pages/ai/xx/agents_md/cli/matcher.sh update_from_snippet \
  --snippet css/nesting.md --project github.com:stopsopa__play-app.git --md_file AGENTS.md --old old.md --new new.md
```

| argument    | meaning                                                                                     |
| ----------- | ------------------------------------------------------------------------------------------- |
| `--snippet` | path of the snippet in the library                                                          |
| `--project` | name of the project = name of its json file in `AGENTS_MD_STORAGE/projects` without `.json` |
| `--md_file` | md file of that project, exactly as in `md_files` of its json file (`AGENTS.md`)            |
| `--old`     | file with the body to look for (`old.md` of the report)                                     |
| `--new`     | file with the body to put instead (`new.md` of the report)                                  |
| `--dryrun`  | all the checks, the answer says what would happen, nothing is written                       |

- one execution = one project and one md file of it. The target is named the way the json file of the project
  names it, it is not a path on the disk. The call fails (`error`, exit code `1`, nothing touched) when:
  - `--project` or `--md_file` is not given
  - there is no such project: no `[AGENTS_MD_STORAGE]/projects/github.com:stopsopa__play-app.git.json`
    (or the file is not a valid project)
  - the project has no such md file in its `md_files`
  - that md file doesn't list the snippet (`--snippet`) in its `snippets`
- where the md file is on the disk is taken from the project (`project_dir` + `md_file`, relative to
  `AGENTS_MD_WORKDIR`) at the moment of the call. So a report has no path of a project in it: it works also after
  the repository was moved. And nothing outside of the registered projects can be touched by this command.
- `cli/matcher.sh`, for every cmd: `--key value` is the same as `key=value`, `--key` alone (followed by nothing or
  by another `--key`) is `key=true`. Both forms can be mixed.
- relative `--old` / `--new` are relative to pwd of the caller: `cli/matcher.sh` turns them into absolute ones
  before the request is sent (the matcher process has its own working directory).
- answer of matcher: one line of json (as every cmd): `result` (table of point 3, with `"dryrun": true` it says what
  would happen), `similarity`, `start`, `end`, `diff`. For this cmd `cli/matcher.sh` prints it for a human: one
  coloured line with the result and then the diff as text. Raw json: `--json`.
- exit code of `cli/matcher.sh` for this cmd (for every other cmd it is `0` for every answer of matcher):

  | exit code | when                                                                                                                                               |
  | --------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
  | `0`       | `replaced` - the md file was changed by this run: new body put in / `--remove`: snippet removed (`--dryrun`: it would be, nothing wrong was found) |
  | `0`       | `already` - nothing to do: the md file already has the new body / `--remove`: the snippet is not in that md file at all                            |
  | `1`       | directory of the project doesn't exist (repository not cloned here) / another repository is in it                                                  |
  | `1`       | md file doesn't exist, can't be read or can't be written, writing failed                                                                           |
  | `1`       | project / md file not registered, project not in sync, snippet not found (update mode only)                                                        |
  | `1`       | wrong request, no answer from matcher, anything else                                                                                               |

  Only these two results give `0`, everything else is `1` - in update mode and with `--remove`, with and without
  `--dryrun`. `update.sh` of a report counts on it: its function `update` returns this exit code, the script counts
  calls which returned `0` (`SUCCEEDED` of `TOTAL`) and says "CAN BE REMOVED" only when all of them did in a run
  with `--force`. Code: the end of `cli/matcher.sh`.

# 5. Read only without the real run, idempotent with it

Two guarantees, covered by tests of matcher:

1. **the dry run only reads.** Md files are read and compared, nothing is written anywhere - no md file, no
   project json, nothing in the directory of the report (`diffs/` too), no temporary file next to an md file, no
   journal. "Can be written" is checked from the permissions, not by trying to write. Running it any number of
   times, at any moment, changes nothing on the disk.
2. **the real run is idempotent.** A call which finds the work done does nothing:
   - new body already in the md file -> `already`, the file is **not written at all** (not even with the same
     content: its modification time stays, editors and watchers see no change)
   - the second real run leaves every md file byte for byte as it was after the first one
   - never replaced twice, also when one body is a part of the other. Lines added at the end: after the replace
     the old body is still an exact part of the new one, so "old body found -> replace" would add those lines
     again on every run. Lines removed: the new body is a part of the old one, so "new body found -> already"
     would never replace. Both texts are looked for, found at overlapping lines: the longer one is what the md
     file has (longer = new -> `already`, longer = old -> replace).
   - `diffs/[project]__[md_file].diff` is written only by a call which really replaced something, a call answering
     `already` doesn't touch the diff of the earlier replace
   - md files which failed fail the same way again, nothing is half done: an md file is either replaced as
     a whole (temporary file + rename) or not touched. The rest of the file stays byte for byte the same (also the
     line endings and the last new line).

# 6. `update.sh`

A script to run, not a list of commands to copy. **Every** md file which lists the snippet has its line in it -
also the ones the save already updated: asked again they answer `already`, so the script is at the same time the
report of what was done and the way to finish the rest (repository cloned later, project brought to sync).

```bash
cd /abs/reports/2026-12-13_10-15-02_css__nesting

# checks everything, changes nothing: every md file with --dryrun
/bin/bash update.sh

# the same checks, and md files which can be updated are updated
/bin/bash update.sh --force
```

Without `--force` it runs all the checks of point 3 for every md file and prints one coloured line per md file,
with the diff where something would change:

```
already updated: /abs/a/b/AGENTS.md
would be updated (91%, lines 12-18): /abs/c/d/CLAUDE.md
@@ -12,7 +12,9 @@
-old line
+new line
not found (best match 40%, required 77%): /abs/e/f/AGENTS.md
not in sync (missing: style/react.md, conflicts: a.md + b.md): /abs/i/j/AGENTS.md
error: /abs/g/h/AGENTS.md - md file doesn't exist

dry run, nothing was changed. 1 to update, 1 already updated, 3 failed
to update:  /bin/bash update.sh --force
```

(`already updated` / `updated` green, `would be updated` yellow, the rest red - colours of the `bash-scripting`
skill. The lines are printed by `cli/matcher.sh`, `update.sh` only calls it and counts.)

With `--force`: the same sequence without `--dryrun` - `updated` instead of `would be updated`.

- safe to run again and again, in both modes (point 5): without `--force` it only reads, with `--force` the second
  run prints `already updated` for everything the first one did
- `--force` doesn't skip any check and doesn't lower the threshold: it only means "write"
- exit code: `0` when no md file failed, `1` when at least one is `not found` / `not in sync` / `error` - in both
  modes. A failed md file doesn't stop the script, the rest is still checked / updated.
- any other argument: error with the usage, nothing is run
- paths: `old.md` and `new.md` are relative to the directory of the report - the script starts with `cd` to its own
  directory, so it can be called from anywhere. One command copied out of it has to be run in that directory.
  Md files are not paths (`--project` + `--md_file`). `cli/matcher.sh` is always called by its **absolute path**
  (`MATCHER="/abs/.../pages/ai/xx/agents_md/cli/matcher.sh"`, written by matcher when the report is generated).
- no `cd` to directories of projects and no `git diff`: the diff is printed by the call itself (the same for
  a repository with not committed changes and for a directory which is not a git repository)
- no shebang, top comment with the purpose and usage, `_DIR`, `${VAR}`, `[[ ]]` (`bash-scripting` skill)

Shape of the generated file (matcher writes it, the list of md files is the only part which differs):

```bash
#
# Snippet css/nesting.md was changed 2026-12-13 10:15:02. This script checks / updates every md file which
# lists it. Next to it: old.md (body before the change), new.md (body after), diffs/ (what was replaced).
#
#   /bin/bash update.sh           # dry run: checks everything, changes nothing
#   /bin/bash update.sh --force   # updates md files which can be updated
#
# Safe to run many times. exit code: 0 - no md file failed, 1 - at least one not found / not in sync / error
#

# ... _DIR (Version A of the bash-scripting skill) ...

MATCHER="/abs/path/pages/ai/xx/agents_md/cli/matcher.sh"

DRYRUN="--dryrun"

if [[ "${1}" == "--force" ]]; then
  DRYRUN=""
elif [[ -n "${1}" ]]; then
  echo "${0} error: unknown argument >${1}<, allowed: --force" >&2

  exit 1
fi

cd "${_DIR}" || {
  echo "${0} error: can't cd to _DIR=>${_DIR}<" >&2

  exit 1
}

FAILED="0"

# one call = one md file of one project: update <project> <md file>
# ${DRYRUN} without quotes on purpose: empty = no argument at all
function update {
  /bin/bash "${MATCHER}" update_from_snippet --snippet "css/nesting.md" --project "${1}" --md_file "${2}" --old old.md --new new.md ${DRYRUN} || FAILED="1"
}

# updated by the save (100%): /abs/a/b/AGENTS.md
update "github.com:a__b.git" "AGENTS.md"

# not updated by the save, md file doesn't exist: /abs/c/d/CLAUDE.md
update "github.com:c__d.git" "CLAUDE.md"

# ... summary: dry run / what to run next ...

exit "${FAILED}"
```

# 7. Save in two steps: dry run, then the real run

`PUT /agents_md/snippet` (cmd `update` of matcher) gets `propagate`:

| `propagate` | what happens                                                                                          |
| ----------- | ----------------------------------------------------------------------------------------------------- |
| not given   | as today: only the snippet is saved                                                                   |
| `"dryrun"`  | nothing is written - not the snippet, not the md files, no report, no journal. Answer: the list below |
| `true`      | snippet saved, md files updated, directory of the report written. Answer: the list of what happened   |

1. the save of the form with a changed body first sends the **dry run**. The answer is the list of md files which
   list the snippet, for each: does the file exist, can it be written, is its project in sync, was the old body
   found (`similarity`), the `diff`, and which ones can't be updated now and are left for `update.sh`
   (e.g. the repository is not cloned here).
2. the UI shows that list. The second button ("Save and update N md files") sends the real run, the same list
   comes back with what really happened.

Between the two steps a file can change: the real run decides again from the current content of every md file,
the list it returns is the truth (the UI shows it, it doesn't assume the dry run).

The same shape of the answer for both steps:

```json
{
  "dryrun": false,
  "report": "/abs/reports/2026-12-13_10-15-02_css__nesting/update.sh",
  "md_files": [
    {
      "project": "github.com:a__b.git",
      "project_dir_abs": "/abs/a/b",
      "md_file": "AGENTS.md",
      "md_file_abs": "/abs/a/b/AGENTS.md",
      "exists": true,
      "writable": true,
      "result": "replaced",
      "similarity": 91,
      "start": 12,
      "end": 18,
      "diff": "@@ -12,7 +12,9 @@\n-old line\n+new line",
      "in_update_sh": false,
      "error": null
    }
  ],
  "errors": []
}
```

- `report`: `null` in the dry run
- `in_update_sh`: this md file was not updated, `update.sh` still has work to do for it
- `errors`: general problems (the directory of the report can't be written ...)

# 8. UI

Screen of the form of a snippet (`ui/SnippetEditor.tsx`), both steps of point 7: one row per md file -

- project, full path of the directory of the project and of the md file
- result: green `replaced` / `already`, orange `replaced` with similarity below 100, red `not_found` /
  `not_in_sync` / `error` with the reason
- "left for update.sh" where it applies
- the diff of the row, opened on click (`<MonacoDiff>` read only, or the text of `diff`)
- general errors above the list

After the real run, under the list: path of `update.sh` with a "Copy" button for `/bin/bash /abs/.../update.sh`,
and a link to the editor of each md file in the tab "Project".

# 9. Writing md files of other repositories and CONTEXT.md "resolve"

CONTEXT.md: "a file on the disk is never overwritten blindly", every save goes through the md5 sequence. Here the
matcher process writes md files nobody has loaded. It is the second allowed way of saving (to be added to
CONTEXT.md), under these conditions:

- matcher reads the md file and writes it in one step (no window like "loaded in the browser 10 minutes ago"),
  through a temporary file + rename
- only the matched range is replaced, the rest of the file is byte for byte the same
- what was replaced is kept: `diffs/` of the report
- every write is in the answer and in the report
- an editor of that md file opened in the UI (tab "Project") keeps the old md5, so its next save gets `409` and
  goes through the resolve - the existing protection covers it

# 10. Env vars: every `AGENTS_MD_*` is required

Rule for the whole tool: **every env var with the prefix `AGENTS_MD_` has to exist and has to make sense,
otherwise nothing starts** - not the server, not the matcher process, not the cli, and so not the UI (it has no
env vars of its own, it lives on the endpoints of the server).

| env var                            | has to be                                                                                                                                                                                                                                            |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `AGENTS_MD_WORKDIR`                | absolute path of an existing directory                                                                                                                                                                                                               |
| `AGENTS_MD_STORAGE`                | existing data directory (relative: from `AGENTS_MD_WORKDIR`) with fixed layout: `config.json` (existing, valid), `snippets/` (existing), `projects/` and `reports/` (created when missing; `reports/`: reports of changed snippets + `journal.json`) |
| `AGENTS_MD_MATCHER_SOCKET`         | path of the unix socket, its directory exists or can be created                                                                                                                                                                                      |
| `AGENTS_MD_MATCHER_LOCK`           | path of the lock file, the same                                                                                                                                                                                                                      |
| `AGENTS_MD_MATCHER_LOG`            | path of the log file, the same                                                                                                                                                                                                                       |
| `AGENTS_MD_MATCHER_KEEP_ALIVE_SEC` | positive integer                                                                                                                                                                                                                                     |

- `AGENTS_MD_STORAGE/reports` is new: where the reports and the journal are. Passed to the matcher process by all
  three starters: express (`express/lib/matcherClient.ts`), `matcher/request.sh`, `cli/matcher.sh`.
- no optional variables and no defaults (`AGENTS_MD_MATCHER_LOCK`, `AGENTS_MD_MATCHER_LOG`,
  `AGENTS_MD_MATCHER_KEEP_ALIVE_SEC`, `AGENTS_MD_STORAGE/projects`, `AGENTS_MD_WORKDIR` stop being optional)
- checked on start, all problems listed together:
  - the server: one check of all seven when `express/index.ts` (the router) is loaded - importing it is enough,
    `server.ts` doesn't start with a wrong one (instead of failing single requests with `500`)
  - matcher binary: the same list in `main.rs`
  - `cli/matcher.sh`, `matcher/request.sh`: `bash/require_non_empty_var.sh` for all seven before anything is sent
- one list of the variables with their rules in `CONTEXT.md`, the three checks follow it
- tests of matcher (`matcher/tests/*/test.sh`) export all seven (AGENTS_MD_STORAGE built by `matcher/tests/matcher_dir.sh`), tests of "optional variable not set" are removed

# 11. Journal: a save is never executed twice

The client of matcher sends a request again when no complete answer came (the process died after doing the work,
before answering - MATCHER.md "WARNING"). Without the journal the second delivery would see the body already
saved, have nothing to update and answer without the report.

- **where**: `[AGENTS_MD_STORAGE]/reports/journal.json`, one file next to the directories of the reports. On the disk,
  not in memory: the second delivery comes to a **new** process. Read from the disk by every real run. A file, not
  a directory, so the replay loop over `reports/*/update.sh` doesn't see it.
- **key: md5 of the content which is about to be saved** - of the path of the snippet + its new metadata + its new
  body, so the same request gives the same key and any other save gives another one
- **written only by the real run** (`"propagate": true`), **at its very beginning**: before the snippet is
  written, before any md file is touched. The dry run never writes to the journal and never reads it.
- an entry has two states, because at the beginning the answer is not known yet:

  ```json
  {
    "md5": "9e107d9d372bb6826bd81d3542a419d6",
    "snippet": "css/nesting.md",
    "started": "2026-12-13 10:15:02",
    "report_dir": "2026-12-13_10-15-02_css__nesting",
    "done": false,
    "answer": null
  }
  ```

  1. start of the real run: entry with `done: false` and the name of the directory of the report (decided here,
     once - also the time in it)
  2. end of the run: `done: true` + the whole answer (`report`, `md_files`, ...)

- a real run which finds its key in the journal:
  - `done: true` - **nothing is executed**, the stored answer is returned as it is: the UI gets the same list and
    the same path of the report as the lost answer had
  - `done: false` - the process died in the middle. The run is executed again **into the same directory of the
    report**: every step is idempotent (the snippet is written with the same content, md files which were already
    replaced answer `already` - point 5), so the result is the one the first run would give.
- **cleaning**: on every real run, just before its entry is written, entries whose `started` is more than an hour
  ago are removed from the journal. Nothing else removes entries.
- **only the latest entry of a snippet counts**: the key is the content, so change A -> B, back to A, and A -> B
  again within that hour is a third save with the key of the first one, and it must not be answered from the
  journal. A run looks only at the newest entry of its snippet: the same key - a repeated delivery (rules above),
  another key - a new save, executed, its entry added.
- only cmd `update` with `"propagate": true` uses the journal. `update_from_snippet` is idempotent by itself.

# 12. Delete of a snippet

The delete of a snippet works the same way as the change of its body - with "nothing" as the new body.
Code: `matcher/src/crud.rs` (`delete_dryrun()`, `delete_propagate()`), `matcher/src/propagate.rs` "Remove mode",
`express/snippet/delete.ts`, `ui/SnippetDelete.tsx`, tests: `matcher/tests/012`.

`DELETE /agents_md/snippet` (cmd `delete` of matcher) gets `propagate`, the same two steps as the save (point 7):

| `propagate` | what happens                                                                                            |
| ----------- | ------------------------------------------------------------------------------------------------------- |
| not given   | only the file of the snippet is removed, projects are not touched (as before)                           |
| `"dryrun"`  | nothing is written. Answer: `projects` which list the snippet + `md_files`: what would happen with each |
| `true`      | the real run below                                                                                      |

Real run, in this order:

1. journal entry (point 11, key: `"delete"` + path). The same delete delivered again (the snippet is gone, the
   entry is done): the stored answer, nothing is executed
2. directory of the report `[AGENTS_MD_STORAGE]/reports/[yyyy-mm-dd_hh-mm-ss]_[snippet]__deleted/` with `old.md` -
   the body which is removed (there is no `new.md`)
3. every md file which lists the snippet: the checks of point 3, then the lines of the snippet are removed
   (`diffs/` of the report keeps them). With the snippet goes one of the empty lines around it when it had them
   on both sides - no double empty line is left
4. `update.sh` of the report (point 6): the same script, its calls have `--remove` instead of `--new new.md`:
   `matcher.sh update_from_snippet --snippet ... --project ... --md_file ... --old old.md --remove [--dryrun]`.
   It removes the snippet later from md files which could not be cleaned now - repository not cloned on this
   machine, project not in sync ... Run it again when the project is there
5. the snippet is taken off `snippets` of every project (json files of `AGENTS_MD_STORAGE/projects`)
6. the file of the snippet is removed, journal entry done

Results of an md file are the ones of point 3 with another meaning: `replaced` = the lines were removed,
`already` = the body is not in the md file (best match below `similarity_threshold_percentage`) - nothing to
remove, so there is no `not_found`. `not_in_sync` / `error`: not touched, left for `update.sh`.

Because of step 5 `update_from_snippet` with `remove` doesn't require the md file to list the snippet, and its
check "project in sync" judges the deleted snippet by what the md file has: body there - a listed snippet of that
md file, body gone - no such snippet.

Nothing lists the snippet, or the snippet is invalid (no body to look for): no md file is touched, no report -
steps 5 and 6 only.

UI (`ui/SnippetDelete.tsx`): "delete" of a row of the tab "Snippets" opens a modal - it sends the dry run and shows
the projects which use the snippet (links to the tab "Project", each opened in another browser tab) and the list of
their md files (the one of point 8). "Refresh" sends the dry run again into the same modal, "Delete" sends the real
run and shows what happened + the report.

# Order of work

1. all `AGENTS_MD_*` env vars required and validated on start (point 10) - separate step, it touches every test
2. matcher: `update_from_snippet` (`dryrun`, `diff` in the answer) with tests: checks of point 3, guarantees of point 5
3. `cli/matcher.sh`: `--key value` / `--key`, relative paths, readable coloured output and exit code of
   `update_from_snippet`
4. matcher: `propagate` in cmd `update` built on the same function, journal (point 11), directory of the report
   (point 2, `update.sh` of point 6)
5. express: `propagate` and the answer passed through
6. UI: two steps of the save, list with diffs, path of the report
7. docs: MATCHER.md, ENDPOINTS.md, UI.md, CONTEXT.md (env vars, "resolve": the second allowed way of saving)

# Open questions

1. replay of reports (point 2) against "only projects in sync" (point 3): an md file which is several reports
   behind has more than one snippet in an old version. In sync is measured with the library of today (+ `old.md`
   for the one snippet of the report) - a snippet which changed a lot in a later report is `missing` there, the
   project is `"in_sync": false` and the replay stops at the first report, although the md file is exactly in the
   state that report expects.

# Implementation notes

Where the code differs from / adds to the points above:

- **`not_found` vs `not_in_sync`** (point 3): a snippet which is not found in an md file is by definition `missing`
  there, so with "in sync first" `not_found` could never be answered. The in sync check doesn't count the changed
  snippet missing in the md file of the request itself - that case is `not_found` (with the best similarity),
  everything else wrong with the project is `not_in_sync`.
- **exact lines**: "the new body is there" / "the old body is there exactly" compare whole lines, whitespace at the
  end of a line doesn't count.
- **dry run of the save** (point 7) answers also `threshold`, `body_changed` and `rename` (`null`, or
  `{"from", "to", "projects"}` when the snippet is going to be moved) - the UI announces the move above the list.
  No md file involved: the UI doesn't show the second step, it saves at once.
- **the directory of the report can't be created**: `500` before the snippet is saved, nothing is touched.
  Journal / `update.sh` which can't be written: the save goes on, the problem is in `errors` of the answer.
- **journal** (point 11): the key is md5 of `file`, `new_file`, `meta.description`, `meta.tags`, `body` of the
  request. Every real run (`"propagate": true`) has an entry, also one with nothing to update (`report_dir` `null`).
- **summary of `update.sh`** (point 6): the counts come from the first line printed by `cli/matcher.sh`
  ("already updated", "would be updated"), anything with exit code 1 is "failed".
- **server in CI** (point 10): with env var `CI` wrong `AGENTS_MD_*` variables don't stop `server.ts`, they are only
  printed - the directories of agents_md don't exist in the pipeline and the server is needed there for the tests
  of the rest of the site.
- **no diff in the terminal, files and a revert command instead** (points 4, 6): `cli/matcher.sh` (so `update.sh`)
  doesn't print the diff of an md file - it can be long. Under every `updated` / `already updated` line, when the
  diff of that replace is in `diffs/` of the report (a patch file: `--- path`, `+++ path`, one `@@` hunk), it
  prints the file and the command which takes the md file back to what it was before the replace - paths of the
  diff relative to the directory of the report, where the commands are run:

  ```
  updated (100%, lines 89-132): /abs/play-app/AGENTS.md
    diff:    'diffs/github.com:stopsopa__play-app.git__AGENTS.md.diff'
    revert:  cd '/abs/reports/2026-12-13_10-15-02_css__nesting'
             patch -R '/abs/play-app/AGENTS.md' 'diffs/github.com:stopsopa__play-app.git__AGENTS.md.diff'
  ```

  (`cd` to the directory of the report first: `update.sh` can be called from any directory, the relative path of
  the diff works only there)

  After the revert `update.sh` answers `would be updated` for that md file again. Under `would be updated` (dry
  run): where the diff will be saved by the real run - nothing was changed yet, so nothing to revert.
  The diff as text is still in the answer of matcher (`--json`, field `diff`) and in the UI.

- **the repository has to be there, and it has to be that repository** (points 3, 6). Checks of an md file, in
  order: project registered -> its directory exists -> that directory is a git repository whose remote `origin`
  is the repository of the project (ssh or https url, both fine) -> md file exists -> can be written -> project in
  sync -> already / found -> replace. `failed` of the answer names the check which stopped it: `registered`,
  `directory`, `git`, `exists`, `writable`, `in_sync`, `found`, `write`.
  Directory missing (not cloned on this machine) or another repository in it: `update.sh` prints a block instead
  of one line - urls of the repository (ssh and https), the directory it is expected in, the md file waiting for
  the update and `git clone ...` to paste - and counts it as "waiting", not "failed". Run the script again when
  the repository is there: it updates the file then. `update()` of `update.sh` still takes only the project and
  the md file - where the directory is and which repository is expected come from the json file of the project at
  the moment of the call, so a report keeps working after a repository was moved.

  ```
  not cloned here: github.com:stopsopa__play-app.git - directory of the project doesn't exist
    repository:   git@github.com:stopsopa/play-app.git
                  https://github.com/stopsopa/play-app.git
    expected in:  /Users/me/Workspace/STOPSOPA__play-app/STOPSOPA__play-app
    to update:    /Users/me/Workspace/STOPSOPA__play-app/STOPSOPA__play-app/AGENTS.md
    bring the repository there and run this script again - it will update the file then:
      git clone 'git@github.com:stopsopa/play-app.git' '/Users/me/Workspace/STOPSOPA__play-app/STOPSOPA__play-app'
  ```

- **"in sync" of the list of projects is stricter than the one which allows an update** (point 3).
  `GET /agents_md/project/list?sync=1` (cmd `projects`) also reports `stale` - a listed snippet which is in the md
  file, but not exactly (similarity below 100) - and such a project is `"in_sync": false` there: the tab "Projects"
  flags it, as the tab "Snippets" flags the snippet. The check before an update (point 3) doesn't count `stale`:
  a snippet which is not the same anymore is exactly what the update is for. It still requires no `missing`, no
  `extra` and no `conflicts`.
- **md files updated by the save are not touched by `update.sh`** (points 2, 6 - changed after the first use of
  replaying reports). `update.sh` has only lines of the md files the save could not update:

  - `update '<project>' '<md file>'` - project not cloned here, not in sync, not found ...: a call of matcher,
    dry run / `--force`
  - an md file the save has updated itself (or which already had the new body) is **not in the script at all**:
    no work is left for it. (For some time such md files were listed with `live ...` lines which only printed
    "updated live" - removed, reports generated then still have them.) What was replaced: `diffs/` of the report

  Why: reports are replayed later, in order, for projects which were not here. By then an md file which was
  updated live has a newer version of the snippet; an `update` call from an older report would find that newer
  text "similar enough" to its `old.md` and put its own, older body back - every replayed report rewrote a file
  which was fine all the time (it ended right only because the last report ran last).
  Reports generated before this change still have `update` for those md files.

- **`update.sh` is rendered from a template**: `templates/update_sh.tpl` ([TEMPLATE_ENGINE.md](TEMPLATE_ENGINE.md)),
  not built in Rust anymore. `write_update_sh()` of `matcher/src/propagate.rs` only gives the data (path of
  `cli/matcher.sh`, snippet, time, `deleted`, md files left to update). Changing the script = editing that file.
- **`coordinate.sh` before every step**: the save and the delete of a snippet with `propagate` (both steps of
  the modal: dry run, real run) first run `[AGENTS_MD_STORAGE]/reports/../scripts/coordinate.sh` - a script of the
  repository with the library, which runs `update.sh` of every waiting report, oldest first. Before the dry run:
  no arguments (changes nothing). Just before the real run: `--force` (md files which can be updated now are
  updated, finished reports are removed). So a new change is always judged / made on md files which already have
  the older changes. Done by express (`express/lib/coordinate.ts`), not by matcher: `update.sh` talks to the
  matcher process, which handles one request at a time. It never stops the step: no such script, exit code other
  than `0` (a report waiting for a not cloned repository), timeout (5 min) - only reported in `coordinate` of the
  response (`{ script, args, code, output, error }`) and shown above the list of md files (one line, output on
  click). Without `propagate` nothing is run.
- **log of every run of `update.sh`**: `var/[yyyy-mm-dd_hh-mm-ss].log` next to the script - everything it printed
  (stdout + stderr). A dry run has its own name, `var/[yyyy-mm-dd_hh-mm-ss]-dry-run.log`, so it is never taken for
  a real run. The path of the log is the last line the script prints.
- **verdict of `update.sh`**: every `update` call is made no matter how the previous ones ended (directory of
  a project missing, any error of matcher - `cli/matcher.sh` exits `1` for all of them, in update and in remove
  mode - never stop the script). At the end: nothing left to do -> green "This script succeeded / [path of
  update.sh] / can be removed", exit `0`. Anything left (failed, waiting for a repository, or a dry run which
  would update something with `--force`) -> red "This script did NOT finish its job / [path] / has to stay",
  exit `1`. So exit `0` always means "this report can be removed" - also for the dry run (differs from point 6,
  where a dry run with work to do ended with `0`).
- **no report when everything was updated**: every md file which lists the snippet got the new body at the save
  (`replaced` / `already` - all projects were here and in sync): the directory of the report is removed at the end
  of the run (`update.sh` is not written at all) and the answer has `"report": null`. A report exists only when
  at least one md file is left for `update.sh`. The same for the delete of a snippet (point 12).
- **`xx install`** in `matcher/` (`matcher/install.sh`): checks cargo / jq / nc, `cargo fetch`, compiles. Needed
  once after this change: `Cargo.toml` got the `md5` crate (key of the journal).
- not tested automatically: `update.sh` (only `bash -n` in `matcher/tests/012`) and `cli/matcher.sh` - both talk
  to the matcher process of the repository, not to the one of a test.
