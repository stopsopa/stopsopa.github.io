# agents_md UI

UI for the `/agents_md/...` endpoints of the local dev server (`../express/ENDPOINTS.md`).
Open `/pages/ai/xx/agents_md/ui/index.html` on the dev server.
Entry: `agents_md.entry.tsx` (bundled to `/dist/agents_md.entry.bundle.js` + `.css`).

## Status of the matcher process

Badge in `<header>` at the very top of the page, on the right of the pipeline badge (React portal into the header
created by `js/github.js`, found when `window.allLoaded` fires; page without the header: above the tabs)
(`MatcherStatus.tsx` + `MatcherStatus.css`, `data-testid="agents-md-matcher-status"`):
is the matcher process (`../matcher/MATCHER.md` "Process") running in the background right now.

| badge                     | meaning                                                                           |
| ------------------------- | --------------------------------------------------------------------------------- |
| green, `matcher: running` | process listens on `AGENTS_MD_MATCHER_SOCKET`, snippets are in its memory         |
| grey, `matcher: stopped`  | nobody listens. Not a problem: the next request of any tab starts it (a bit slow) |
| red, `status unknown`     | endpoint failed (server down, `AGENTS_MD_MATCHER_SOCKET` not set) - see tooltip   |

- no polling: every response of an endpoint which talks to matcher has `left_sec` (`../express/ENDPOINTS.md`),
  `api.ts` passes it to the badge (`onLeftSec`) and the countdown starts again from it. Countdown at 0 = `stopped`.
- `GET /agents_md/matcher/status` is asked once, when the page is opened (data for the modal, the first state)
- that endpoint sends `{"type":"status"}` to the process - the only message which doesn't restart its countdown,
  so the badge **doesn't start the process and doesn't keep it alive** - it shows the real lifecycle
- running: countdown to the idle stop next to it (`matcher: running, stops in 4 min 12 sec`) - `left_sec` of the
  last response, counted down in the browser. Any request of a tab sets it back to the full time.
  Requests of somebody else (other browser tab, `request.sh`) are not seen: badge can say `stopped` too early.
