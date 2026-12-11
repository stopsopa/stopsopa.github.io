# agents_md UI

UI for the `/agents_md/...` endpoints of the local dev server (`../express/ENDPOINTS.md`).
Open `/pages/ai/xx/agents_md/ui/index.html` on the dev server.
Entry: `agents_md.entry.tsx` (bundled to `/dist/agents_md.entry.bundle.js` + `.css`).

## Status of the matcher process

Badge above the tabs (`MatcherStatus.tsx` + `MatcherStatus.css`, `data-testid="agents-md-matcher-status"`):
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
  watch -n 1 "ps -axo pid,rss,etime,command | grep '[/]abs/path/.../matcher/target/release/matcher' | awk '{printf \"pid %s   mem %.1f MB   up %s   %s\n\", \$1, \$2/1024, \$3, \$4}'"
  # pid 48606   mem 3.2 MB   up 00:12   /abs/path/.../matcher/target/release/matcher
  ```

  (memory = rss of the process in MB, `up` = how long it lives. `[/]`: grep doesn't find itself. `watch` on macOS: `brew install watch`)

- button `stop` next to the badge (`data-testid="agents-md-matcher-stop"`, only while running):
  `POST /agents_md/matcher/stop` - the process ends now, with exit 1. The next request of any tab starts it again.

How long the process stays in the background: env var `AGENTS_MD_MATCHER_KEEP_ALIVE_SEC` (seconds, `.env`,
default `60`). Every request to matcher restarts the countdown. New value needs restart of the server and stop of
the running process (`../express/ENDPOINTS.md` "Matcher process").

## config.json

`../config.json` (`../CONTEXT.md` "config.json") is loaded by the browser live - `config.ts`, plain `fetch` of
`/pages/ai/xx/agents_md/config.json`, not bundled, no cache.

Tab "Matcher" loads it with every "Run matcher" (edit the file, run again - new value is used, no build, no reload):

- `similarity_threshold_percentage` - snippet is **matching** the md file when its `similarity` is equal or higher.
  Matching rows are green with `yes` in the column "matching", the rest grey with `no` - also snippets for which
  matcher found a position, but with lower similarity (click on the row still shows that position).
- above the table: the threshold used and how many snippets match (`data-testid="agents-md-threshold"`)
- file missing / not a json / value not an integer 0 - 100: error instead of the result

## Tab "Projects"

`ProjectsTab.tsx` + `ProjectsTab.css`, endpoints `/agents_md/project...` (`../express/ENDPOINTS.md` "Projects").

- table of all projects (`GET /agents_md/project/list`, loaded when the page is opened + button "Refresh"):
  name, directory (tooltip: absolute path), md files, buttons "Edit" / "Delete"
- "Create" / "Edit": one modal (`/lib/popover/PopoverModal.tsx`)
  - create: field "git url" (ssh or https form), below it live the name of the project it gives
    (`normaliseGitUrl()` of `../lib/projectName.ts` - the same function the server uses)
  - edit: name can't be changed
  - "directory of the project": relative to `AGENTS_MD_WORKDIR` or absolute
  - "md files": rows with a path relative to the directory of the project (`AGENTS.md`, `docs/MY_FILE.md`),
    "Add md file" / "Remove". `snippets` of a row are not edited yet - sent back as received.
- "Delete": after `confirm()`, removes only the json file of the project

## Tab "Project"

`ProjectTab.tsx` + `ProjectTab.css`: one project, the one from the url (`?t=project&project=github.com:owner__repo.git`),
`GET /agents_md/project`. Table of its md files: columns "md file" and "snippets".

- column "md file": every row is a link. Click puts the file in the url (`&md=AGENTS.md`, `urlState.ts`) and
  the tabs with the file are shown under the table (`MdFileEditor.tsx` + `MdFileEditor.css`).
  `md` not listed in the project (left in the url from another project): nothing is shown.
- tabs: `<Tabs>` of `/pages/tabs/Tabs.tsx` (`vanilla-tabs` skill, React mode). Only one for now:
  - "editor": whole file in `<ace-editor lang="markdown">` (`ace-editor-web-component` skill, the component is
    loaded in `index.html`), loaded with `GET /agents_md/project/md_file`, free to edit
- not saved changes are tracked: "dirty" = content of the editor differs from what was loaded / saved last
  (`- not saved` next to the name of the file, `data-testid="agents-md-md-file-dirty"`)
- button "Save" (`data-testid="agents-md-md-file-save"`, gcp-css): `position: fixed` in the right bottom corner of
  the screen, **active only when dirty**. `PUT /agents_md/project/md_file` with the content of the editor and `md5`
  of the version which was loaded. Label "Saved" until the next edit.
- button "Pull" (`data-testid="agents-md-md-file-pull"`) next to "Save": loads the file from the disk again
  (`GET /agents_md/project/md_file`), content of the editor is replaced. Not on one click:
  1. popconfirm (`popover-react-popconfirm` skill, `/lib/popover/popover.css`): "Yes, pull"
     (`agents-md-md-file-pull-yes`), "No" / click outside / Esc cancel
  2. only when dirty: modal (`agents-md-md-file-question`) asks once more, because not saved changes would be lost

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
