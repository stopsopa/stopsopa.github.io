# agents_md endpoints

Endpoints of the local dev server (`server.ts`) for the snippet matcher
(`../matcher/MATCHER.md`). They exist only on the dev server, not on GitHub Pages.

## How it is wired

- `index.ts` - `express.Router({ caseSensitive: true, strict: true })` with all agents_md routes
- `matcher.ts` - handler of `/matcher`
- `matcherStatus.ts` - handler of `/matcher/status`
- `matcherStop.ts` - handler of `/matcher/stop`
- `matcherCompare.ts` - handler of `/matcher/compare`
- `snippet/index.ts` - router of `/snippet` (CRUD), one module per http verb next to it:
  `snippet/get.ts`, `snippet/post.ts`, `snippet/put.ts`, `snippet/delete.ts`,
  and `snippet/search.ts` (`/snippet/search`), `snippet/tags.ts` (`/snippet/tags`), `snippet/dirs.ts` (`/snippet/dirs`),
  `snippet/paths.ts` (`/snippet/paths`)
- `project/index.ts` - router of `/project` (CRUD of projects, section "Projects" at the end), one module per http
  verb next to it: `project/list.ts` (`/project/list`), `project/get.ts`, `project/post.ts`, `project/put.ts`,
  `project/delete.ts`, and `project/mdFileGet.ts`, `project/mdFilePut.ts` (`/project/md_file`). Shared logic: `lib/projectFile.ts`. The matcher process is involved only in `/project/list?sync=1` (cmd `projects`), `/project/sync` (cmd `project`, `project/sync.ts`) and `/project/search` (cmd `projects_search`, `project/search.ts`).
- `lib/` - directory for libraries of this express setup: shared modules used by handlers
  (not handlers, not routes - those live next to `index.ts`). New shared logic goes there.
  - `lib/matcherClient.ts` - `matcherRequest()`: **the only way handlers talk to matcher** - json over a unix
    socket to the matcher process (see "Matcher process" below). Used by all endpoints except `/snippet/paths`.
  - `lib/snippetFile.ts` - `HttpError` + `sendError()` (common catch block of handlers), helpers of `/snippet/paths`
  - `lib/snippetsSync.ts` - `withSnippetsSync()`: `?sync=1` of `/snippet/search` and `/matcher`
  - `lib/snippetsDir.ts` - `getSnippetsDir()`: reads and validates env var `AGENTS_MD_STORAGE/snippets`
- `server.ts` (project root) mounts the router with one line:

  ```ts
  app.use("/agents_md", agentsMdRouter);
  ```

  so every route of `index.ts` is available under `/agents_md/...`.
  server.ts runs the `.ts` files directly (node native type stripping), no build needed - just restart the server
  after changing them.

- UI: `../ui/index.html` + `../ui/agents_md.entry.tsx` (bundled to `/dist/agents_md.entry.bundle.js` + `.css`),
  open `/pages/ai/xx/agents_md/ui/index.html` on the dev server.

## Env var AGENTS_MD_STORAGE/snippets

Directory with snippets used by **all** endpoints (usually `pages/ai/xx/agents_md/snippets`, but can be any directory).

- absolute path or relative to `AGENTS_MD_WORKDIR`, has to exist and be a directory
- **all `AGENTS_MD_*` env vars are required and checked when `server.ts` starts**: `index.ts` does it when the
  module is loaded (`lib/envCheck.ts`, `../CONTEXT.md` "Env vars") - importing the router is enough. With
  a missing / wrong one it throws, the server doesn't start and lists all the problems.
  Exception: CI (env var `CI`) - the problems are only printed, the endpoints answer `500` there.
- still read on every request too
- given to the matcher process (env var of the same name) when it is started. The process reads it only on its
  start, so after changing the value restart the server **and** stop the process (see "Matcher process")
- every path of a snippet returned by endpoints (`/matcher` `list[].snippet`, `/snippet` `meta.relative_path`)
  is relative to this directory, and that is the form `/snippet` takes in `file`

## Matcher process

Handlers don't execute any command. They send json to the **matcher process** over a unix socket
(`lib/matcherClient.ts`, built on `createClient()` of `/bash/socket/socket_on_demand/onDemandSocket.ts`)
and return its answer. Matcher keeps all snippets parsed in memory, in sync with the disk
(`../matcher/MATCHER.md` "State in memory"), so nothing is read again on every request.

- nobody starts the process by hand: the first request starts the binary `../matcher/target/release/matcher`
  (has to be compiled: `xx compile` in `../matcher`, otherwise `500` with that hint), it stops itself after
  `AGENTS_MD_MATCHER_KEEP_ALIVE_SEC` seconds without requests, the next request starts it again
- where the files of the process are - env vars (`.env`), read on every request like `AGENTS_MD_STORAGE/snippets`.
  The matcher binary and `../matcher/request.sh` read the very same ones, so everybody talks to the same process:

  | env var                    |                                               |
  | -------------------------- | --------------------------------------------- |
  | `AGENTS_MD_MATCHER_SOCKET` | required. Unix socket                         |
  | `AGENTS_MD_MATCHER_LOCK`   | required. Lock file of the process            |
  | `AGENTS_MD_MATCHER_LOG`    | required. Log of the process: start / stop,   |
  |                            | invalid snippets, changes seen by its watcher |

  and how long it lives:

  | env var                            |                                                                           |
  | ---------------------------------- | ------------------------------------------------------------------------- |
  | `AGENTS_MD_MATCHER_KEEP_ALIVE_SEC` | seconds, default `60` (default of the process). The process stops that    |
  |                                    | long after the last request. Given to the process only when it is started |

  ```bash
  AGENTS_MD_MATCHER_SOCKET="var/matcher/matcher.sock"
  AGENTS_MD_MATCHER_LOCK="var/matcher/matcher.lock"
  AGENTS_MD_MATCHER_LOG="var/matcher/matcher.log"
  AGENTS_MD_MATCHER_KEEP_ALIVE_SEC="300"
  ```

  New value of `AGENTS_MD_MATCHER_KEEP_ALIVE_SEC`: restart the server **and** stop the running process
  (the running one keeps the value it was started with).

  Relative values are relative to the working directory of `server.ts` (root of the project). Keep the path of the
  socket short: the system limits it to ~100 characters.

- **matcher is the one who writes snippets** (`POST` / `PUT` / `DELETE /agents_md/snippet` only forward),
  and it watches the directory for changes made by hand
- endpoint -> request sent to matcher (`cmd`, described in `../matcher/MATCHER.md` "Requests"):

  | endpoint                         | `cmd`                                  |
  | -------------------------------- | -------------------------------------- |
  | `GET/POST /agents_md/matcher`    | `match` (+ `snippets` with `?sync=1`)  |
  | `GET /agents_md/snippet`         | `get`                                  |
  | `POST /agents_md/snippet`        | `create`                               |
  | `PUT /agents_md/snippet`         | `update`                               |
  | `DELETE /agents_md/snippet`      | `delete`                               |
  | `POST /agents_md/snippet/search` | `search` (+ `snippets` with `?sync=1`) |
  | `GET /agents_md/snippet/tags`    | `tags`                                 |
  | `GET /agents_md/snippet/dirs`    | `dirs`                                 |

- answer of matcher with `error` + `status` becomes a response with that http status
- after `xx compile` the running process is still the old binary. Stop it (or wait `AGENTS_MD_MATCHER_KEEP_ALIVE_SEC`):

  ```bash
  # with the env vars above exported, from the root of the project
  echo '{"cmd":"stop"}' | /bin/bash pages/ai/xx/agents_md/matcher/request.sh
  ```

## `left_sec` in every response

Every response of an endpoint which talks to matcher (all except `/snippet/paths`, `/matcher/status`,
`/matcher/stop`), also the ones with `error`, has top level `left_sec`: seconds to the idle stop of the matcher
process. The request just restarted the countdown of the process, so it is the whole
`AGENTS_MD_MATCHER_KEEP_ALIVE_SEC` (`60` when not set). Added by `matcherRequest()` of `lib/matcherClient.ts`.