- tooltip: path of the socket and how long the process lives after the last request
- click: modal (`/lib/popover/PopoverModal.tsx` + `modal.js`, copied from the `popover-react-modal-dialog` skill) with a command
  for the terminal to watch the process, `Copy` button:

  ```bash
  watch -n 1 "ps -axo pid,rss,etime,command | grep '[m]atcher85884' | awk '{printf \"pid %s   mem %.1f MB   up %s   %s\n\", \$1, \$2/1024, \$3, \$4}'"
  # pid 48606   mem 3.2 MB   up 00:12   /abs/path/.../matcher/target/release/matcher
  ```

  (memory = rss of the process in MB, `up` = how long it lives. `matcher85884`: label the process is started with - `matcher --flag matcher85884`, `flag` of `/matcher/status`. `[m]`: grep doesn't find itself. `watch` on macOS: `brew install watch`)

- button `stop` next to the badge (`data-testid="agents-md-matcher-stop"`, only while running):
  `POST /agents_md/matcher/stop` - the process ends now, with exit 1. The next request of any tab starts it again.

How long the process stays in the background: env var `AGENTS_MD_MATCHER_KEEP_ALIVE_SEC` (seconds, `.env`,
default `60`). Every request to matcher restarts the countdown. New value needs restart of the server and stop of
the running process (`../express/ENDPOINTS.md` "Matcher process").

## config.json

The config of the tool (`../CONTEXT.md` "config.json": the file env var `AGENTS_MD_STORAGE/config.json` of the server
points to, it can be outside of this repository) is loaded by the browser live - `config.ts`, `fetch` of
`GET /agents_md/config` (`../express/config.ts`), not bundled, no cache.

Tab "Matcher" loads it with every "Run matcher" (edit the file, run again - new value is used, no build, no reload):

- `similarity_threshold_percentage` - snippet is **matching** the md file when its `similarity` is equal or higher.
  Matching rows are green with `yes` in the column "matching", the rest grey with `no` - also snippets for which
  matcher found a position, but with lower similarity (click on the row still shows that position).
- above the table: the threshold used and how many snippets match (`data-testid="agents-md-threshold"`)
- file missing / not a json / value not an integer 0 - 100: error instead of the result

## Tab "Snippets"

`SearchTab.tsx` + `SearchTab.css`. Table of snippets with CRUD, above it two sub tabs (`<Tabs>` of
`/pages/tabs/Tabs.tsx`) = two ways of picking the snippets of the table. Everything is in the url (`urlState.ts`):
main tab `t=snippets`, sub tab `s`, and the values of the opened sub tab.

| sub tab         | `s`       | table shows                                                                            |
| --------------- | --------- | -------------------------------------------------------------------------------------- |
| "filters"       | (default) | result of the search: description, body, dir, tags, priority (`d`, `b`, `r`, `g`, `p`) |
| "list of paths" | `list`    | only snippets listed in the textarea (`l`), in that order, no scores                   |

- "edit" of a row is a **link**, drawn as a link of gcp-css (`agents-md-search-edit-${snippet}`): the snippet opened in the form is in the url
  (`e=style/react.md`, `urlState.ts`). Plain click: the same page, only the param changes and the modal opens.
  CMD / CTRL + click, middle click, "open in new tab": a new browser tab with that form opened. Reload keeps the
  form, closing it removes the param. "New snippet" and "clone" are not in the url.
- "delete" of a row (`agents-md-search-delete-${snippet}`) opens the modal `SnippetDelete.tsx`
  (`agents-md-snippet-delete`, `popover-react-modal-dialog` skill) - it is also the confirmation
  (`../CHANGE_SNIPPET_CONTENT.md` "Delete of a snippet"):
  1. opened: dry run (`DELETE /agents_md/snippet?propagate=dryrun`), nothing is written. Shown: list of projects
     which use the snippet (`agents-md-snippet-delete-projects`, every project a link to the tab "Project" opened
     in another browser tab: `agents-md-snippet-delete-project-${name}`) and under it what would happen with each
     of their md files (`<SnippetPropagate>` in remove wording: "will be removed" / "not in the md file" / red
     reason + "left for update.sh"). No project: "No project uses this snippet"
     (`agents-md-snippet-delete-unused`)
  2. "Refresh" (`agents-md-snippet-delete-refresh`): the dry run again, the new answer in the same modal.
     "Cancel" (`agents-md-snippet-delete-cancel`) / x / Esc: nothing is deleted
  3. "Delete snippet [and remove it from N md file(s)]" (`agents-md-snippet-delete-yes`): the real run
     (`propagate=true`). Md files were involved: what really happened + the report (`update.sh`, removes the
     snippet later from projects which were not here) stay in the modal (`agents-md-snippet-delete-done`) until
     "Close" (`agents-md-snippet-delete-close`). Nothing listed the snippet: the modal closes at once.
     The table is reloaded as soon as the snippet is gone
- column "projects" (`agents-md-search-projects-${snippet}`): in how many projects the snippet is used -
  `projects` of every row of `POST /agents_md/snippet/search` (counted by matcher from json files of projects in
  memory). `0`: used nowhere. No filter by it, but **the table can be sorted by it**: the header is a button
  (`agents-md-search-sort-projects`, `data-order`): descending -> ascending -> off, state in the url (`po=desc|asc`).
  Sorted in the browser, it overrides the order of the search (score); the same count keeps the order of the search.
  Signalled: header "projects" blue with an arrow (`▼` / `▲`, `↕` when off), header "score" crossed out.
- "Reset" (`agents-md-search-reset`) next to "Refresh": all filters of both sub tabs, order of priority, "Not in
  sync" and the sorting by "projects" back to defaults in one change of the url. The opened sub tab stays. Not
  active when nothing is set. The same button in the tab "Projects" (`agents-md-projects-reset`): its filters,
  checkboxes ("not have", "Not in sync", "Exclude missing projects") and order of priority.
- buttons of a row have **icons only** (`Icons.tsx`, source of icons: `/ai.md` "stopsopa-icon"), in this order:
  edit, clone, add to projects, detach from projects, delete. What a button does: one shared dark tooltip above
  the hovered one (`agents-md-search-action-tip`, `popover-react-tooltip` skill) + `aria-label`. Class
  `agents_md_search_icon` (`SearchTab.css`).
- "add to projects" of a row (`agents-md-search-add-to-projects-${snippet}`) opens the modal
  `SnippetAddToProjects.tsx` (`agents-md-add-to-projects`): table of projects, one column per distinct name of md
  file with checkboxes, search of the tab "Projects" above it, "Add to N md file(s)"
  (`POST /agents_md/snippet/add_to_projects`), then the report in a second modal.
- "detach from projects" of a row (`agents-md-search-detach-from-projects-${snippet}`) opens **the same modal in the
  mode "detach"** (`<SnippetAddToProjects mode="detach">`, every `data-testid` starts with
  `agents-md-detach-from-projects` instead of `agents-md-add-to-projects`): the snippet is taken out of md files of
  projects, **the snippet itself stays in the library**.
  - the table has only projects which list the snippet, and of them only md files which list it. Taken in the
    browser from `md_files[].snippets` of the answer of `POST /agents_md/project/search` - no endpoint of its own.
    Nothing lists it: "No project uses this snippet" (`agents-md-detach-from-projects-empty`)
  - the same controls as in "add": filters, a checkbox per md file, buttons all / none / picked / inverse in the
    header of every column
  - "Detach from N md file(s)" (`agents-md-detach-from-projects-add`): `POST /agents_md/snippet/remove_from_projects`
    (cmd `remove_snippet` of matcher) - body cut out of every picked md file, the snippet taken off its `snippets`
  - report in the second modal (`agents-md-detach-from-projects-report`): "removed" / "body not in the md file
    (only taken off the list)" / "md file doesn't exist" / error, `[copy] [open in IDE]` at the line where the body was
- at the very top of the tab, above the sub tabs, one row: "New snippet" (`agents-md-search-new`), "Refresh"
  (`agents-md-search-refresh`) and the checkbox "Not in sync". "Refresh": the same search again, so the
  table and its "not in sync" flags show the current state after something changed outside of the tab (md file of
  a project edited, repository cloned). "Loading..." while the request is on its way.
- "filters" never limit the table: always all snippets, matching ones (any score above `0`) on the top and green,
  with the score of every criterion in its column, the rest below them. Tags: `TagsField.tsx` (select of existing
  tags only). Under "priority" the formula of the score for the filled filters and the current order
  (`formula()` of `SnippetFilters.tsx`) - it changes with every reorder.
- checkbox "Not in sync" in that top row, right next to the buttons (`agents-md-search-not-in-sync`, in the url:
  `ns=1`): ticked - only snippets with `"in_sync": false` stay in the table (filtered in
  the browser from the answer of the search; unknown sync - `null` - is hidden too).
- form of a snippet (`SnippetEditor.tsx`), only in the edit mode: on the left of the "Check changes (dry run)" button there is
  `similarity N%` (`agents-md-editor-similarity`) - how similar the edited body is to the body as it was loaded
  (kept in the browser), scored by the algorithm matcher uses to find snippets in md files
  (`POST /agents_md/matcher/compare`, sent 400ms after the last change of the body). `100%` (green) = not changed,
  otherwise orange. Hidden when the request fails. Next to it, in the same badge: `/ min N%`
  (`agents-md-editor-similarity-threshold`) - `similarity_threshold_percentage` of `config.json` (`config.ts`,
  loaded with every opening of the form; not shown when the config is broken). Similarity below it: red badge -
  the edited snippet would not match md files which still have the old text.
- form of a snippet, field "File" (`FileField.tsx`, `normaliseFile.ts`): anything can be typed, the path which is
  sent is the normalised one - split by `/`, every segment trimmed, white characters -> one `_`, regional
  characters -> ascii (`ąćę` -> `ace`), empty segments (any `/` on the edges) dropped, `.md` added unless it is
  there (any case). The case is kept. Shown live under the field whenever it differs from the typed text
  ("will be saved as: ...", `agents-md-editor-file-normalised`), with the characters the server would refuse
  (`agents-md-editor-file-refused`). Button "aA" on the right (`agents-md-editor-file-case`) flips the case of the
  typed text: everything lowercase -> file name uppercase (without `.md`) -> everything lowercase ...
- form of a snippet, field "Description" (`agents-md-editor-description`): required. Empty on save -> nothing is sent,
  gcp-css error state (`data-error` on the wrapper) with "Description is required"
  (`agents-md-editor-description-error`), shown from the first attempt to save while the field is empty.
- form of a snippet, field "Body": `<ace-editor>` (`ace-editor-web-component` skill, markdown syntax, as high as
  its content, `agents-md-editor-body`) instead of a textarea. Read only while the snippet is being loaded. The editor grows with
  the content and has no scrollbar of its own: a long form scrolls inside of the modal, its header and footer stay in place.
  The modal follows the cursor of the editor while typing (`revealCursor()` of `SnippetEditor.tsx`).
- form of a snippet, field "Body" has two tabs (`<Tabs>` of `/pages/tabs/Tabs.tsx`): "edit"
  (`agents-md-editor-body-tab-edit`, the `<ace-editor>`) and "preview" (`agents-md-editor-body-tab-preview`):
  the body rendered as markdown by `<zero-md>` (`agents-md-editor-body-preview`, through ContentBridge, the web component of
  `pages/services/markdown/index.html`, registered by `bridge/MarkdownBridge.ts`). Empty body: "Body is empty"
  (`agents-md-editor-body-preview-empty`). Rendered only while "preview" is open. Every opening of the modal starts on "edit".
- form of a snippet, **save of an edited snippet in two steps** (`../CHANGE_SNIPPET_CONTENT.md`): a changed body is
  also written to md files of projects which list the snippet, and that is shown before it happens.
  1. "Check changes (dry run)" ("Check move and changes (dry run)" when the path was changed; the label says
     that pressing it saves nothing yet) sends the dry run (`PUT /agents_md/snippet` with `"propagate": "dryrun"`): nothing is written.
     No md file involved (body not changed, nobody lists the snippet): the snippet is saved at once.
     Otherwise the form is replaced with the list of md files (`SnippetPropagate.tsx`, `agents-md-propagate`):
     one row per md file (`agents-md-propagate-row-[project]-[md file]`, `data-result`) - result (green: will be
     updated / already up to date, orange: will be updated but the match was not exact, red: not found / project not
     in sync / error, with the reason), project (link to the tab "Project"), the md file as `<FileLine>` (path + copy, command which opens it + copy +
     "open in IDE", `agents-md-propagate-path-[project]-[md file]`, see `<FileLine>` above), the list of checks made for
     that md file in the order matcher makes them (`agents-md-propagate-checks-...`: passed ones with a green tick,
     the one which stopped the update red with the reason, the ones not made after it grey) - registered,
     directory of the project exists, it is the git repository of the project (remote origin), md file exists,
     writable, project in sync, old body found with similarity / required threshold / lines - and the diff of the
     replaced lines (closed, `agents-md-propagate-diff-...`; opened: read only `<MonacoDiff>` of the `monaco-wc-react`
     skill - left: lines of the md file now, right: after the update. One editor per opened diff). A move of the snippet is announced above the list.
  2. "Proceed: save and update N md file(s)" (`agents-md-editor-proceed`) sends the real save (`"propagate": true`).
     The list is replaced with what really happened + the report, two `<FileLine>`: the command which runs it
     (`agents-md-propagate-report`: `/bin/bash "/abs/.../update.sh"` - dry run of every md file again, `--force`
     updates the ones which were left) and `update.sh` itself (`agents-md-propagate-report-file`, "open in IDE"). "Close" (`agents-md-editor-done`)
     ends the save. "Back to the form" (`agents-md-editor-back`) in step 1: nothing was saved, edits are still there.
- "list of paths": textarea (`agents-md-search-list`, `textarea-resize` skill, source: `/skills_search_other_too/textarea-resize/`) with
  paths relative to `AGENTS_MD_STORAGE/snippets`, separated with `,` or new lines. All snippets are fetched
  (`POST /agents_md/snippet/search` with `{}`) and filtered in the browser. Paths not in the library are listed
  under the textarea (`agents-md-search-list-missing`).
- link to it: `snippetsListUrl(paths)` of `urlState.ts` -> `?t=snippets&s=list&l=css/a.md,node/b.md`.
  Used at the bottom of the box "Matching snippets" (`MdFileSnippets.tsx`, `agents-md-md-file-snippets-link`):
  plain click only changes the url params (no reload, not saved content of the editor survives, back button returns).

## Snippets in sync: flag in every list of snippets

`SnippetSync.tsx` + `SnippetSync.css`. Every list of snippets is asked with `?sync=1`
(`../express/ENDPOINTS.md` "`?sync=1`", cmd `snippets` of matcher - `../matcher/MATCHER.md` "Snippets in sync"), so
every element has `in_sync` + `md_files` (type `SnippetSync` of `api.ts`): is the snippet **exactly** the same
(similarity `100`) in every md file of every project which lists it in `snippets`.

| `in_sync` | drawn                                                                                         |
| --------- | --------------------------------------------------------------------------------------------- |
| `true`    | nothing (also a snippet listed nowhere) - only problems are signalled, as with projects       |
| `false`   | black and white "X" (`SyncX.tsx`), dark tooltip with the md files which differ (`syncText()`) |
| `null`    | "?" - matcher didn't say (`sync_error` of the response)                                       |

| list                                        | file                 | request                  | where                              |
| ------------------------------------------- | -------------------- | ------------------------ | ---------------------------------- |
| tab "Snippets"                              | `SearchTab.tsx`      | `/snippet/search?sync=1` | first column, `<SnippetSyncFlag>`  |
| popup "add snippet"                         | `SnippetPicker.tsx`  | `/snippet/search?sync=1` | first column, `<SnippetSyncFlag>`  |
| tab "Matcher"                               | `MatcherTab.tsx`     | `/matcher?sync=1`        | first column, `<SnippetSyncFlag>`  |
| "Matching snippets" of an md file (project) | `MdFileSnippets.tsx` | `/matcher?sync=1`        | `not_in_sync` of a row of          |
|                                             |                      |                          | `<SnippetRows>`: "X" next to ≠ / ✓ |

- `<SnippetSyncFlag>`, the tooltip: every md file which differs is one line ending with the link "open project"
  (`[testid of the flag]-project-[project]-[md file]`) - the tab "Project" with that project and that md file.
  The tooltip stays open while the pointer is over it. Plain click: no reload, CMD / CTRL + click: new browser tab.
- `<SnippetSyncFlag>`: the "X" is a link to the first md file which differs, opened in the tab "Project"
  (`?t=project&project=...&md=...`). `data-testid` given by the list, `data-sync="bad" | "unknown"`.
- the flag is about **all projects**, not about the md file a list is shown for: in "Matching snippets" the ≠ / ✓
  of a row is this md file (content of the editor), the "X" says that some md file on the disk (this one saved, or
  of another project) which lists the snippet doesn't have it exactly.
- "Lab" doesn't talk to the server: no flag there (`not_in_sync` of a row is not set).
- a new list of snippets: ask with `?sync=1`, draw `<SnippetSyncFlag item={item} testid="..." />`.

## Tab "Projects"

`ProjectsTab.tsx` + `ProjectsTab.css`, endpoints `/agents_md/project...` (`../express/ENDPOINTS.md` "Projects").

- table of all projects (`GET /agents_md/project/list?sync=1`, loaded when the page is opened + button "Refresh"):
  sync flag, name, directory (tooltip: absolute path), md files, buttons "Edit" / "Clone" / "Delete"
- sync flag, the very left column (`agents-md-projects-sync-${name}`, `data-sync` = `bad` / `unknown`, nothing rendered when in sync):
  are all md files of the project in sync with their `snippets` (`../matcher/MATCHER.md` "Projects": every listed
  snippet is matching the md file, no other snippet is matching it - "matching" as in "Matching snippets").
  in sync - nothing, not in sync - black and white "X" svg (tooltip: per md file what is listed but not in the file, what is in the
  file but not listed), "?" - matcher didn't answer (`agents-md-projects-sync-error` above the table).
  **Checkbox "Exclude missing projects"** (`agents-md-projects-exclude-missing`, next to "New Project" / "Refresh", in
  the url: `px=1`): projects whose repository is not cloned on this machine are not listed. Filtered on the
  server by matcher (`GET /agents_md/project/list?sync=1&exclude_missing=1` -> cmd `projects` with
  `exclude_missing`), the list is loaded again on every change. Their link in the column "project" is grey
  (`agents_md_projects_not_cloned`) when they are listed.
  **Column "project", on the right of the name**: buttons of the directory of the project
  (`<FileLine input={false}>`): copy its absolute path (`agents-md-projects-dir-${name}-copy`) and "open in IDE"
  (`agents-md-projects-dir-${name}-open`: the directory with the first md file of the project in front; a project
  without md files has only "copy"). Tooltip "copied" / "opened" / the error above the pressed button.
  **Repository not cloned on this machine** (the directory of the project doesn't exist, `cloned: false` of the
  list): grey dashed mark (`NotCloned` of `ProjectsTab.tsx`, `data-sync="missing"`) instead of the "X" - it is not
  a problem of sync, nothing is reported as missing in its md files. Its snippets are not flagged in the tab
  "Snippets" because of it either. The tooltip of every flag is a dark popover
  (`agents-md-projects-sync-tip-${name}`, `popover-react-tooltip` skill, no `title`): what is not in sync per md
  file (also "in the file, but not the same as the snippet: ... (97%)"), or the directory which is missing with
  the ssh / https urls of the repository. The same mark and tooltips in the first column of the tab "Project"
  (`agents-md-project-sync-tip-${md_file}`).
  A link to the tab "Project" with the first md file which is not in sync opened
- fuzzy search above the table (`ProjectFilters.tsx`, `agents-md-projects-search-*`): four inputs - "Project"
  (name), "Directory", "Md files", "Snippets" (paths of snippets listed by md files of the project) - and "priority"
  (drag and drop) with the formula of the score next to it, as in the tab "Snippets". State in the url
  (`useProjectsSearchParams()` of `urlState.ts`: `pn`, `pd`, `pm`, `ps`, `pl`, `pp`). Under the inputs the multi
  select "Snippets (select)" (`agents-md-projects-search-snippets_list`, `TagsField.tsx` - `composite-select-react`
  skill, existing snippets only, typing filters the list): all snippets of the library
  (`POST /agents_md/snippet/search` with `{}`, loaded once). Selected paths are in the url (`pl=css/a.md,b.md`)
  and go to the search as `snippets_list` - exact, part of the score of the criterion "snippets": percent of the
  selected snippets the project lists, so projects using them are on the top. Every change runs
  `POST /agents_md/project/search` (debounced 250 ms; cmd `projects_search` of matcher, which searches projects it
  keeps in memory - `../matcher/MATCHER.md` "Search of projects"). The search never limits the table: it orders it
  (found ones - any score above `0` - on the top and green) and fills the columns "score" + one per criterion.
  Matching words are marked in the name, the directory and the md files. Rows themselves still come from
  `/project/list?sync=1`, merged with the answer of the search by name. Empty filters: no request, sorted by name.
- checkbox "not have" on the left of "Snippets (select)" (`notHave` / `onNotHave` of `ProjectFilters.tsx`,
  `agents-md-projects-search-not-have`, in the url: `ph=1`): ticked - only projects where **at least one** of the
  selected snippets is not listed (by any md file of the project) stay in the table. Filtered in the browser from the
  loaded list, matcher is not involved: `snippets_list` is sent empty then, so the selected snippets give no score.
  No snippet selected: nothing is hidden. Works together with the fuzzy search and "Not in sync".
- checkbox "Not in sync" on the left of "priority", in the same line (`rowStart` of `ProjectFilters.tsx`; gcp-css `.checkbox-wrapper`, `agents-md-projects-not-in-sync`, in the url: `pi=1`): ticked - only
  projects with `"in_sync": false` stay in the table (filtered in the browser from the loaded list; projects with
  unknown sync - `null` - are hidden too). Works together with the fuzzy search.
- form of a project, field **"command to open a file in IDE"** (`agents-md-projects-open-command`, textarea):
  `open_command` of the project, written as in a terminal. A new project starts with `open_in_ide_command` of
  `config.json`, an existing one with its own command (or that default when it has none yet). Validated live:
  `$ABSOLUTE_PATH_TO_FILE`, `$LINE` and `$COLUMN` have to be in it - the missing ones are named under the field
  (`agents-md-projects-open-command-missing`) and the save button is disabled until all three are there.
  Used by the buttons "open in IDE" (`POST /agents_md/project/open`) of `<FileLine>`.
- **`<FileLine>`** (`FileLine.tsx`, `../CONTEXT.md` "Presenting files"): the way every file is presented - line 1:
  path in a read only input + copy button, line 2 (when the server can open the file): the full command which opens
  it in the IDE + copy + "open in IDE"; dark tooltip "copied" / "opened" / the error above the pressed button.
  `data-testid`: `[testid]`, `[testid]-copy`, `[testid]-command`, `[testid]-command-copy`, `[testid]-open`.
  Now in the save of a snippet (`SnippetPropagate.tsx`): every md file
  (`agents-md-propagate-path-[project]-[md file]`, opened at the first replaced line), and the report under the
  list - the command which runs it (`agents-md-propagate-report`, copy only) and `update.sh` itself
  (`agents-md-propagate-report-file`, with "open in IDE").
- "Edit" of a row is a **link**, drawn as a link of gcp-css (`agents-md-projects-edit-${name}`): the project
  opened in the form is in the url (`pe=github.com:owner__repo.git`, `urlState.ts`). Plain click: the same page,
  only the param changes and the modal opens. CMD / CTRL + click, middle click, "open in new tab": a new browser
  tab with that form opened. Reload keeps the form, closing / saving removes the param. "New Project" and "Clone" are
  not in the url.
- "New Project" / "Clone" / "Edit": one modal with one form (`ProjectEditor.tsx`, `/lib/popover/PopoverModal.tsx`).
  The mode is shown as a badge in the header (`agents-md-projects-mode`: CREATE / EDIT) and in the label of the
  button ("Create project" / "Save changes")
  - create: field "git url" (ssh or https form), below it live the name of the project it gives
    (`normaliseGitUrl()` of `../lib/projectName.ts` - the same function the server uses)
  - clone: **create mode** (`POST`), the form only starts filled with the cloned project: its ssh url, directory,
    md files with their `snippets` (the whole json)
  - edit: the same fields, "git url" is filled but disabled - the name can't be changed
  - collisions with existing projects (`GET /agents_md/project/list` on every opening) are shown in red under the
    field and the button is disabled: git url giving the name of an existing project (create and clone,
    `agents-md-projects-name-taken`), directory used by another project (every mode,
    `agents-md-projects-dir-taken`). A clone starts with both, so both fields have to be changed
  - create (new and clone) only, the first field: "copy md files and snippets from project"
    (`agents-md-projects-copy-from`, single select with search - `SnippetNameSelect.tsx`, `composite-select-react`
    skill): a pick copies md files with their snippets and the command to open a file from that project into the
    form. Git url and directory are not touched
  - "directory of the project": relative to `AGENTS_MD_WORKDIR` or absolute
  - "md files": rows with a path relative to the directory of the project (`AGENTS.md`, `docs/MY_FILE.md`),
    "Add md file" / "Remove". In the line of "Add md file", at the right border: primary buttons "AGENTS.md", "CLAUDE.md"
    (`agents-md-projects-md-file-add-AGENTS.md` / `-CLAUDE.md`) - add that md file with one click (into the first
    empty row, otherwise a new one), each hidden when that md file is already on the list. Under every row its `snippets`: textarea, one path per line. A new form starts with
    one empty row, rows left completely empty are not sent.
- "Delete" (`agents-md-projects-delete-${name}`) deletes nothing: it opens the tab "Project" in delete mode, see
  "Delete mode"
- git url of a **deleted** project in the create form: popover (`agents-md-projects-restore`) suggests to use its data.
  "Yes" (`-restore-yes`) fills the form with it, "Create project" then restores the project (`"restore": true`). Until
  then "Create project" is disabled - saving would overwrite the kept lists. Popover dismissed: the same button under
  the field (`agents-md-projects-restore-again`)

### Create form filled from the url

The repository of such a link is **already a project**: no form - the tab "Project" with that project is opened
(`ProjectsTab.tsx` asks `GET /agents_md/project?name=...` first). `../cli/new_project.sh` checks it too and
prints / opens the url of the project right away.

```
?t=projects&new_project_git=git@github.com:owner/repo.git&project_dir=dir/of/repo&md_files=AGENTS.md,CLAUDE.md
```

| param             | field of the form "New project"                                                   |
| ----------------- | --------------------------------------------------------------------------------- |
| `new_project_git` | git url (ssh or https). **Not empty = the form is opened** when the tab is opened |
| `project_dir`     | directory of the project (relative to `AGENTS_MD_WORKDIR` or absolute)            |
| `md_files`        | md files separated with `,` - one row each. Missing: no md files (one empty row)  |

- `useNewProjectParams()` of `urlState.ts`, read by an effect of `ProjectsTab.tsx`, given to `ProjectEditor.tsx`
  as `initial` (create mode, `editing={null}`)
- nothing is saved: it is the regular create form, with the regular checks (name / directory taken by an existing
  project blocks "Create project")
- the three params are removed from the url as soon as they are read: reload doesn't open the form again
- the link is built by `../cli/new_project.sh`: `ai agents_md -- new_project` typed in the directory of a
  repository (menu: `../xx.ts`, registered in `/pages/ai/xx.ts`). It takes the url of remote `origin`, pwd with
  `AGENTS_MD_WORKDIR` chopped off, `AGENTS.md` / `CLAUDE.md` when they exist there, and opens the browser
  (`--print`: only prints the url).
- the same way the tab "Project" of the repository of the current directory is opened:
  `ai agents_md -- open_project` (`../cli/open_project.sh`) -> `?t=project&project=github.com:owner__repo.git`.
  What both scripts share (origin of the dev server from `.env`, url of the UI, name of a project from a git url -
  bash copy of `normaliseGitUrl()` of `../lib/projectName.ts`, keep both in sync): `../cli/lib.sh`.

## Tab "Project"

- under the name of the project: its absolute directory as `<FileLine>` (`agents-md-project-dir`) -
  the path + copy (`agents-md-project-dir-copy`), and the command which opens the project in the IDE + copy +
  "open in IDE" (`agents-md-project-dir-open`): the directory of the project with the md file opened in the editor
  below (or its first md file) in front. No md files: only the path and copy.
- repository not cloned on this machine (the directory of the project doesn't exist, `cloned: false` of
  `/project/sync`): under the line "directory: ..." a box (`agents-md-project-not-cloned`) with the commands which
  bring it exactly there - `mkdir -p '<dir>'`, `cd '<dir>'`, `git clone '<ssh url>' .` - in a read only textarea
  as high as its content (`<FileLine multiline>`, `agents-md-project-clone`, `textarea-resize` skill) with the copy
  button on its right (`agents-md-project-clone-copy`).
- first column of the table of md files (`agents-md-project-sync-${md_file}`): black and white "X" (`SyncX.tsx`) for an
  md file not in sync with its `snippets` (`GET /agents_md/project/sync`, tooltip: what is listed but not in the file,
  what is in the file but not listed), nothing when in sync, "?" when matcher didn't answer. Loaded with the project
  and again after every "Save" of the editor
  `ProjectTab.tsx` + `ProjectTab.css`: one project, the one from the url (`?t=project&project=github.com:owner__repo.git`),
  `GET /agents_md/project`. Table of its md files: columns "md file" and "snippets".
  On the right of every md file an icon link (`agents-md-project-md-file-abs-${md_file}`, `target="_blank"`,
  `file://` + absolute path): pointer over it shows the popup "Copy | Open link" of `<link-popup>` (`link-popup`
  skill, the element of the page loaded by `js/github.js`) with the absolute path of the md file - "Copy" puts the
  path in the clipboard (`showPathPopup()` of `ProjectTab.tsx`, shown by hand with `show()`: a path is not an http
  url, so the filter of `js/github.js` doesn't see it).

- button "Edit / add md file" (`agents-md-project-edit`): the same modal as "Edit" of the tab "Projects"
  (`ProjectEditor.tsx`, shared by both tabs) - directory + md files. The modal loads the project again before
  showing the form (`snippets` of md files are sent back as received - old ones must not overwrite saved ones).
- column "md file": every row is a link. Click puts the file in the url (`&md=AGENTS.md`, `urlState.ts`) and
  the tabs with the file are shown under the table (`MdFileEditor.tsx` + `MdFileEditor.css`).
  `md` not listed in the project (left in the url from another project): nothing is shown.
- editor (no tabs around it): whole file in `<ace-editor lang="markdown">` (`ace-editor-web-component` skill, the
  component is loaded in `index.html`), loaded with `GET /agents_md/project/md_file`, free to edit.
  Above it the dropdown "syntax" (`agents-md-md-file-syntax`): highlighting of the editor, `md` by default, then
  `python` and others (`SYNTAXES` of `MdFileEditor.tsx`). Only the colours change. Kept in the url
  (`useEditorParams` of `urlState.ts`): `&syntax=python`, the default `md` = no param in the url
- md file listed in the project but not on the disk yet (`GET` gives `404` + `missing: true`): opened as a new empty
  file with a note (`agents-md-md-file-missing`), "Save" is active at once and creates the file with its directory
  (`PUT` with `"md5": null`)
- not saved changes are tracked: "dirty" = content of the editor differs from what was loaded / saved last
  (visible only as the active button "Save". Which file is opened: the selected row of the table above)
- dirty = **navigation locked** (also after "Apply" / "insert" / "remove" of the box "Matching snippets", they change
  the content of the editor), until "Save" / "Pull" / undoing all edits. Padlock (monochrome svg,
  `agents-md-md-file-save-padlock`) on the button "Save" (`data-locked="true"`).
  - reload, closing the tab, link to another page: native "Leave site?" dialog of the browser (`beforeunload`)
  - navigation inside the page changing `t` / `project` (other tab, other project, back button):
    `confirm()`, "Cancel" stops it, "OK" = changes are lost: unlocked and the file is loaded from the disk
    again (like "Pull"), so the way back shows the saved state (`navigate` event of the Navigation API - browser without it: not locked).
    Other params (`syntax`, filters ...) change freely, **also `md`** - another md file of the same project, see
    "More md files of one project: one editor each" below.
  - list of snippets different from the json alone (no edit of the content) doesn't lock
- button "Save" (`data-testid="agents-md-md-file-save"`, gcp-css): `position: fixed` in the right bottom corner of
  the screen, **active only when dirty**. `PUT /agents_md/project/md_file` with the content of the editor and `md5`
  of the version which was loaded. Label "Saved" until the next edit.
- button "Pull" (`data-testid="agents-md-md-file-pull"`) next to "Save": loads the file from the disk again
  (`GET /agents_md/project/md_file`), content of the editor is replaced. Not on one click:
  1. popconfirm (`popover-react-popconfirm` skill, `/lib/popover/popover.css`): "Yes, pull"
     (`agents-md-md-file-pull-yes`), "No" / click outside / Esc cancel
  2. only when dirty: modal (`agents-md-md-file-question`) asks once more, because not saved changes would be lost

### More md files of one project: one editor each

Links of the column "md file" of the table (`agents-md-project-md-file-${md_file}`) work **without** the confirm
"AGENTS.md has changes which are not saved. Leave anyway?", also when the opened md file has not saved changes.

How it was before, and why it asked: there was one `<MdFileEditor>` for the whole project, given the md file from
the url (`md`). A click on another md file changed its prop `md_file`, the editor loaded that file into the same
`<ace-editor>` - not saved content of the previous one was gone. So a change of `md` had to be treated as leaving:
the lock of navigation of `MdFileEditor.tsx` watched params `t` / `project` / `md` and asked.

How it is done now - nothing is switched off for those links (no class / attribute which disables the lock: it
would only hide the loss of the changes). Going to another md file simply **is not leaving anymore**:

1. **one editor per md file, kept mounted** (`ProjectTab.tsx`): state `opened` = md files opened since the project
   was loaded (the current `md_file` is added by an effect, emptied when the project changes). For each of them
   one `<MdFileEditor>` is rendered in its own wrapper (`key` = md file, `agents-md-project-editor-${md_file}`).
   Only the wrapper of the md file from the url is visible, the rest have `display: none`. A hidden editor keeps
   everything: content of `<ace-editor>` (with undo), `dirty`, md5 of the loaded version, the list of the box
   "Matching snippets". Its fixed buttons ("Pull", "Save") and its floating box are hidden with it.
   An md file never opened has no editor: it is mounted (and its file loaded) on the first click.
2. **`md` taken out of the lock** (`MdFileEditor.tsx`, effect with `beforeunload`): `leaving` is counted only from
   params `t` / `project`. A change of `md` passes without a question - there is nothing to lose.
3. **the lock still works for every editor, also a hidden one**: each mounted editor with not saved changes has its
   own `beforeunload` + `navigate` listener. Leaving the tab / project asks about every such file by its name
   (the message starts with the md file), the first "Cancel" stops the navigation and the rest don't ask
   (`e.defaultPrevented`). Reload / closing the page: one native dialog.
4. **"● not saved" in the table** (`agents-md-project-unsaved-${md_file}`, `ProjectTab.css`): a hidden editor would
   keep its changes out of sight, so `MdFileEditor` reports `dirty` up (`onDirty` prop) and `ProjectTab.tsx`
   (state `unsaved`, by md file) marks the link of every md file with not saved content.
5. `onSnippetsSaved` of every editor updates the row of **its own** md file in the table (not the opened one).

Consequences:

- `data-testid` of things inside the editor (`agents-md-md-file-...`) repeat once per mounted editor: scope them
  with `agents-md-project-editor-${md_file}`.
- `id` of `<ace-editor>` is unique per md file (`agents-md-md-file-editor-AGENTS_md`): the component refuses a
  repeated id ("Duplicate ace-editor ID detected").
- md file removed from the project ("Edit / add md file"): its editor is unmounted, with what was not saved in it.
- another project, another main tab ("OK" in the confirm), reload: all editors are gone, the next opening loads
  the files from the disk.

Related, the same lock: "Cancel" of the confirm after a click on a **main tab** used to leave the page showing the
(empty) clicked tab while the url and React stayed on "Project". The vanilla-tabs click listener of `js/github.js`
(on `<body>`) switched the `active` classes of the React `<Tabs>` markup too, and React - whose state didn't
change - never repaired them. Fixed in `/pages/tabs/Tabs.tsx`: a plain click on a tab button doesn't propagate out
of React (`e.stopPropagation()`).

### Delete mode

`?t=project&project=...&delete=true`, `ProjectDelete.tsx`. The same page, used to delete the project:

- alert on the top (`agents-md-project-delete-alert`, `alert-webcomponent` skill) with "Leave delete mode"
  (`agents-md-project-delete-leave`)
- no "Edit / add md file", no sync flags, the editor is read only. The table says how many snippets are left in which md
  file (`agents-md-project-remaining-${md_file}`)
- "Matching snippets": only snippets found in the md file, only "remove" and "highlight". "remove" (at once, no popconfirm)
  writes the md file **at once**: `PUT /agents_md/project/md_file?delete=true`, with the regular save sequence. The
  snippet stays on the list in the json
- red "Delete" (`agents-md-project-delete`) in the place of "Save". Disabled while text of any matching snippet (listed or
  not) is in any md file of the project - tooltip says which (`agents-md-project-delete-tip`). Checked by the server:
  `DELETE /agents_md/project?dryrun=true`, again after every "remove" / "Pull"
- "Delete" opens a modal (`agents-md-project-delete-modal`) with the list of what will happen. Its "Delete"
  (`agents-md-project-delete-yes`) is the only one which deletes, then the tab "Projects" is opened

Restore: `ai agents_md -- new_project` in the repository (at once, the page of the project is opened), or the form
"New project" with the same git url. Then "insert" of the rows "not in md file" fills the md files again.

### Matching snippets of the md file

`MdFileSnippets.tsx` + `MdFileSnippets.css`, rendered by `MdFileEditor.tsx` while a file is in the editor.
Purpose: go through the snippets found in the md file and bring the md file and each snippet in sync.

- floating box on the right (`agents-md-md-file-snippets`, `<Modal backdrop={false}>` of
  `popover-react-non-modal-dialog` skill), moved by dragging its header (`agents-md-md-file-snippets-handle`)
- list: only snippets **matching** the content of the editor - matcher found a position and `similarity` >=
  `similarity_threshold_percentage` of `../config.json` (loaded live with every match)
- match = `POST /agents_md/matcher` with `content` of the editor (not the file on the disk, so line numbers are
  always the ones of the editor). Run: file loaded / pulled, after every applied diff, button "Refresh"
  (`agents-md-md-file-snippets-refresh`), and before a diff is opened when the editor was edited since the last match
- click on a row (`agents-md-md-file-snippets-item-${snippet}`): modal above everything
  (`agents-md-md-file-snippets-diff`) with `<MonacoDiff resolve>`:
  - left: part of the md file - 5 lines above + chunk + 5 lines below. Chunk = lines `similarity_start` -
    `similarity_end` (exactly what matcher matched). Cut by `cutMd()` of `cutMd.ts`
    (`before + above + chunk + below + after === content`)
  - right: the same 5 lines above + body of the snippet (`GET /agents_md/snippet`) + the same 5 lines below
  - the user makes both sides the same, then "Apply" (`agents-md-md-file-snippets-diff-apply`).
    "Cancel" / x / Esc: nothing is changed
- "Apply":
  1. resolved text without the context differs from the body of the snippet: the snippet is saved as the form of
     a snippet saves it (`../CHANGE_SNIPPET_CONTENT.md` "Save in two steps", description and tags kept):
     dry run (`PUT /agents_md/snippet`, `"propagate": "dryrun"`). Then always (also when no md file
     of any project lists the snippet) the diff is replaced with the list of those md files (`<SnippetPropagate>`,
     `agents-md-md-file-snippets-diff-plan`): "Back to the diff" (`agents-md-md-file-snippets-diff-back`) or
     "Proceed: save snippet and update N md file(s)" (`agents-md-md-file-snippets-diff-proceed`) - the real run
     (`"propagate": true`). Its list of what really happened stays in the modal
     (`agents-md-md-file-snippets-diff-done`) until "Close" (`agents-md-md-file-snippets-diff-close`)
  2. the part of the md file is replaced with the resolved text **in the editor only** (dirty) - the md file is saved
     with "Save", through the save sequence below
- every row says if the snippet is **in sync** with the content of the editor as it is now (`data-sync`):
  not by `similarity` - body of every matching snippet is fetched (`GET /agents_md/snippet`) and compared with `===`
  against the chunk of the md file (center piece of `cutMd()`), the same two texts the diff shows.
  Green "in sync" = equal (the diff would have no differences), orange "differs" = not.
  Kept current: match runs again after every applied diff and 700 ms after the last edit in the editor.

#### List of snippets of the md file (`snippets` in the json of the project)

The list of the box is what gets saved as `md_files[].snippets` of that md file in the json of the project.
List = snippets from the json + added - removed. **Matching alone doesn't put a snippet on the list** (that is
what the X of the tabs "Projects" / "Project" checks). Kept **in memory only**, like the content of the editor.

Every row has a state (`data-state`, row `agents-md-md-file-snippets-row-${snippet}`): thick left border + label.

| state        | colour | on the list | in md file | buttons                   |
| ------------ | ------ | ----------- | ---------- | ------------------------- |
| `listed`     | green  | yes         | yes        | diff, remove              |
| `not_listed` | amber  | no          | yes        | add, diff, remove         |
| `missing`    | red    | yes         | no         | insert, remove            |
| `removed`    | grey   | -           | -          | undo (removed, not saved) |

- `missing` and not in the library anymore (`GET /agents_md/snippet` answers `404`): marked "not in library", the only
  button is "delete" (`agents-md-rows-delete-${snippet}`) - takes the path off the list, saved with "Save"

- rows found in the md file also have the badge `✓ in sync` / `≠ differs` (text of the md file === body of the
  snippet, see above)
- `•` after the name: the state of the row on the list differs from the json on the disk - "Save" needed
- "add" (`agents-md-md-file-snippets-add-to-list-${snippet}`): only on the list, the text is in the md file
  already
- "undo" (`agents-md-md-file-snippets-undo-${snippet}`): back on the list as it was. Text cut out of the editor by
  "remove" stays cut (Cmd+Z in the editor)
- "remove" in every row not removed yet (`agents-md-md-file-snippets-remove-${snippet}`): popconfirm (`popover-react-popconfirm` skill,
  one for all rows, `agents-md-md-file-snippets-remove-yes` / `-no`). "Yes": chunk of the snippet is cut out of the
  content of the editor (dirty), the row stays grey as "removed" and is not on the saved list.
- "Add snippet" in the footer (`agents-md-md-file-snippets-add`): popup on the whole screen (`SnippetPicker.tsx`,
  `agents-md-picker`) with the filters of the tab "Snippets" (`SnippetFilters.tsx`, shared with `SearchTab.tsx`,
  state in `useState`, not in the url) and the table of results with one button "add"
  (`agents-md-picker-add-${snippet}`). Rows of snippets already on the list are grey + bold there.
  Added snippet: red row "not in md file".
- "insert" in a row "not in md file" (`agents-md-md-file-snippets-insert-${snippet}`): put the cursor in the editor
  on the line the snippet should go **above** (no cursor / editor not ready: end of the file), then press. The same
  diff modal as "diff": left = 5 lines above the cursor line + 5 from it down, right = the same with the body of
  the snippet between (empty lines added around). "Apply" as always: editor only, changed body saves the snippet.
  Cursor: `getEditor().getCursorPosition()` of `<ace-editor>` (prop `getLine` of `MdFileSnippets.tsx`).
- editor of the md file has two tabs (`<Tabs>` of `/pages/tabs/Tabs.tsx`): "edit" (`agents-md-md-file-tab-edit`,
  the `<ace-editor>`) and "preview" (`agents-md-md-file-tab-preview`): content of the editor rendered as markdown by
  `<zero-md>` (`agents-md-md-file-preview`). Both through ContentBridge (see "Content bridge" below). "highlight" of
  "Matching snippets" marks the lines in both: exact lines in the editor, blocks touched by them in the preview.
- button "highlight" of a row found in the md file (`agents-md-rows-highlight-<snippet>`, next to "edit"): marks
  the lines of its match in the editor (`onShow`), pressed again: unmarks. Replaces the old checkbox "highlight"
  (hover over a row marked the lines - impractical, the marks followed the pointer)
- lines of the md file which are in no matching snippet (`uncovered()` of `cutMd.ts`, empty lines at the edges
  skipped): one inert line each, between the rows in the order of the file (`agents-md-rows-gap-<first>-<last>`),
  pale violet with a dashed left edge, with the label "lines 8-9 · not in any snippet" and "highlight"
  (`agents-md-rows-gap-highlight-<first>-<last>`). Not counted by the status bar.
  Props `gaps` / `onGap` of `<SnippetRows>`
- button "edit" of every row (`agents-md-rows-edit-<snippet>`): popconfirm, "Yes, edit" goes (same browser tab) to
  the form "edit" of the snippet in the tab "Snippets"
- gcp-css checkbox in the line of "+ add snippet", on the left (prop `addStart` of `<SnippetRows>`), off by
  default, remembered in `localStorage` (one choice for all projects), explained by a dark tooltip:
  - "insert now" (`agents-md-md-file-snippets-insert-now`): "insert" puts the snippet above the line of the cursor
    at once (the same text the right side of the diff would have), without the diff modal. Editor only, as "Apply".
- after every "insert" (with the diff or "insert now") the cursor of the editor is moved under the inserted snippet:
  one empty line below it and then the next line (`lineAfter()` of `MdFileSnippets.tsx`, second param of `onApply`),
  so the next "insert" puts its snippet right under the previous one
- red "not in md file" also: snippets from the json which matcher doesn't find in the md file anymore
- saving: "Save" of `MdFileEditor.tsx` sends the list as `snippets` of the same `PUT /agents_md/project/md_file` -
  the server writes it to the json only when the md file itself was saved (`../express/ENDPOINTS.md`).
  List different from the json = "not saved": "Save" is active also when the content was not edited
  (e.g. after "add").
- file loaded / pulled / saved: added and removed are forgotten, the list starts again from the json

"insert" with the checkbox "insert now" (not with the diff modal): the page is first scrolled to the cursor of the editor (middle of the
screen, `revealCursor()` of `MdFileEditor.tsx`), 0.2 sec later the snippet is put there. Under the main tabs
there are 200px of empty room (`agents_md_bottom_room`), so also the end of the editor can be brought up.

#### Overlapping snippets

More than one snippet can match the same lines of the md file (versions of a snippet for different projects, a
bigger snippet and a smaller part of it). Rule: `../matcher/MATCHER.md` "Overlapping snippets" - of two overlapping
snippets only one can be on the list, the other one is excluded and not counted by "in sync".

Matching snippets connected through shared lines (lines of the match, `similarity_start` - `similarity_end`) are
drawn as one box - an overlap group (`agents-md-md-file-snippets-group-${first line}-${last line}`). `a`-`b` and
`b`-`c` overlapping gives one group of three, also when `a` and `c` share nothing. Derived on every match, nothing
is stored: the choice is only what is on the list.

Header of the group + colour of its border (`data-state`):

| state      | colour | header                                     |
| ---------- | ------ | ------------------------------------------ |
| `resolved` | green  | `resolved: a.md + c.md listed, 1 excluded` |
| `open`     | amber  | `1 of 3 needs decision`                    |
| `conflict` | red    | `conflict: 2 listed snippets overlap`      |

Rows of a group: the same rows as above (diff, remove ...), with a small bar showing the lines of the match on the
scale of the lines of the group, and extra states:

| state        | colour | meaning                                              | button |
| ------------ | ------ | ---------------------------------------------------- | ------ |
| `listed`     | green  | on the list                                          |        |
| `not_listed` | amber  | "needs decision": no listed snippet covers its lines | pick   |
| `excluded`   | grey   | not on the list, "covered by" a listed one: ignored  | swap   |
| `conflict`   | red    | on the list together with an overlapping listed one  | keep   |

- "pick" / "swap" / "keep" (`agents-md-md-file-snippets-use-${snippet}`, `data-action` = the label) do the same: the
  snippet goes on the list, **listed snippets overlapping it go off the list in the same click**. Snippets not
  overlapping it are not touched (`a` and `c` can be both in use). So after any click no two listed snippets
  overlap - plain checkboxes would allow that, radios would not allow `a` + `c`.
- only the list changes (saved with "Save"), nothing in the md file. Excluded rows stay, "swap" changes the choice
  any time.
- labels are short, the explanation (also: which snippets go off the list) is in a tooltip of the button
  (`popover-react-tooltip` skill, `popover="hint"`, shown on hover by `/lib/popover/popover.js`)
- "conflict" can't be made here, only by editing the json by hand

### `<SnippetRows>` and the tab "Lab"

`SnippetRows.tsx`: the list of snippets of an md file as a component of its own. Only presentation: it gets rows,
derives everything from them, reports what the user did. Full description (props, states, buttons, exported
helpers): its top comment. **The box "Matching snippets" draws its list with it** (`MdFileSnippets.tsx` builds the
rows and handles `onAction` / `onAdd` / `onHover` / `getBody`).

WARNING: the sections "List of snippets of the md file" and "Overlapping snippets" above were written for the list
the box drew itself. What they say about the meaning of states and buttons still holds; what they say about looks
(colours of rows, header of a group, legend icon, "•") and their `agents-md-md-file-snippets-*` test ids of rows and
buttons is replaced by this component: rows `agents-md-rows-row-${snippet}`, buttons
`agents-md-rows-${action}-${snippet}` (add, pick, swap, keep, diff, insert, remove, undo),
`agents-md-rows-add-snippet`, `agents-md-rows-status`. Still of the box: popconfirm of "remove", diff modal,
picker, threshold, "Refresh", link "open these in Snippets".

One row = one line, one channel = one meaning:

| channel                 | meaning                                                                                     |
| ----------------------- | ------------------------------------------------------------------------------------------- |
| background              | plain: the row counts. Grey hatched + faded: ignored (excluded / removed)                   |
| left edge               | verdict: green fine, red needs action, grey ignored                                         |
| lights "list" / "\*.md" | on `"snippets": []`? text found in the md file? Full = yes. Both full: joined by a line     |
| floppy disk "save"      | place on the list saved to the json: green yes, red no                                      |
| "≠" / "✓"               | text in the md file differs from / equals the snippet - only for rows on the list           |
| bracket (right margin)  | rows of one overlap group. Green resolved, red needs decision / conflict                    |
| map (left)              | one bar per snippet on the scale of the lines of the md file, overlapping bars side by side |

Above the rows: status bar (`agents-md-rows-status`, `data-in-sync`) - green "in sync" or red with a chip per
reason (to decide, in conflict, not in md file, differ, not saved), always derived from the rows, hover over a chip
lights its rows - and a compact legend. Under the rows: "+ add snippet" (`onAdd`), on the left of it content of the
prop `addStart`. All explanations: dark tooltips
(`popover-react-tooltip` skill), no `title` attributes. Body of a snippet: tooltip on the left of the component
while the pointer is over its row.

Tab "Lab" (`SnippetRowsLab.tsx`, `?t=lab`, `agents-md-lab`): the component driven by hand, no server.
State of the left column is in the url (`w`, `n`, `y`, `useLabParams` of `urlState.ts`).

- left: rows - name (`SnippetNameSelect.tsx`: choose from examples or type a new one), listed, in md file, lines,
  similarity, in sync / differs, not saved - presets, "+ row", "clear", "reset". Derived state of a row is shown
  read only
- middle: board - the md file as a rectangle, every row a bar: top / bottom edge dragged = first / last line,
  middle dragged = the whole bar moved (up / down by lines, aside by pixel - aside is only for the eyes)
- right: the component and a log of its `onAction` / `onAdd` / `onHover`
- the snippet under the pointer is marked in all three columns, its lines get an amber band on the board (what
  the Ace editor would highlight)

Under it block "Interface" (`BridgeLab.tsx`, `agents-md-bridge-lab`): ContentBridge driven by hand, no server.
Ranges and the opened tab are in the url (`ih`, `it`, `useBridgeLabParams` of `urlState.ts`), the content is not
(starts as `bridge/sampleMarkdown.ts`: markdown with cases hard for highlighting of blocks - table, nested list,
code, quote, setext heading, html block, reference link).

- left: textarea with the content (`agents-md-bridge-lab-text`, buttons "sample" / "empty"), counter of
  `onChange` (`agents-md-bridge-lab-changes`), ranges "first - last" (`agents-md-bridge-lab-range-<i>-first`,
  `-last`, `-remove`, "+ range" `agents-md-bridge-lab-range-add`, "clear")
- right: tabs "edit" (`<ace-editor>`, `agents-md-bridge-lab-ace`), "preview" (`<zero-md>`,
  `agents-md-bridge-lab-markdown`) and "interface" (`agents-md-bridge-lab-overview`: name of the interface, the two
  classes implementing it, methods, types, members of the classes - static text, keep it in step with `bridge/`)
- textarea -> `setContent` of the component of the opened tab (also when the tab changes); typing in the editor ->
  `onChange` -> textarea
- selecting text in the textarea adds the range of its lines (on release of mouse / shift + key, the same as the last one: not added)
- ranges with both numbers -> `highlight` of the component of the opened tab, again on every change of them and of
  the tab. Not complete ranges are not sent

### Content bridge

`bridge/ContentBridge.ts`: one interface of the two components which show content - `<ace-editor>`
(`bridge/AceBridge.ts`) and `<zero-md>` (`bridge/MarkdownBridge.ts`). The logic of the UI talks to them only through
it: `setContent(text)`, `getContent()`, `onChange(listener)` (edits of the user, never for `setContent`; markdown:
never), `highlight(ranges, { reveal })`, `getCursorLine()` / `setCursorLine(line)` (1-based; markdown has no cursor:
`undefined` / nothing). `XBridge.of(element)` gives the same instance for an element. `setContent` of `AceBridge` leaves
nothing selected (Ace selects all on assigning).

- `highlight` takes lines exactly as matcher reports them (`similarity_start`, `similarity_end`: 1-based, inclusive).
  Ace marks those lines (marker `agents_md_line_mark`). Markdown has no lines: it marks every top level block
  (paragraph, list, table, code, heading, quote) sharing at least one line with a range - whole blocks, also when
  the range starts / ends inside of one. Empty lines, html blocks and link reference definitions are never marked.
- `<zero-md>` is registered by `bridge/MarkdownBridge.ts` (zero-md 3 from jsdelivr, its parser changed to wrap every
  top level block in `div.agents-md-block[data-agents-md-lines="first-last"]`, `display: contents`). Lines of blocks:
  `blockLines()` of `bridge/markdownBlocks.ts` (tests: `bridge/markdownBlocks.test.ts`). Don't load zero-md with
  `?register` in `index.html`: the plain element knows nothing about lines.
- used by `MdFileEditor.tsx` (tab "Project") and `SnippetEditor.tsx` (form of a snippet). Only what is Ace's alone
  goes through `getAce()` of `AceBridge`: scrolling to the cursor and following its moves (`revealCursor()` of both)

### Button "Prettier": `<PrettierButton>`

`PrettierButton.tsx`: formats the content of an editor with prettier of the repository on the server
(`POST /agents_md/prettier`, `../express/ENDPOINTS.md`) - the same formatting md files of projects get, so
snippets and md files don't differ in details. Separate button, formatting is never hidden in "Save".

```tsx
<PrettierButton
  getContent={() => ace()?.getContent()} // read at the moment of the click, undefined = nothing happens
  onFormatted={(content, changed) => ace()?.setContent(content)}
  filename="AGENTS.md" // optional, extension picks the parser, default "file.md"
  testid="agents-md-md-file-prettier"
/>
```

- request on its way: button disabled + spinner in it
- error: modal with the full message of prettier, the editor is not touched
- the component doesn't know the editor: "dirty" flags etc. are up to `onFormatted` of the caller
- used: bar of fixed buttons of `MdFileEditor.tsx` (in memory only, saved with "Save" - the save sequence below),
  footer of the modal of `SnippetEditor.tsx`, left of the save button (body sent without the padding of the editor)
- a new editor which needs formatting: use `<PrettierButton>`
- `data-testid`: `[testid]`, `[testid]-error`, `[testid]-error-message`, `[testid]-error-close`

### Save sequence

The server side is described in `../express/ENDPOINTS.md` "Save sequence". **Every future way of saving a file from
this UI has to follow the same logic** - a file on the disk is never overwritten blindly:

1. loading (`GET`) gives `content` + `md5`. The `md5` is kept next to the edited content.
2. "Save": `PUT` with the content and that `md5`
3. `200`: saved. `md5` of the response replaces the kept one (the next save needs it), not dirty anymore.
4. `409` with `changed: true`: somebody changed the file on the disk after it was loaded here - **nothing was saved**.
   Modal on the whole screen (`/lib/popover/PopoverModal.tsx`, `popover-react-modal-dialog` skill,
   `agents-md-md-file-conflict`) with `<MonacoDiff resolve>` (`monaco-wc-react` skill, npm package
   `composite-monaco-diff`, Monaco itself is downloaded by it at runtime):
   - left: file on the disk now (`content` of the `409`), right: content of the editor
   - the user makes both sides the same: arrows in the margins copy a block to the other side, both sides can be
     typed in. Below: how many differences are left (`agents-md-md-file-conflict-status`).
   - above the diff: buttons "Previous difference" / "Next difference" (`agents-md-md-file-conflict-previous`,
     `agents-md-md-file-conflict-next`) - `goToDiff()` of the diff editor of Monaco, cursor jumps to that difference
   - "Cancel" / x / Esc (`agents-md-md-file-conflict-cancel`): nothing, edits stay in the editor, still dirty.
     "Pull" gets the version from the disk instead.
5. both sides the same: "Save resolved" (`agents-md-md-file-conflict-save`) is active. `PUT` with the resolved text
   and **`"md5": "resolved"`** - the server doesn't check the file on the disk then. The resolved text becomes the
   content of the editor.

`"md5": "resolved"` is **reserved for point 5**: it is sent only by `saveResolved()` of `MdFileEditor.tsx`, only with a
text which went through the diff. Never add another place sending it (it switches the protection off) - any other
save sends the md5 it keeps.
