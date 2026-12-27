Read files:

- [express/ENDPOINTS.md](express/ENDPOINTS.md)
- [matcher/MATCHER.md](matcher/MATCHER.md)
- [ui/UI.md](ui/UI.md)
- [TEMPLATE_ENGINE.md](TEMPLATE_ENGINE.md) - template engine of matcher (`matcher --template`), scripts generated from template files

# General design

Library of snippets (`*.md` files in `AGENTS_MD_STORAGE/snippets`) and tools to tell which of them are present in a
given **md file** (`AGENTS.md`, `CLAUDE.md`, ...):

- `matcher/` - rust process: keeps the library in memory, compares snippets with an md file, searches the library,
  keeps json files of projects (`AGENTS_MD_STORAGE/projects`) in memory and tells which md files are not in sync with their
  `"snippets"` lists
- `express/` - `/agents_md/...` endpoints of the local dev server, they talk to the matcher process
- `ui/` - page using those endpoints
- `config.json` - settings of the tool which are not about the environment (those are env vars in `.env`)

# config.json

One place for decisions of the tool, shared by all its parts. **Which file: `config.json` inside of the directory
env var `AGENTS_MD_STORAGE` points to** - relative to `AGENTS_MD_WORKDIR` or absolute (usually another
repository; [config.json](config.json) next to this file is only an example). Matcher, express and the browser all read that one file; the browser gets it from
`GET /agents_md/config` (it can't know the path), never from a static url.

```json
{
  "similarity_threshold_percentage": 80
}
```

| key                               | type            | meaning                                                                                                                                                        |
| --------------------------------- | --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `similarity_threshold_percentage` | integer 0 - 100 | acceptance threshold: a snippet is accepted as **matching** the md file when its `similarity` (`matcher/MATCHER.md` "Similarity") is equal or higher than this |

| `open_in_ide_command` | string | default command which opens a file of a project in an IDE (`express/lib/openCommand.ts`, `express/ENDPOINTS.md` "Open in IDE"): used for every project whose json file has no `open_command`, and the form of a new project starts with it. Has to contain `$ABSOLUTE_PATH_TO_FILE`, `$LINE`, `$COLUMN`; optional `$AGENTS_MD_WORKDIR/$project_dir` = directory of the project. Read by express on every use and by the ui (form of a project) |

Who reads it:

- **ui**: loaded live by the browser (`fetch` of `GET /agents_md/config`, `express/config.ts`, not bundled, no
  cache) every time "Run matcher" is pressed in the tab "Matcher" - rows of snippets are marked as matching / not
  matching by it (`ui/config.ts`, `ui/UI.md` "config.json"). Change of the file works without a build.
- **matcher** also reads `similarity_threshold_percentage` (optional for it, required by cmd `projects`: which md
  files of projects are in sync with their `snippets`, `matcher/MATCHER.md` "Projects") - on every `projects`.
- **matcher**: checks the file (`${AGENTS_MD_STORAGE}/config.json`) on
  start and reads it again on every use - change of the file works without restart.
  `min_similarity` is only in the request of `match` (default 50): below it matcher doesn't report a position at all.
  `similarity_threshold_percentage` is the decision made on top of what matcher reports.

# Env vars

**Every env var with the prefix `AGENTS_MD_` is required and has to make sense, otherwise nothing starts**: not the
server (`express/lib/envCheck.ts`, executed when `express/index.ts` is loaded - importing the router is enough
to stop `server.ts`. Except in CI, where the problems are only printed), not the matcher process (`matcher/src/main.rs`), not the shell scripts (`matcher/request.sh`,
`cli/matcher.sh`). No defaults, no optional ones. Everybody lists all the problems together. The UI has no env
vars of its own, it lives on the endpoints of the server.

| env var                            | has to be                                                                                                                                                                                                                                                                                                    |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `AGENTS_MD_WORKDIR`                | absolute path of an existing directory                                                                                                                                                                                                                                                                       |
| `AGENTS_MD_STORAGE`                | existing data directory (relative: from `AGENTS_MD_WORKDIR`) with fixed layout: `config.json` (existing, valid), `snippets/` (existing), `projects/` and `reports/` (created when missing; `reports/`: reports of changed snippets + `journal.json`, [CHANGE_SNIPPET_CONTENT.md](CHANGE_SNIPPET_CONTENT.md)) |
| `AGENTS_MD_MATCHER_SOCKET`         | path of the unix socket of the matcher process (relative: from the root of this repository)                                                                                                                                                                                                                  |
| `AGENTS_MD_MATCHER_LOCK`           | path of its lock file, the same                                                                                                                                                                                                                                                                              |
| `AGENTS_MD_MATCHER_LOG`            | path of its log file, the same                                                                                                                                                                                                                                                                               |
| `AGENTS_MD_MATCHER_KEEP_ALIVE_SEC` | number > 0: seconds the matcher process lives after the last request                                                                                                                                                                                                                                         |

A new `AGENTS_MD_*` variable: add it to this table and to all four checks.

# Presenting files

**A file shown in the UI is shown with `<FileLine>`** (`ui/FileLine.tsx`) - every absolute path of a file (md file
of a project, file of a report ...), and also a command meant to be copied to a terminal. One look and one
behaviour everywhere, instead of a plain text / a link / an own "Copy" button invented per screen:

```
[ /Users/me/Workspace/play-app/AGENTS.md                                   ] [copy]
[ "/.../bin/code" --folder-uri "file:///..." --goto "/.../AGENTS.md:12:1"  ] [copy] [open in IDE]
```

```tsx
// a text to copy only (a path the server can't open, a command to run in a terminal)
<FileLine value={`/bin/bash "${report}"`} label="command which runs the report" testid="agents-md-propagate-report" />

// md file of a project: + the command which opens it in the IDE + "open in IDE"
<FileLine
  value={row.md_file_abs}
  label={`${row.md_file} of ${row.project}`}
  testid={`agents-md-propagate-path-${row.project}-${row.md_file}`}
  open={{ name: row.project, md_file: row.md_file, line: 12 }}
/>

// file of a report (inside of AGENTS_MD_STORAGE/reports)
<FileLine value={report} label="update.sh of the report" testid="agents-md-propagate-report-file" open={{ file: report }} />
```

- line 1: the value in a read only input (a click selects all of it) + a button with the copy icon.
  More lines (commands to paste): `multiline="unique-id"` - a read only textarea as high as its content
  (`textarea-resize` skill) instead of the input, e.g. the commands which clone a repository in the tab "Project"
- line 2, only with `open`: the full command which opens the file in the IDE, ready to paste to a terminal (every
  value in double quotes) + copy + "open in IDE" - the server runs that command
  (`POST /agents_md/project/open`, `express/ENDPOINTS.md` "Open in IDE")
- `open` says what the server may open: an md file of a project (`{ name, md_file }`) or a file of a report
  (`{ file }`), + optional `line` / `column`. Anything else can only be copied (no `open`).
- no room for a field (a cell of a table): `input={false}` - only the buttons `[copy] [open in IDE]`, side by side
- feedback: dark tooltip above the pressed button - "copied", "opened", or the error
- the command comes from the project (`open_command` of its json file), default: `open_in_ide_command` of config.json
- `data-testid`: `[testid]`, `[testid]-copy`, `[testid]-command`, `[testid]-command-copy`, `[testid]-open`

Used by: the list of md files and the report of the save of a snippet (`ui/SnippetPropagate.tsx`), the directory
of a project and the commands which clone it in the tab "Project" (`ui/ProjectTab.tsx`), the buttons of the
directory of every project in the table of the tab "Projects" (`ui/ProjectsTab.tsx`, `input={false}`).
A new place which shows a path of a file: use `<FileLine>`, extend it when something is missing.

# resolve

How a file edited in the UI is saved to the disk. **Every save of a file from this tool, also every one added in
the future, has to follow this sequence**: a file on the disk is never overwritten blindly.

Now used by the editor of an md file of a project: `ui/MdFileEditor.tsx` (tab "Project"),
`GET` / `PUT /agents_md/project/md_file` (`express/project/mdFileGet.ts`, `express/project/mdFilePut.ts`).
Details: `express/ENDPOINTS.md` "Save sequence", `ui/UI.md` "Save sequence".

1. **load**: `GET` returns `content` + `md5` (hex md5 of the bytes of the file on the disk).
   The browser keeps that `md5` next to the content the user edits - it names the version the user has seen.
2. **save**: `PUT` with the edited `content` + **that `md5`**. `md5` is mandatory (`400` without it).
3. the server counts md5 of the file on the disk right now and compares it with the one from the request:
   - **the same**: nobody touched the file in the meantime. The file is written, `200` + `md5` of the new content.
     The browser replaces the `md5` it keeps - the next save needs it. End.
   - **different**: the file has changed on the disk since it was loaded. **Nothing is written**, the request is
     rejected: `409` with `changed: true`, `md5` and `content` of the file as it is on the disk now
     (both `null` when the file was removed).
4. **resolve**: on that `409` the browser opens a modal on the whole screen (`popover-react-modal-dialog` skill) with
   `<MonacoDiff resolve>` (`monaco-wc-react` skill): left - file on the disk (`content` of the `409`), right - content
   of the editor. The user makes both sides the same (arrows copying a block to the other side, typing on both sides).
   - closed before that: nothing is saved, edits stay in the editor
   - "Save resolved" is active only when both sides are the same
5. **save resolved**: `PUT` with the resolved text as `content` and **`"md5": "resolved"`** instead of a hash.
   The server doesn't check md5 of the file on the disk and writes the file: `200` + `md5` of the new content,
   kept by the browser as in point 3. The resolved text becomes the content of the editor.

`"md5": "resolved"` is a **reserved value**: allowed only in point 5, only for a text which is the result of the
diff resolved by the user in the browser. It switches the protection of point 3 off, so:

- it is sent from exactly one place (`saveResolved()` of `ui/MdFileEditor.tsx`)
- never use it as "force save": no button, script or new feature may send it without the diff resolved first
- any save which didn't go through point 4 sends the md5 it keeps (point 2)

## The second allowed way of saving: md files updated by matcher

One more place writes md files of projects, without the md5 sequence: the matcher process, when the body of
a snippet changed and it replaces it in md files which list the snippet (cmd `update` with `propagate`, cmd
`update_from_snippet` - [CHANGE_SNIPPET_CONTENT.md](CHANGE_SNIPPET_CONTENT.md)). Nobody has loaded those files,
so there is no md5 to send. It is allowed only because:

- the md file is read and written in one step (no "loaded 10 minutes ago"), as a whole: temporary file + rename
- only the lines of the snippet are replaced, the rest of the file stays byte for byte
- what was replaced is kept (`diffs/` of the report) and every write is in the answer and in the report
- only md files of projects which are in sync are touched
- an editor of that md file opened in the UI keeps the old md5, so its next save gets `409` and goes through
  the resolve above

Nothing else may write an md file of a project without the md5 sequence.

# how to see examples of project and snippets files

You can see them in directories

**linked/STOPSOPA**agents_md/snippets
and
**linked/STOPSOPA**agents_md/projects

in this repository
these live there but I have linked them into this project for AI to see under this locations