The UI counts down from the last `left_sec` it received (`../ui/UI.md`) instead of polling `/matcher/status`.

## `tags` and `errors` in every response

Snippets can have tags (`tags` in the metadata section, which is yaml: a sequence or one line `tags: a, b`,
see `../matcher/MATCHER.md` "Tags"). `POST` / `PUT /agents_md/snippet` always write the one line form, with values
quoted when needed (`description: "Rule: use css"`), so snippets saved through the api are always valid yaml.

Every answer of matcher ends with two fields and endpoints pass them through, **also in error responses
(next to `error`) and in responses of create / update / delete** (already with the change they made):

- `tags` - all tags of all valid snippets: distinct, sorted, lowercase
- `errors` - `string[]`, one message per invalid snippet of the library (no metadata section, invalid yaml, empty
  file ... see `../matcher/MATCHER.md` "Errors"). Invalid snippets don't break anything: they are skipped by
  `/matcher`, `/snippet/search` and `/snippet/tags`, and listed here (and in the log of the process) until fixed.

UI should replace its list of tags (to choose from) with `tags` of every response - it is always the full,
current list, so it stays in sync without extra requests. Not empty `errors` is worth showing to the user.

Exception: `GET /agents_md/snippet/paths` (doesn't talk to matcher) and errors raised before matcher is asked
(`AGENTS_MD_STORAGE/snippets` not configured, wrong `file` of `/matcher`) have neither.

## POST /agents_md/matcher (also GET)

Runs matcher for all snippets from `AGENTS_MD_STORAGE/snippets` against one md file.

```bash
curl -X POST "http://localhost:${NODE_API_PORT}/agents_md/matcher" \
  -H "Content-Type: application/json" \
  -d '{"file": "/abs/path/to/AGENTS.md"}' | jq

# the same with GET
curl "http://localhost:${NODE_API_PORT}/agents_md/matcher?file=/abs/path/to/AGENTS.md" | jq
```

Parameter `file` (json body for POST, query for GET):

- required, absolute path
- has to end with `.md`
- has to exist and be a file

Parameter `content` (only json body of POST) - instead of `file`: the text to match, e.g. content of an editor
which is not saved yet (`../ui/MdFileSnippets.tsx`). It wins when both are sent.

```bash
curl -X POST "http://localhost:${NODE_API_PORT}/agents_md/matcher" \
  -H "Content-Type: application/json" \
  -d '{"content": "# Language\n\nSpeak English\n"}' | jq
```

- matcher reads only files: the text is written to a temporary `*.md` file in `os.tmpdir()`, matched, and the file
  is removed (also on error)
- `md_content` of the response is that text, `md_file` the temporary path (useless), line numbers index the text
- empty text: `400` from matcher (md file is empty)
- size is limited by `express.json()` of `server.ts` (default 100kb)

### What happens

1. `file` is validated - on error `400`, `AGENTS_MD_STORAGE/snippets` is validated - on error `500`
2. `{"cmd":"match","file":<file>}` is sent to the matcher process (see "Matcher process"). It compares the md file
   with all valid snippets it has in memory (`${AGENTS_MD_STORAGE}/snippets/**/*.md`, subdirectories are just groups)
3. `md_content` - content of the md file - is added to its answer
4. no answer from the process (binary not compiled, ...) or any other exception - `500` with the reason in `error`

### Response 200

All fields of matcher (see `../matcher/MATCHER.md` "match": positions + `description`, `created`, `tags` of every
snippet, top level `tags` and `errors`) + `md_content`:

```json
{
  "md_file": "/abs/path/to/AGENTS.md",
  "list": [
    {
      "snippet": "node_js/typestripping.md",
      "similarity": 100,
      "similarity_start": 120,
      "similarity_end": 152,
      "description": "Some description of this snippet",
      "created": "2025-06-10 12:50:40",
      "tags": ["node", "typescript"]
    },
    {
      "snippet": "esbuild/esbuild.md",
      "similarity": 12,
      "similarity_start": null,
      "similarity_end": null,
      "description": "...",
      "created": "...",
      "tags": []
    }
  ],
  "tags": ["esbuild", "node", "typescript"],
  "errors": [],
  "md_content": "# Language\n\nSpeak English\n..."
}
```

- `list` - all valid snippets, sorted by `snippet`
- `snippet` - path relative to `AGENTS_MD_STORAGE/snippets`,
  ready to be passed as `file` to `/agents_md/snippet`
- `similarity_start` = `null` - snippet not found in the md file
- line numbers are 1-based, inclusive - they index lines of `md_content`
- `description` / `created` - `null` when missing in the metadata
- `list[].tags` - tags of that snippet (`[]` when none), top level `tags` - all tags of all snippets
- `errors` - invalid snippets of the library (they are not in `list`), see "`tags` and `errors` in every response"

### Errors

```json
{ "error": "message" }
```

| status | when                                                                                |
| ------ | ----------------------------------------------------------------------------------- |
| `400`  | `file` missing, not absolute, not `.md`, doesn't exist / not a file, is empty       |
| `500`  | matcher binary not compiled, no answer from the matcher process - reason in `error` |
| `500`  | `AGENTS_MD_STORAGE/snippets` not set, not absolute, not a directory                 |

## GET /agents_md/matcher/status

Is the matcher process running in the background right now. Module `matcherStatus.ts`,
check itself: `matcherStatus()` of `lib/matcherClient.ts`.

```bash
curl "http://localhost:${NODE_API_PORT}/agents_md/matcher/status" | jq
```

```json
{
  "running": true,
  "socket": "var/matcher/matcher.sock",
  "binary": "/abs/path/pages/ai/xx/agents_md/matcher/target/release/matcher",
  "flag": "matcher85884",
  "keep_alive_sec": 300,
  "left_sec": 288.2,
  "pid": 4242
}
```

- `running` - somebody listens on `AGENTS_MD_MATCHER_SOCKET`. `false`: no socket file, or a stale one
  (process crashed), or no answer within 1 sec
- `socket` - value of `AGENTS_MD_MATCHER_SOCKET`
- `binary` - path of the matcher binary express starts
- `flag` - label the process is started with (`matcher --flag matcher85884`, ignored by matcher), to find the
  process: `ps aux | grep '[m]atcher85884'`
- `keep_alive_sec` - running: value the process was started with. Not running: value of
  `AGENTS_MD_MATCHER_KEEP_ALIVE_SEC` (`60` when not set) - what a process started by express gets
- `left_sec` - seconds to the idle stop of the process (every request to matcher sets it back to `keep_alive_sec`),
  `null` when not running
- `pid` - of the process, `null` when not running
- the check connects to the socket directly and sends `{"type":"status"}` (`../matcher/MATCHER.md` "Protocol"):
  the only message which doesn't restart the countdown. So it **never starts the process and doesn't prolong its
  life**. The UI calls it once, when the page is opened (`../ui/UI.md`)
- no `tags` / `errors` (matcher is not asked)

| status | when                                  |
| ------ | ------------------------------------- |
| `500`  | `AGENTS_MD_MATCHER_SOCKET` is not set |

## POST /agents_md/matcher/stop

Stops the matcher process now ("stop" button next to the status badge in the UI). Module `matcherStop.ts`,
`matcherKill()` of `lib/matcherClient.ts`.

```bash
curl -X POST "http://localhost:${NODE_API_PORT}/agents_md/matcher/stop" | jq
```

```json
{ "stopped": true, "pid": 4242 }
```

- connects to the socket directly and sends `{"type":"kill"}` (`../matcher/MATCHER.md` "Protocol"): the process
  answers, finishes responses in progress, removes its socket file and lock, and ends with **exit 1**
  (idle stop and cmd `stop` end with `0`)
- never starts the process: not running -> `{ "stopped": false, "pid": null }`, not an error
- the next request of any endpoint starts a new process as usual
- no `tags` / `errors`

| status | when                                  |
| ------ | ------------------------------------- |
| `500`  | `AGENTS_MD_MATCHER_SOCKET` is not set |

## POST /agents_md/matcher/compare

How much a text changed: the old and the new version scored by the algorithm matcher uses to find snippets in md
files (cmd `compare`, `../matcher/MATCHER.md` "compare"). Module `matcherCompare.ts`. Nothing is read from the disk.

Used by the form of a snippet (`../ui/SnippetEditor.tsx`): the browser keeps the body as it was loaded and sends it
with the edited one while the user types (debounced), the score is shown on the left of "Save changes".

```bash
curl -X POST "http://localhost:${NODE_API_PORT}/agents_md/matcher/compare" \
  -H "Content-Type: application/json" \
  -d '{"old":"alpha\nbeta\ngamma\ndelta","new":"alpha\nbeta"}'
```

```json
{ "similarity": 50, "new_in_old": 100, "old_in_new": 50, "tags": [], "errors": [], "left_sec": 60 }
```

| field        | meaning                                                                                           |
| ------------ | ------------------------------------------------------------------------------------------------- |
| `similarity` | `0`-`100`, the lower of the two below. `100` only when nothing changed                            |
| `new_in_old` | `new` as a snippet looked for in `old`: what an md file with the old text will get after the save |
| `old_in_new` | the other direction                                                                               |

Empty lines at the beginning and at the end of both texts don't count (like in the body of a snippet).

| status | when                                                                                |
| ------ | ----------------------------------------------------------------------------------- |
| `400`  | `old` or `new` missing / not a string                                               |
| `500`  | matcher binary not compiled, no answer from the matcher process - reason in `error` |

## GET /agents_md/config

`config.json` of agents_md for the browser: content of the file env var `AGENTS_MD_STORAGE/config.json` points to
(relative to the root of the repository or absolute) - the same file the matcher process reads - + `config_file`,
the absolute path of the file which was read. Modules `config.ts`, `lib/configFile.ts`. Read on every request,
`Cache-Control: no-store`. The UI (`../ui/config.ts`) takes everything of the config from here.

```bash
curl "http://localhost:${NODE_API_PORT}/agents_md/config" | jq
```

```json
{
  "similarity_threshold_percentage": 88,
  "open_in_ide_command": "...",
  "config_file": "/abs/path/config.json"
}
```

| status | when                                                                           |
| ------ | ------------------------------------------------------------------------------ |
| `500`  | `AGENTS_MD_STORAGE/config.json` not set, file can't be read, not a json object |

## POST /agents_md/prettier

Formats a text with prettier and returns it, **nothing is written to the disk**. Module `prettier.ts`. Md files of
projects are formatted with prettier, texts edited in the UI were not - the same text differed in details and
matcher reported lower similarity. Used by the button `<PrettierButton>` (`../ui/PrettierButton.tsx`).

- prettier: the package from `node_modules` of this repository (imported, no global binary, no child process)
- config: found by prettier itself, as its cli does - searched from the virtual path `<root>/<filename>` (now:
  `prettier.config.cjs` of the root, its `overrides` work), read on every request. No file name in the module
- `filename` (optional, default `file.md`): name only, no directory - its extension picks the parser
- no temporary file, so `.prettierignore` doesn't matter

```bash
curl -X POST "http://localhost:${NODE_API_PORT}/agents_md/prettier" -H "Content-Type: application/json" \
  -d '{"content": "#  title\n\n\n* a", "filename": "AGENTS.md"}' | jq
```

```json
{
  "content": "# title\n\n- a\n",
  "changed": true
}
```

| status | when                                                                                                |
| ------ | --------------------------------------------------------------------------------------------------- |
| `400`  | `content` missing / not a string, `filename` empty or with a directory                              |
| `422`  | prettier refused the text (syntax error, no parser for the extension) - its full message in `error` |

## Snippet CRUD: /agents_md/snippet

| verb     | action | module              | success |
| -------- | ------ | ------------------- | ------- |
| `GET`    | read   | `snippet/get.ts`    | `200`   |
| `POST`   | create | `snippet/post.ts`   | `201`   |
| `PUT`    | update | `snippet/put.ts`    | `200`   |
| `DELETE` | delete | `snippet/delete.ts` | `200`   |

Next to them: `POST /agents_md/snippet/search` (`snippet/search.ts`), `GET /agents_md/snippet/tags`
(`snippet/tags.ts`) and `GET /agents_md/snippet/paths` (`snippet/paths.ts`) - sections at the end of this document.

All of them take `file` - path of the snippet relative to `AGENTS_MD_STORAGE/snippets` (rules in the GET section below).
`POST` no longer reads a snippet - it creates one.

All four are executed by the matcher process (validation, reading, writing of files), the modules only forward
the request (see "Matcher process"). Every response has also top level `tags` and `errors`
(see "`tags` and `errors` in every response") - after create / update / delete already with the change,
so no extra `GET /agents_md/snippet/tags` is needed.

## GET /agents_md/snippet

Returns one snippet from `AGENTS_MD_STORAGE/snippets`, parsed into metadata and body.

```bash
curl "http://localhost:${NODE_API_PORT}/agents_md/snippet?file=typescript/tsconfig.md" | jq
```

Parameter `file` (query; old name `path` is still accepted by GET) - path relative to `AGENTS_MD_STORAGE/snippets`:

- required, has to end with `.md`
- only characters `A-Z a-z 0-9 _ - . /` (no `\`, `%`, spaces, ...)
- not absolute, no empty, `.` or `..` segments (`a//b.md`, `./a.md`, `a/../b.md` are rejected)
- resolved path and its realpath (symlinks resolved) have to stay inside `AGENTS_MD_STORAGE/snippets`
- has to exist and be a file

So nothing outside of `AGENTS_MD_STORAGE/snippets` can be read / written / deleted with these endpoints.

### Response 200

```json
{
  "meta": {
    "description": "Some description of this snippet",
    "created": "2025-06-10 12:50:40",
    "tags": ["typescript", "config"],
    "relative_path": "typescript/tsconfig.md"
  },
  "body": "...",
  "tags": ["config", "css", "typescript"],
  "errors": []
}
```

- metadata section is parsed by matcher as regular yaml (`../matcher/MATCHER.md` "Metadata section of a snippet")
- `meta.description` / `meta.created` - `null` when missing (`descripton` typo is accepted as `description`)
- `meta.tags` - tags of the snippet: lowercase, distinct, `[]` when the snippet has none (`tag` key is read too)
- `meta.relative_path` - path relative to `AGENTS_MD_STORAGE/snippets`
  (the same form as `snippet` in `/matcher` response)
- top level `tags` / `errors` - of the whole library
- `body` - everything after the metadata section, without empty lines at the beginning and at the end

### Errors

```json
{ "error": "message" }
```

| status | when                                                                       |
| ------ | -------------------------------------------------------------------------- |
| `400`  | `file` missing, not `.md`, not allowed characters/segments, points outside |
| `404`  | file doesn't exist / not a file                                            |
| `422`  | file is not a valid snippet (no metadata section, invalid yaml, no body)   |
| `500`  | `AGENTS_MD_STORAGE/snippets` not set / wrong, any other exception          |

## POST /agents_md/snippet

Creates new snippet.

```bash
curl -X POST "http://localhost:${NODE_API_PORT}/agents_md/snippet" \
  -H "Content-Type: application/json" \
  -d '{"file": "directory/another/file.md", "meta": {"description": "Some description", "tags": ["css", "node"]}, "body": "content"}' | jq
```

Json body:

- `file` - the same rules as in GET, but it can't exist yet.
  Missing directories (`directory/another/`) are created first.
- `meta.description` - mandatory, not empty, one line
- `meta.tags` - optional array of strings. Stored lowercase, trimmed, distinct, as one line `tags: css, node`.
  A tag can't contain `,` or a new line (`400`). Not sent or `[]` - snippet without tags.
- `meta.created` - not accepted, generated by the server (`YYYY-MM-DD HH:MM:SS`, local time). Other keys of `meta` are ignored.
- `body` - mandatory, not empty

Response `201` - the same form as GET (also top level `tags` with tags of the new snippet already in).

| status | when                                                                                       |
| ------ | ------------------------------------------------------------------------------------------ |
| `400`  | wrong `file`, `meta.description`, `meta.tags` or `body`, parent segment is not a directory |
| `409`  | `file` already exists                                                                      |
| `500`  | `AGENTS_MD_STORAGE/snippets` not set / wrong, any other exception                          |

## PUT /agents_md/snippet

Replaces description and body of an existing snippet, optionally moves / renames it.

```bash
curl -X PUT "http://localhost:${NODE_API_PORT}/agents_md/snippet" \
  -H "Content-Type: application/json" \
  -d '{"file": "directory/another/file.md", "meta": {"description": "New description"}, "body": "new content"}' | jq
```

Json body: `file` (has to exist), `meta.description`, `body` - all mandatory, the same rules as in POST.

- `created` and other metadata keys of the existing file are kept (`created` is generated when the file had none)
- `meta.tags` (optional, the same rules as in POST): **not sent - tags of the file are kept**, array - replaces them,
  `[]` - removes all tags
- `descripton` typo key is replaced by `description`, `tag` by `tags`
- `new_file` (optional) - **move / rename**: `file` is where the snippet is now, `new_file` where it should be.
  The same rules as `file` in POST: can't exist yet (`409`, nothing is changed then), missing directories are created.
  The snippet (with the new description / body / tags) is written to `new_file`, then the old file is removed
  together with directories left empty. `meta.relative_path` of the response is the new path.
  Not sent, empty or the same as `file` - no move.
  **Projects follow the move**: matcher replaces the old path with the new one in `snippets` of every md file of
  every project which lists the snippet - in its memory and in the json files of `AGENTS_MD_STORAGE/projects`
  (`../matcher/MATCHER.md` "update"). Only then the response has `projects`: projects which listed the snippet,
  `[{ "name": "github.com:a__b.git", "error": null }]` (`error`: json file of that project couldn't be written).

  ```bash
  curl -X PUT "http://localhost:${NODE_API_PORT}/agents_md/snippet" \
    -H "Content-Type: application/json" \
    -d '{"file": "directory/another/file.md", "new_file": "other/place.md", "meta": {"description": "New description"}, "body": "new content"}' | jq
  ```

- `propagate` (optional) - **a changed body is written also to md files of projects which list the snippet**
  (`../CHANGE_SNIPPET_CONTENT.md`, matcher: `../matcher/MATCHER.md` "update", "update_from_snippet").
  The form of a snippet in the UI saves in two steps:

  ```bash
  # 1. dry run: NOTHING is written (snippet, md files, report). What would happen with every md file
  curl -X PUT "http://localhost:${NODE_API_PORT}/agents_md/snippet" \
    -H "Content-Type: application/json" \
    -d '{"file": "css/nesting.md", "meta": {"description": "d"}, "body": "new content", "propagate": "dryrun"}' | jq

  # 2. the real save: snippet saved (and moved), md files updated, report written to AGENTS_MD_STORAGE/reports
  curl -X PUT "http://localhost:${NODE_API_PORT}/agents_md/snippet" \
    -H "Content-Type: application/json" \
    -d '{"file": "css/nesting.md", "meta": {"description": "d"}, "body": "new content", "propagate": true}' | jq
  ```

  ```json
  {
    "dryrun": false,
    "threshold": 77,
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
        "missing": [],
        "extra": [],
        "conflicts": [],
        "in_update_sh": false,
        "failed": null,
        "error": null
      }
    ],
    "errors": []
  }
  ```

  - `"dryrun"`: the response has no `meta` / `body`, `report` is `null`, and two more keys: `body_changed`,
    `rename` (`null`, or `{"from", "to", "projects": [...]}` when `new_file` moves the snippet)
  - `true`: the response is the snippet as usual (+ `projects` after a move) + the keys above
  - `result`: `replaced` (dry run: would be replaced) / `already` (has the new body) / `not_found` /
    `not_in_sync` (the project is not in sync: `missing`, `extra`, `conflicts`) / `error`. Only the first two
    mean that the md file has the new body, the rest is not touched (`in_update_sh: true`) and can be finished
    later with `update.sh` of the report: `/bin/bash update.sh` (dry run), `/bin/bash update.sh --force`
  - `md_files` empty: body not changed or no md file lists the snippet - nothing but the snippet is involved
  - the real save delivered twice is executed once (journal of matcher), the second response is the first one
  - not sent: only the snippet is saved, as before

Response `200` - the same form as GET.

| status | when                                                                             |
| ------ | -------------------------------------------------------------------------------- |
| `400`  | wrong `file`, `new_file`, `meta.description`, `meta.tags`, `body` or `propagate` |
| `404`  | file doesn't exist / not a file                                                  |
| `409`  | `new_file` already exists                                                        |
| `500`  | `AGENTS_MD_STORAGE/snippets` not set / wrong, any other exception                |

## DELETE /agents_md/snippet

Removes one snippet. Parent directories left empty are removed too (never `AGENTS_MD_STORAGE/snippets` itself).

```bash
curl -X DELETE "http://localhost:${NODE_API_PORT}/agents_md/snippet?file=directory/another/file.md" | jq

# the same with json body
curl -X DELETE "http://localhost:${NODE_API_PORT}/agents_md/snippet" \
  -H "Content-Type: application/json" \
  -d '{"file": "directory/another/file.md"}' | jq
```

Response `200`:

```json
{ "deleted": "directory/another/file.md", "tags": ["css", "node"], "errors": [] }
```

`propagate` (optional, json body or query: `dryrun` / `true`) - **the snippet is also removed from projects which
list it** (`../CHANGE_SNIPPET_CONTENT.md` "Delete of a snippet", matcher: `../matcher/MATCHER.md` "delete").
The UI (`../ui/SnippetDelete.tsx`) always deletes in these two steps:

```bash
# 1. dry run, nothing is written: who uses the snippet, what would happen
curl -X DELETE "http://localhost:${NODE_API_PORT}/agents_md/snippet?file=css/nesting.md&propagate=dryrun" | jq

# 2. the real run
curl -X DELETE "http://localhost:${NODE_API_PORT}/agents_md/snippet?file=css/nesting.md&propagate=true" | jq
```

```json
{
  "dryrun": true,
  "remove": true,
  "threshold": 80,
  "report": null,
  "projects": [{ "name": "github.com:a__b.git", "project_dir_abs": "/abs/a/b", "md_files": ["AGENTS.md"] }],
  "md_files": [
    {
      "project": "github.com:a__b.git",
      "md_file": "AGENTS.md",
      "result": "replaced",
      "start": 12,
      "end": 18,
      "diff": "@@ ...",
      "...": "the same fields as md_files of PUT with propagate"
    }
  ],
  "errors": []
}
```

- with `propagate` (here and in `PUT`): before matcher is asked the server runs
  `[AGENTS_MD_STORAGE]/reports/../scripts/coordinate.sh` (`dryrun`: no arguments, `true`: `--force`) - waiting reports of
  older changes first (`lib/coordinate.ts`, `../CHANGE_SNIPPET_CONTENT.md`). Response gets
  `"coordinate": { "script", "args", "code", "output", "error" }`. It never fails the request
- `projects` of the dry run: projects which list the snippet. Of the real run: `[{ "name", "error" }]` - projects
  whose json file was rewritten (the snippet taken off their `snippets`)
- `md_files`: `result` `replaced` = body of the snippet removed from the md file (dry run: would be), `already` =
  it is not there, anything else = not touched, left for `update.sh` of the report
- real run: also `"deleted": "css/nesting.md"` and `"report": "/abs/reports/..._css__nesting__deleted/update.sh"`
  (`null` when no md file was involved)

| status | when                                                              |
| ------ | ----------------------------------------------------------------- |
| `400`  | wrong `file`                                                      |
| `404`  | file doesn't exist / not a file                                   |
| `500`  | `AGENTS_MD_STORAGE/snippets` not set / wrong, any other exception |

## POST /agents_md/snippet/search

Ranks snippets from `AGENTS_MD_STORAGE/snippets` against a query: fuzzy by `description`, `body` and `path`, counting by
`tags` and `dir`, with `priority` deciding which of them matters more.

```bash
curl -X POST "http://localhost:${NODE_API_PORT}/agents_md/snippet/search" \
  -H "Content-Type: application/json" \
  -d '{"description": "type stripping", "tags": ["node", "typescript"], "dir": ["node_js"], "priority": ["tags"]}' | jq
```

**The search itself is done by the matcher process**, the endpoint only passes the query and returns the answer.
Everything about how it searches is documented in `../matcher/MATCHER.md` "Search": fuzzy and counting rules,
how `priority` builds the final `score`, format of the answer. The endpoint sends (see "Matcher process"):

```json
{ "cmd": "search", "query": <json body of the request> }
```

Json body, every key optional:

| key           | type     | searched in                                                   | how      |
| ------------- | -------- | ------------------------------------------------------------- | -------- |
| `description` | string   | `description` of the metadata                                 | fuzzy    |
| `body`        | string   | body of the snippet                                           | fuzzy    |
| `path`        | string   | whole path of the snippet: directories + file name            | fuzzy    |
| `tags`        | string[] | tags of the snippet                                           | counting |
| `dir`         | string[] | directories of the snippet path (`["node_js", "typescript"]`) | counting |
| `priority`    | string[] | names of the keys above: the first is the most important      | -        |

In short (details in MATCHER.md):

- every given key scores every snippet `0`-`100`; empty value (`""`, `[]`, `null`) = key not given
- fuzzy: word by word, typos and parts of words are found (`typscript`, `types` find `typescript`)
- counting: how many of the given elements the snippet has. `dir: ["node_js", "typescript"]` gives
  `project/node_js/typescript/file.md` `100` and `typescript/file.md` `50`
- final `score`: weighted average, weight halves with every position. Order: `priority` first, then the rest in the
  default order `description`, `path`, `tags`, `dir`, `body`. So the first key of `priority` weighs more than all the others
  together, the rest orders what is close. To change what matters send a different `priority` - no need to list
  all keys, and keys not given in the query are skipped.
- the search only orders, it never limits: always **all** snippets are returned, matching ones on the top, snippets
  with score `0` after them. No key given at all (`{}`): all snippets, `score: null`, sorted by path -
  the way to list the whole library.

### Response 200

Answer of matcher as it is (+ top level `errors`, see "`tags` and `errors` in every response"):

```json
{
  "list": [
    {
      "snippet": "project/node_js/typescript/strip.md",
      "score": 100,
      "scores": { "description": null, "body": null, "tags": 100, "dir": 100, "path": null },
      "projects": 2,
      "description": "Node type stripping for typescript",
      "created": "2025-06-10 12:50:40",
      "tags": ["node", "typescript"]
    }
  ],
  "tags": ["config", "css", "node", "typescript"]
}
```

- `list` - the best first. `snippet` is ready to be passed as `file` to `/agents_md/snippet`
- `scores` - score of every key, `null` = key not given in the query
- `projects` - in how many projects the snippet is used (listed in `snippets` of any md file of the project), counted
  by matcher from json files of projects it keeps in memory. Not a criterion of the search
- top level `tags` - all tags of all snippets (not only of the found ones), see "Tags" above

### `?sync=1`: snippets in sync with md files of projects

`POST /agents_md/snippet/search?sync=1` - also asks matcher cmd `snippets` (`../matcher/MATCHER.md`
"Snippets in sync"): is every snippet **exactly** the same (similarity `100`) in every md file of every project which
lists it in `snippets`. Used by the list of the tab "Snippets".

```bash
curl -X POST "http://localhost:${NODE_API_PORT}/agents_md/snippet/search?sync=1" \
  -H "Content-Type: application/json" -d '{}' | jq '.list[] | {snippet, in_sync}'
```

The same `?sync=1` works for `GET` / `POST /agents_md/matcher` (also with `content`). Shared code:
`withSnippetsSync()` of `lib/snippetsSync.ts`. The UI asks for it in every list of snippets (`../ui/SnippetSync.tsx`).

Every element of `list` gets:

- `in_sync` - `true`: the same in all md files which list it (also: listed nowhere), `false`: differs / not found
  in at least one of them, `null`: matcher didn't say (see `sync_error`)
- `md_files` - `[{ project, md_file, md_file_abs, exists, similarity, in_sync, error }]` (one per md file which lists
  the snippet, `[]` when none) / `null`

Top level gets `sync_error` (message / `null`): cmd `snippets` failing (e.g. `AGENTS_MD_STORAGE/projects` not set)
doesn't fail the search.

### Errors

| status | when                                                                                                    |
| ------ | ------------------------------------------------------------------------------------------------------- |
| `400`  | body is not a json object, unknown key, wrong type of a value, unknown / repeated element of `priority` |
|        | (all problems in one message, refused by matcher itself)                                                |
| `500`  | matcher binary not compiled, no answer from the matcher process - reason in `error`                     |
| `500`  | `AGENTS_MD_STORAGE/snippets` not set / wrong, any other exception                                       |

## GET /agents_md/snippet/tags

All tags used in snippets from `AGENTS_MD_STORAGE/snippets`: distinct, sorted, lowercase.

```bash
curl "http://localhost:${NODE_API_PORT}/agents_md/snippet/tags" | jq
```

```json
{ "tags": ["config", "css", "node", "typescript"], "errors": [] }
```

Answered by the matcher process (`../matcher/MATCHER.md` "Tags"), request `{"cmd":"tags"}`.

The same `tags` (and `errors`) come with every response of the other endpoints which talk to matcher
(see "`tags` and `errors` in every response"), so this endpoint is needed only when none of them was just called.

| status | when                                                                                |
| ------ | ----------------------------------------------------------------------------------- |
| `500`  | matcher binary not compiled, no answer from the matcher process - reason in `error` |
| `500`  | `AGENTS_MD_STORAGE/snippets` not set / wrong, any other exception                   |

## GET /agents_md/snippet/dirs

Directories of `AGENTS_MD_STORAGE/snippets` (the ones with snippets) which match a typed phrase, the best match first.
Used by the field "Dir" of the tab "Snippets" in the UI (suggestions while typing).

```bash
curl "http://localhost:${NODE_API_PORT}/agents_md/snippet/dirs?q=no" | jq
```

Answered by the matcher process (`../matcher/MATCHER.md` "Dirs"), request `{"cmd":"dirs","query":"no"}`.

Parameter `q` (query) - the phrase, optional (missing / empty = all directories).

```json
{
  "list": ["fild/no/directory/", "node_js/", "node_js/test/", "abc/banano/"],
  "tags": ["config", "css", "node", "typescript"],
  "errors": []
}
```

- `list` - paths relative to `AGENTS_MD_STORAGE/snippets`, each ends with `/`. Directories which contain the phrase
  anywhere in the path (case ignored). Order: first the ones where a whole segment is the phrase
  (`fild/no/directory/`), then the ones where the phrase is found closer to the left. Nothing found: `[]`.
- `tags` / `errors` - see "`tags` and `errors` in every response"

Not to confuse with `/snippet/paths` below: that one lists one directory from the disk (files too, also empty
directories) for the field "file" of a new snippet.

| status | when                                                                                |
| ------ | ----------------------------------------------------------------------------------- |
| `500`  | matcher binary not compiled, no answer from the matcher process - reason in `error` |
| `500`  | `AGENTS_MD_STORAGE/snippets` not set / wrong, any other exception                   |

## GET /agents_md/snippet/paths

Suggestions for `file` of a new snippet: what already exists in `AGENTS_MD_STORAGE/snippets` under the path typed so far -
directories to continue with and files (existing snippets, so names which are taken).
Used by the field "file" of the "New snippet" form in the UI.

```bash
curl "http://localhost:${NODE_API_PORT}/agents_md/snippet/paths?q=node_js/ty" | jq
```

Done in node only (`fs.readdir`), the matcher process is not involved (so no `tags` / `errors` in the response).

Parameter `q` (query) - what the user typed so far, optional (missing / empty = content of the snippets directory):

- the same characters as in `file`: `A-Z a-z 0-9 _ - . /`, not absolute, no empty, `.` or `..` segment
  before the last `/`
- split at the last `/`: directory typed so far + beginning of the next name.
  `node_js/ty` -> directory `node_js`, beginning `ty`. `node_js/` -> directory `node_js`, everything in it.
- that one directory is listed, **not recursive**: subdirectories and `*.md` files whose name starts with the
  beginning (case ignored)

### Response 200

```json
{
  "list": [
    { "path": "node_js/typescript/", "type": "dir" },
    { "path": "node_js/types.md", "type": "file" }
  ]
}
```

- `path` - relative to `AGENTS_MD_STORAGE/snippets`, directory ends with `/` (ready to type the next segment and to be
  sent as `q` again)
- directories first, then files, both sorted by name. At most 50 elements.
- directory from `q` doesn't exist (the user is typing a new one), nothing matches: `"list": []` - not an error
- names with characters not allowed in `file` and symlinks pointing outside of the snippets directory are skipped

### Errors

| status | when                                                                        |
| ------ | --------------------------------------------------------------------------- |
| `400`  | `q` has not allowed characters, is absolute, has `.` / `..` / empty segment |
| `500`  | `AGENTS_MD_STORAGE/snippets` not set / wrong, any other exception           |

## POST /agents_md/snippet/add_to_projects

One snippet added to many md files of projects at once (`snippet/addToProjects.ts`, button "add to projects" of the tab
"Snippets"): its body is appended at the end of every md file and its path put on `snippets` of that md file in the
json file of the project. Bridge only: forwarded to matcher as cmd `add_snippet` - rules of every md file and the
answer: `../matcher/MATCHER.md` "add_snippet".

```bash
curl -X POST "http://localhost:${NODE_API_PORT}/agents_md/snippet/add_to_projects" \
  -H "Content-Type: application/json" \
  -d '{"snippet":"css/nesting.md","targets":[{"project":"github.com:stopsopa__play-app.git","md_file":"AGENTS.md"}]}' | jq
```

Response: `{ snippet, threshold, md_files: [{ project, md_file, project_dir_abs, md_file_abs, result, start, end,
listed, error }], tags, errors, left_sec }` - `result`: `"added"` | `"already"` | `"missing"` | `"error"`, one row per
target in the order of the request. `400` wrong request (from matcher), `500` matcher not configured.

## POST /agents_md/snippet/remove_from_projects

One snippet detached from many md files of projects at once (`snippet/removeFromProjects.ts`, button "detach from
projects" of the tab "Snippets"): its body is cut out of every md file and its path taken off `snippets` of that md
file in the json file of the project. **The snippet itself stays in the library** (`DELETE /agents_md/snippet` with
`propagate` removes it too). Bridge only: forwarded to matcher as cmd `remove_snippet` - rules of every md file and
the answer: `../matcher/MATCHER.md` "remove_snippet".

```bash
curl -X POST "http://localhost:${NODE_API_PORT}/agents_md/snippet/remove_from_projects" \
  -H "Content-Type: application/json" \
  -d '{"snippet":"css/nesting.md","targets":[{"project":"github.com:stopsopa__play-app.git","md_file":"AGENTS.md"}]}' | jq
```

Response: `{ snippet, threshold, md_files: [{ project, md_file, project_dir_abs, md_file_abs, result, start, end,
unlisted, error }], tags, errors, left_sec }` - `result`: `"removed"` | `"not_found"` | `"missing"` | `"error"`, one
row per target in the order of the request. `400` wrong request (from matcher), `500` matcher not configured.

Which md files list a snippet (candidates for `targets`): no endpoint of its own - `POST /agents_md/project/search`,
`md_files[].snippets` of every project of its answer.

## Projects: /agents_md/project

List of projects the tool works with. A project = one json file in `AGENTS_MD_STORAGE/projects`:
`${AGENTS_MD_STORAGE}/projects/${name}.json`, like `github.com:stopsopa__select-component.git.json`.

Done in node only (`lib/projectFile.ts`), the matcher process is not involved: no `left_sec`, no `tags`.

| env var             |                                                                              |
| ------------------- | ---------------------------------------------------------------------------- |
| `AGENTS_MD_STORAGE` | data directory, relative to `AGENTS_MD_WORKDIR` or absolute. Its `projects/` |
|                     | holds the json files, created when missing                                   |
| `AGENTS_MD_WORKDIR` | absolute path, base of relative `project_dir` and `AGENTS_MD_STORAGE`        |

Both read on every request: missing / wrong -> `500` with the reason in `error`.

### Name of a project

Git url of the repository normalised by `normaliseGitUrl()` of `../lib/projectName.ts` (tests next to it,
`/bin/bash test__node.sh pages/ai/xx/agents_md/lib/projectName.test.ts`):

```
git@github.com:stopsopa/select-component.git      ->  github.com:stopsopa__select-component.git
https://github.com/stopsopa/select-component.git  ->  github.com:stopsopa__select-component.git
```

`git@` / `http(s)://` removed, host and path separated with `:`, every `/` of the path replaced with `__`
(`.git` added when missing). `denormaliseGitUrl(name, "ssh" | "https")` is the way back.
A segment of the path with `__` or starting / ending with `_` is refused - the way back would be ambiguous.

### Json file

```json
{
  "project_dir": "select-component",
  "md_files": [
    { "md_file": "AGENTS.md", "snippets": [] },
    { "md_file": "docs/MY_FILE.md", "snippets": [] }
  ],
  "open_command": "code --folder-uri \"file://$AGENTS_MD_WORKDIR/$project_dir\" --goto \"$ABSOLUTE_PATH_TO_FILE:$LINE:$COLUMN\""
}
```

- `open_command` - optional: command which opens a file of the project in an IDE (see "Open in IDE" below).
  When sent it has to contain `$ABSOLUTE_PATH_TO_FILE`, `$LINE` and `$COLUMN` (`400` names the missing ones).
  Not in the json file (every project saved before this field existed): `open_in_ide_command` of `../config.json`
  is used. Responses always have `open_command` (the effective one) and `open_command_default` (`true`: the json
  file has none).
- `project_dir` - where the repository is: relative to `AGENTS_MD_WORKDIR` or absolute. Not checked on the disk.
- `md_files[].md_file` - relative to `AGENTS_MD_WORKDIR / project_dir`: has to end with `.md`, no empty / `.` / `..`
  segment, each only once
- `md_files[].snippets` - array of strings, `[]` when not sent

### Endpoints

| verb     | path              | action       | module              | success |
| -------- | ----------------- | ------------ | ------------------- | ------- |
| `GET`    | `/project/list`   | all          | `project/list.ts`   | `200`   |
| `GET`    | `/project/sync`   | sync         | `project/sync.ts`   | `200`   |
| `POST`   | `/project/search` | fuzzy search | `project/search.ts` | `200`   |
| `GET`    | `/project`        | read         | `project/get.ts`    | `200`   |
| `POST`   | `/project`        | create       | `project/post.ts`   | `201`   |
| `PUT`    | `/project`        | update       | `project/put.ts`    | `200`   |
| `DELETE` | `/project`        | mark deleted | `project/delete.ts` | `200`   |

```bash
curl "http://localhost:${NODE_API_PORT}/agents_md/project/list" | jq

curl "http://localhost:${NODE_API_PORT}/agents_md/project?name=github.com:stopsopa__select-component.git" | jq

# create: "url" in ssh or https form
curl -X POST "http://localhost:${NODE_API_PORT}/agents_md/project" \
  -H "Content-Type: application/json" \
  -d '{"url": "git@github.com:stopsopa/select-component.git", "project_dir": "select-component", "md_files": [{"md_file": "AGENTS.md"}]}' | jq

# update: "name" instead of "url" (can't be changed), project_dir and md_files are replaced
curl -X PUT "http://localhost:${NODE_API_PORT}/agents_md/project" \
  -H "Content-Type: application/json" \
  -d '{"name": "github.com:stopsopa__select-component.git", "project_dir": "select-component", "md_files": []}' | jq

# what stands in the way of the delete, nothing is written
curl -X DELETE "http://localhost:${NODE_API_PORT}/agents_md/project?name=github.com:stopsopa__select-component.git&dryrun=true" | jq

# the json file stays, marked with "deleted": true. "name" can be also in json body
curl -X DELETE "http://localhost:${NODE_API_PORT}/agents_md/project?name=github.com:stopsopa__select-component.git" | jq
```

Response of `GET`, `POST`, `PUT /project` (and every element of `list` of `/project/list`):

```json
{
  "name": "github.com:stopsopa__select-component.git",
  "ssh": "git@github.com:stopsopa/select-component.git",
  "https": "https://github.com/stopsopa/select-component.git",
  "project_dir": "select-component",
  "project_dir_abs": "/Users/me/Workspace/select-component",
  "md_files": [{ "md_file": "AGENTS.md", "snippets": [] }]
}
```

- `GET /project/list`: `{ "list": [...], "errors": [] }` - sorted by `name`, `errors`: one message per invalid json
  file. Files whose name is not a name of a project are skipped.
- `GET /project/list?sync=1`: also sync of md files with their `snippets` (cmd `projects` of matcher,
  `../matcher/MATCHER.md` "Projects"). Every element of `list` gets `in_sync` (`true` / `false` / `null` = matcher
  didn't answer) and `sync` (`[{ md_file, md_file_abs, exists, in_sync, missing, extra, conflicts, error }]` / `null`;
  `conflicts` and what is left out of `extra`: ../matcher/MATCHER.md "Overlapping snippets"), top level
  gets `threshold` and `sync_error` (message / `null`). Matcher failing doesn't fail the list.
  Matcher gets `AGENTS_MD_STORAGE/projects` + `AGENTS_MD_WORKDIR` (resolved) when express starts it.

  ```bash
  curl "http://localhost:${NODE_API_PORT}/agents_md/project/list?sync=1" | jq '.list[] | {name, in_sync}'
  ```

- `GET /project/sync?name=...`: the same for one project (cmd `project` of matcher, json of the project read again
  first, so current right after a save): `{ "threshold": 77, "project": { name, in_sync, error, md_files: [...] },
"tags", "errors", "left_sec" }`. `400` wrong `name`, `404` no such project, `500` matcher not configured.

  ```bash
  curl "http://localhost:${NODE_API_PORT}/agents_md/project/sync?name=github.com:stopsopa__stopsopa.github.io.git" | jq
  ```

- `POST /project/search`: fuzzy search of projects, used by the filters of the tab "Projects". Json body, every key
  optional: `name`, `project_dir`, `md_files`, `snippets` (strings, all fuzzy: typos and parts of words are found;
  `snippets` = paths of snippets listed by md files of the project), `snippets_list` (string[], exact paths of
  snippets - part of the score of `snippets`: percent of them the project lists) and `priority` (string[], names of these keys,
  the first is the most important). **The search itself is done by the matcher process** (cmd `projects_search`,
  `../matcher/MATCHER.md` "Search of projects"): it already keeps all json files of projects in memory and in sync
  with the disk, so no file is read and express keeps no list of its own. The body is forwarded as `query`, the
  answer passed through: `{ "list": [{ name, score, scores: { name, project_dir, md_files, snippets }, project_dir,
md_files, error }], "tags", "errors", "left_sec" }`.
  Always **all** projects, the best first (score `0` after the found ones); no key given: `score: null`, sorted by
  `name`. `400` wrong query (unknown key, wrong type, wrong `priority` - refused by matcher), `500` matcher not
  configured / `AGENTS_MD_STORAGE/projects` not known to the matcher process.

  ```bash
  curl -X POST "http://localhost:${NODE_API_PORT}/agents_md/project/search" \
    -H "Content-Type: application/json" \
    -d '{"name": "play app", "snippets": "grug", "priority": ["snippets"]}' | jq '.list[] | {name, score, scores}'
  ```

- `DELETE /project` (cmd `project_delete` of matcher): `{ "name": "...", "dryrun": false, "deleted": true, "remaining": [] }`.
  The json file is never removed, it gets `"deleted": true` and keeps the lists of snippets. `&dryrun=true`: nothing is
  written. `remaining` = `[{ md_file, snippets }]` - text of snippets still in md files. Not empty: the real run is `409`.
- **deleted project**: for all endpoints it doesn't exist - `404` with `"deleted": true`, not in `/project/list`.
  - `GET /project?name=...&deleted=true` returns its data (`"deleted": true` in the answer)
  - `POST /project` with its url: `409` with `"deleted": true`. With `"restore": true` in the payload the json file is
    replaced with the payload and the project is back. Send it only with the data from the `GET` above

| status | when                                                                                    |
| ------ | --------------------------------------------------------------------------------------- |
| `400`  | wrong `url` (not a git url) / `name`, `project_dir`, `md_files`                         |
| `404`  | project doesn't exist (`GET`, `PUT`, `DELETE`)                                          |
| `409`  | `POST`: project already exists                                                          |
| `422`  | `GET`: json file of the project is invalid                                              |
| `500`  | `AGENTS_MD_STORAGE/projects` / `AGENTS_MD_WORKDIR` not set / wrong, any other exception |

### Open in IDE: POST /agents_md/project/open

Opens one md file of a project in an IDE at a line and a column: the server (your machine - it is a local dev
server) runs the command of that project. Modules `project/open.ts`, `lib/openCommand.ts`. Button "open in IDE" of
the UI.

```bash
curl -X POST "http://localhost:${NODE_API_PORT}/agents_md/project/open" \
  -H "Content-Type: application/json" \
  -d '{"name": "github.com:stopsopa__play-app.git", "md_file": "AGENTS.md", "line": 10, "column": 1}' | jq
```

```json
{
  "opened": true,
  "command": [
    "/Users/me/.../bin/code",
    "--folder-uri",
    "file:///abs/play-app",
    "--goto",
    "/abs/play-app/AGENTS.md:10:1"
  ]
}
```

The command is a template (`open_command` of the project, default `open_in_ide_command` of `../config.json`),
written as in a terminal - quotes, `\` + new line to continue:

```
"/Users/me/Visual Studio Code.app/Contents/Resources/app/bin/code" \
      --folder-uri "file://$AGENTS_MD_WORKDIR/$project_dir" \
      --goto "$ABSOLUTE_PATH_TO_FILE:$LINE:$COLUMN"
```

| placeholder              |          | replaced with                                                                                                                                                                                   |
| ------------------------ | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `$ABSOLUTE_PATH_TO_FILE` | required | absolute path of the md file                                                                                                                                                                    |
| `$LINE`                  | required | `line` of the request                                                                                                                                                                           |
| `$COLUMN`                | required | `column` of the request                                                                                                                                                                         |
| `$AGENTS_MD_WORKDIR`     | optional | value of that env var                                                                                                                                                                           |
| `$project_dir`           | optional | `project_dir` of the json file. `$AGENTS_MD_WORKDIR/$project_dir` written together is replaced as a whole with the absolute directory of the project (right also for an absolute `project_dir`) |

- `"dryrun": true` in the request: everything is validated the same way - except that an md file of a project
  doesn't have to exist (not cloned yet: the UI still shows the command and the button) - nothing is started,
  `opened` is `false`.
  For the UI: it shows and copies `command_text` - the command as one line to paste to a terminal
  (every response has it, next to `command`)
- instead of `name` + `md_file`: `"file": "/abs/reports/2026-12-13_10-15-02_css__nesting/update.sh"` - a file of
  a report. It has to exist and to be inside of `AGENTS_MD_STORAGE/reports` (real paths: no `..`, no symlink out of
  it), otherwise `400` / `404`. The default command of `config.json` is used, the directory of the file is the
  "directory of the project" of the command.
- instead of both: `"config": true` - `config.json` of agents_md (`${AGENTS_MD_STORAGE}/config.json`), `404` when
  missing. The default command of `config.json` is used, `AGENTS_MD_STORAGE` is the "directory of the project".
  Button next to the header of the UI (`ui/ConfigOpen.tsx`).
- instead of all of the above: `"snippet": "style/react.md"` - a snippet, path relative to `AGENTS_MD_STORAGE/snippets`.
  It has to exist and its real path has to stay inside of that directory, otherwise `400` / `404`. The default command
  of `config.json` is used, `AGENTS_MD_STORAGE` is the "directory of the project". Buttons in the column "snippet" of
  the tab "Snippets" (`ui/SearchTab.tsx`). Nothing else on the disk can be opened by this endpoint.
- the command is never taken from the request - only from the json file of the project / `config.json`
- `md_file` has to be one of `md_files` of the project and the file has to exist: `$ABSOLUTE_PATH_TO_FILE` is
  always an existing md file of that project
- `line`, `column`: have to match `/^\d+$/` (number or string), not sent: `1`
- **no shell**: the template is split into arguments (quotes, `\` + new line), placeholders are replaced inside of
  every argument and the program is started directly - a value can't become another argument or command
- the program is started **detached** (own process group, no stdio of the server, not waited for): stopping the
  server doesn't stop the IDE

| status | when                                                                                                                                           |
| ------ | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `400`  | wrong `name`, `md_file` not in `md_files`, wrong `line` / `column`, command without a required placeholder or with a quote which is not closed |
| `404`  | no such project, md file doesn't exist                                                                                                         |
| `500`  | the program can't be started (not found, no permission), `config.json` without a valid `open_in_ide_command`                                   |

### Md file of a project: /agents_md/project/md_file

Content of one md file of a project, read and saved where it really is: `project_dir_abs / md_file`.
Used by the editor under the table of the tab "Project" (`../ui/UI.md`).

| verb  | action | module                 | success |
| ----- | ------ | ---------------------- | ------- |
| `GET` | read   | `project/mdFileGet.ts` | `200`   |
| `PUT` | save   | `project/mdFilePut.ts` | `200`   |

```bash
curl "http://localhost:${NODE_API_PORT}/agents_md/project/md_file?name=github.com:stopsopa__select-component.git&md_file=AGENTS.md" | jq

curl -X PUT "http://localhost:${NODE_API_PORT}/agents_md/project/md_file" \
  -H "Content-Type: application/json" \
  -d '{"name": "github.com:stopsopa__select-component.git", "md_file": "AGENTS.md", "content": "# Language\n", "md5": "900150983cd24fb0d6963f7d28e17f72"}' | jq
```

- `name` - name of the project, `md_file` - **exactly as listed in `md_files` of the project** (`resolveMdFile()` of
  `lib/projectFile.ts`). Anything not listed there is refused, so only those files can be read / written.
- `PUT`: `content` - string (can be empty), written as it is. The file is overwritten, or created when it doesn't
  exist yet (its directory is created too).
- `GET` of a file which is not on the disk (yet): `404` with `"missing": true` + `name`, `md_file`, `md_file_abs`,
  `snippets`. The UI opens it as a new empty file, `PUT` with `"md5": null` creates it.
- `PUT`: `md5` - mandatory, see "Save sequence" below
- `PUT`: `snippets` - optional array of paths of snippets (`["css/nesting.md"]`): replaces `snippets` of that md file
  in the json of the project (`writeMdFileSnippets()` of `lib/projectFile.ts`), duplicates removed.
  **Only when the md file itself was written** (`200`) - never on `409`. Not sent: the json is not touched.
- size of the `PUT` body is limited by `express.json()` of `server.ts` (default 100kb)

- `PUT ...?delete=true`: **delete mode** (`../ui/UI.md` "Delete mode") - `content` is the md file without the text of a
  snippet, the json of the project is not touched, also when `snippets` is sent. The md file and the list don't agree
  then, on purpose: the list is kept for a restore. The save sequence is the same.

Response of both (`200`):

```json
{
  "name": "github.com:stopsopa__select-component.git",
  "md_file": "AGENTS.md",
  "md_file_abs": "/Users/me/Workspace/select-component/AGENTS.md",
  "snippets": ["css/nesting.md"],
  "md5": "900150983cd24fb0d6963f7d28e17f72",
  "content": "# Language\n\nSpeak English\n..."
}
```

- `snippets` - `snippets` of that md file from the json of the project (`PUT` with `snippets`: the saved ones)
- `md5` - hex md5 of the bytes of the file on the disk (`md5()` of `lib/projectFile.ts`): `GET` - of what was read,
  `PUT` - of what was just written

#### Save sequence

**Rule for this endpoint and for every future endpoint which saves a file edited in the UI: a file is never
overwritten blindly.** The client always says which version of the file it has seen (`md5`), and the server refuses
to save over a different one until the user approves it.

1. `GET` returns `content` + `md5`. The client keeps that `md5` next to the content it edits.
2. `PUT` sends `content` + **that `md5`** (`null` = "the file doesn't exist", `"resolved"` - point 5).
   Missing `md5`: `400`.
3. the server counts md5 of the file on the disk right now (`null` when it doesn't exist) and compares:

   - **the same**: nobody touched the file. It is written, `200` with `md5` of the new content -
     the client replaces the `md5` it keeps (needed for the next save).
   - **different**: the file has changed on the disk since the client loaded it. **Nothing is written**, `409`:

     ```json
     {
       "error": "md file >/abs/AGENTS.md< has changed on the disk since it was loaded, not saved",
       "changed": true,
       "md5": "md5 of the file on the disk now, null when it was removed",
       "content": "content of the file on the disk now, null when it was removed",
       "name": "...",
       "md_file": "AGENTS.md",
       "md_file_abs": "/abs/AGENTS.md"
     }
     ```

4. on that `409` (`changed: true`) the client shows the user a diff to resolve: `content` of the `409` (file on the
   disk) against the content of the editor. The user makes both sides the same.

   - cancelled: nothing happens, the edited content stays in the editor (the user can "Pull" the new version instead)
   - resolved: `PUT` with the resolved text as `content` and **`"md5": "resolved"`**

5. **`"md5": "resolved"`** - the server doesn't check md5 of the file on the disk and writes the file. `200` as in
   point 3.

   **The value is reserved for exactly this case: `content` is the result of the diff of point 4 resolved by the user
   in the browser.** It switches the protection off, so never send it from anywhere else (no "force save" button,
   no scripts) - a save which didn't go through the diff always sends the md5 it has.

In the UI: `../ui/MdFileEditor.tsx` (`../ui/UI.md` "Save sequence").

| status | when                                                                                    |
| ------ | --------------------------------------------------------------------------------------- |
| `400`  | wrong `name`, `md_file` not listed in `md_files` of the project,                        |
|        | `PUT`: no `content`, no `md5`, `snippets` not an array of strings                       |
| `404`  | project doesn't exist, `GET`: md file doesn't exist on the disk                         |
| `409`  | `PUT`: file on the disk is not the version of `md5` ("Save sequence"), not saved        |
| `422`  | json file of the project is invalid                                                     |
| `500`  | `AGENTS_MD_STORAGE/projects` / `AGENTS_MD_WORKDIR` not set / wrong, any other exception |
