# matcher - spec

Process which keeps a library of snippets (directory `AGENTS_MD_STORAGE/snippets`) in memory and answers requests
about it on a unix socket:

- `match` - which snippets are present in a given \*.md file (AGENTS.md, CLAUDE.md or any other), how similar the
  found text is, and where it is
- `search` - ranking of snippets against a query
- `tags` - list of all tags
- `get`, `create`, `update`, `delete` - reading and writing of snippets. Matcher is the only one who writes them.
- `projects` - is every md file of every project (json files of `AGENTS_MD_STORAGE/projects`, kept in memory too) in
  sync with its `"snippets"` list, see "Projects"
- `snippets` - is every snippet exactly the same in every md file which lists it, see "Snippets in sync"

It never modifies the md file.

Why a process and not a command: reading and parsing of all snippets is the expensive part. A command dies after
every call, so it has to do it every time. The process does it once on start and then keeps its state in sync with
the disk: after its own writes, and with a filesystem watcher for changes made by anybody else.

Algorithm of matching: **Sellers run on lines, with a fuzzy cost per line** - described in [../TOOLS.md](../TOOLS.md).

## Vocabulary

- **md file** - the target file we point the tool at
- **snippet** - one file from the library: metadata section + body. The body is the string we look for in the md file
- **library** - all `*.md` files of `AGENTS_MD_STORAGE/snippets`, any depth. Subdirectories are just groups.
- **match** - the range of lines in the md file which is the most similar to the snippet
- **state** - all snippets of the library parsed and kept in memory of the process (see "State in memory")

## Process

```
express endpoint --- createClient() of onDemandSocket.ts ---+
                                                            +--- unix socket ---> matcher (lives only when needed)
shell: echo json | request.sh --- onDemandSocket.sh --------+
```

Matcher is the "process" side of [bash/socket/socket_on_demand](../../../../../bash/socket/socket_on_demand/SERVER_AND_PROCESS.md):
it implements the lifecycle and the protocol of `serve()` from `onDemandSocket.ts` in rust, so the clients from there
work with it as they are.

- nobody starts it explicitly and nobody asks "is it running?". The client sends a request. Nobody listens on the
  socket -> the client starts the binary and sends again (exponential backoff)
- only one instance per socket can live (exclusive `flock` on the lock file, taken before the socket is bound),
  extra instances exit at once with `0`
- every incoming message restarts the `AGENTS_MD_MATCHER_KEEP_ALIVE_SEC` countdown. After that long silence the process removes
  the socket file and exits. Next request starts it again - only that request is slower (the library is read again).
- `SIGINT` / `SIGTERM`: socket file removed, exit `0`. Crash / `kill -9`: socket file stays (stale), the lock is
  released by the kernel, the next instance removes the stale file.

The binary takes one optional argument, `--flag <label>`. The value is ignored - it is only a label visible in the
list of processes. Express and `request.sh` always start it as `matcher --flag matcher85884`, so the process can be
found by something short, no matter where the binary is (the UI shows such a command, `../ui/UI.md`):

```bash
ps -axo pid,rss,etime,command | grep '[m]atcher85884'
```

Everything else is configured with env vars. **All of them are required, there are no defaults**: with a missing
or wrong one the process doesn't start and prints all the problems (`../CONTEXT.md` "Env vars"). `request.sh` and
`../cli/matcher.sh` check the same list before they send anything.

| env var                            | meaning                                                                                                                                                                                                                                                                                                                                           |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `AGENTS_MD_STORAGE`                | Existing data directory, relative to `AGENTS_MD_WORKDIR`. Fixed layout: `config.json` (config of agents_md), `snippets/` (existing, snippets), `projects/` (json files of projects, see "Projects", created when missing), `reports/` (reports of changed snippets and `journal.json`, see "update_from_snippet", "update", created when missing) |
| `AGENTS_MD_MATCHER_SOCKET`         | Path of the unix socket                                                                                                                                                                                                                                                                                                                           |
| `AGENTS_MD_MATCHER_LOCK`           | Lock file, taken before the socket is bound                                                                                                                                                                                                                                                                                                       |
| `AGENTS_MD_MATCHER_LOG`            | Log file, lines are appended                                                                                                                                                                                                                                                                                                                      |
| `AGENTS_MD_MATCHER_KEEP_ALIVE_SEC` | Number > 0. The process stops that many seconds after the last incoming message                                                                                                                                                                                                                                                                   |
| `AGENTS_MD_WORKDIR`                | Absolute, existing directory. Base of relative `AGENTS_MD_STORAGE` and `project_dir`                                                                                                                                                                                                                                                              |

**The same `AGENTS_MD_*` variables are read by everybody**: the matcher binary, `request.sh` and the express
endpoints (`../express/lib/matcherClient.ts`). Defined once (`.env` of the project) they make all three talk
through the same socket, to the same process:

```bash
AGENTS_MD_WORKDIR="/Users/me/Workspace"
AGENTS_MD_STORAGE="STOPSOPA__agents_md/STOPSOPA__agents_md"
AGENTS_MD_MATCHER_SOCKET="var/matcher/matcher.sock"
AGENTS_MD_MATCHER_LOCK="var/matcher/matcher.lock"
AGENTS_MD_MATCHER_LOG="var/matcher/matcher.log"
AGENTS_MD_MATCHER_KEEP_ALIVE_SEC="300"
```

- relative paths are resolved against the working directory of who starts the process (root of the project for
  express), so everybody has to be started from the same directory - or use absolute paths
- missing directories of the three files are created (`var/` of the project is gitignored)
- path of a unix socket is limited by the system to ~100 characters: a relative one is the safe choice
- wrong env var (or any argument): message on stderr (and in the log file when it could be opened), exit `1`,
  nothing is started

**One socket = one process = one `AGENTS_MD_STORAGE/snippets`.** The directory is read from env only when the process
starts. Different library -> different socket (and lock).

### Log

The log of the process: start (how many files were loaded and how long it took), stop, **every invalid
snippet** (the same messages as in `errors` of answers, see "Errors"), changes seen by the watcher.
It is appended to the file from `AGENTS_MD_MATCHER_LOG`. Without that variable it goes to stderr and who started
the process decides where it lands: both clients append stdout + stderr of the process to
`${AGENTS_MD_MATCHER_SOCKET}.log` (express: to `AGENTS_MD_MATCHER_LOG` when it is set).

```
[matcher 4242] 2025-06-10 12:50:40 loaded 37 files (1 invalid) from >/abs/snippets< in 12 ms
[matcher 4242] 2025-06-10 12:50:40 error: snippet has no body after the metadata section: css/new.md
[matcher 4242] 2025-06-10 12:50:40 listening on socket=>var/matcher/matcher.sock< keepAliveSec=>300<
[matcher 4242] 2025-06-10 12:55:02 watcher: state changed, 38 files in memory
[matcher 4242] 2025-06-10 13:00:02 idle for 300 sec
[matcher 4242] 2025-06-10 13:00:02 stopping
[matcher 4242] 2025-06-10 13:00:02 stopped
```

## Calling

From the shell: `request.sh` (json of the request on stdin, one line of json on stdout). It starts the process when
needed, through the generic bridge `bash/socket/socket_on_demand/onDemandSocket.sh`.

```bash
# the same variables as in .env of the project (see "Process"), from the root of the project
export AGENTS_MD_WORKDIR=/Users/me/Workspace
export AGENTS_MD_STORAGE=STOPSOPA__agents_md/STOPSOPA__agents_md
export AGENTS_MD_MATCHER_SOCKET=var/matcher/matcher.sock
export AGENTS_MD_MATCHER_LOCK=var/matcher/matcher.lock
export AGENTS_MD_MATCHER_LOG=var/matcher/matcher.log

echo '{"cmd":"tags"}' | /bin/bash pages/ai/xx/agents_md/matcher/request.sh

echo '{"cmd":"match","file":"/abs/path/to/AGENTS.md"}' | /bin/bash pages/ai/xx/agents_md/matcher/request.sh | jq

# custom thresholds (both default 50), only two snippets
echo '{"cmd":"match","file":"/abs/path/to/AGENTS.md","min_similarity":70,"snippets":["css.md","typescript/tsconfig.md"]}' \
  | /bin/bash pages/ai/xx/agents_md/matcher/request.sh | jq

echo '{"cmd":"search","query":{"tags":["css"]}}' | /bin/bash pages/ai/xx/agents_md/matcher/request.sh | jq

# formatted json from a file works too (new lines are removed before sending)
cat request.json | /bin/bash pages/ai/xx/agents_md/matcher/request.sh

# stop the process now, e.g. after "xx compile" - the running process is still the old binary
echo '{"cmd":"stop"}' | /bin/bash pages/ai/xx/agents_md/matcher/request.sh
```

Env vars of `request.sh`: `AGENTS_MD_MATCHER_SOCKET` and `AGENTS_MD_STORAGE/snippets` (required),
`AGENTS_MD_MATCHER_LOCK`, `AGENTS_MD_MATCHER_LOG`, `AGENTS_MD_MATCHER_KEEP_ALIVE_SEC` (all three only passed to the process when it has
to be started), `TIMEOUT_SEC` (default `10`, total time for the request), `MATCHER` (path to the binary, default
from `path.sh`). Exit code `0` when the line has `"ok":true`, `1` otherwise.

From node: `createClient()` of `onDemandSocket.ts`, see `../express/lib/matcherClient.ts` (that is how the express
endpoints talk to matcher, `../express/ENDPOINTS.md`).

By hand, without any client (the process has to run already):

```bash
echo '{"type":"request","data":{"cmd":"tags"}}' | nc -U "${AGENTS_MD_MATCHER_SOCKET}"
echo '{"type":"subscribe"}' | nc -U "${AGENTS_MD_MATCHER_SOCKET}"
```

## Protocol

Lines of json, `\n` terminated (the same as in `onDemandSocket.ts`).

```
request (one per connection):
  client:  {"type":"request","data":{"cmd":"tags"}}
  matcher: {"ok":true,"data":{...answer...}}
  matcher closes the connection

subscribe (connection stays open):
  client:  {"type":"subscribe"}
  matcher: {"event":"changed","tags":[...],"errors":[...]}     every time the state changed

status (one per connection, the only message which doesn't restart AGENTS_MD_MATCHER_KEEP_ALIVE_SEC):
  client:  {"type":"status"}
  matcher: {"ok":true,"data":{"pid":4242,"idle_ms":12000,"keep_alive_ms":300000,"left_ms":288000}}
  matcher closes the connection

kill (one per connection, the process stops with exit 1):
  client:  {"type":"kill"}
  matcher: {"ok":true,"data":{"pid":4242}}
  matcher closes the connection and stops
```

`kill`: stop now, by hand ("stop" button of the UI). The same graceful stop as cmd `stop` and the idle stop
(socket file and lock removed, responses in progress finished), only the exit code is `1` instead of `0`.
Like `status` it is not sent through the on demand clients (they would start the process only to stop it):
`matcherKill()` of `../express/lib/matcherClient.ts`, endpoint `POST /agents_md/matcher/stop`.

```bash
echo '{"type":"kill"}' | nc -U "${AGENTS_MD_MATCHER_SOCKET}"
```

`status`: `idle_ms` - time since the last incoming message, `left_ms` - time to the idle stop. It is not sent
through the on demand clients (they would start the process): express connects to the socket directly
(`matcherStatus()` of `../express/lib/matcherClient.ts`, endpoint `GET /agents_md/matcher/status`).

```bash
echo '{"type":"status"}' | nc -U "${AGENTS_MD_MATCHER_SOCKET}"
```

- `data` of the request is always an object with `cmd` (see "Requests")
- **every answer ends with `tags` and `errors`** (see "Tags", "Errors")
- a request which can't be executed (wrong parameter, file not found ...) is still an answer:
  `{"ok":true,"data":{"error":"message","status":404,"tags":[...],"errors":[...]}}`.
  `status` is the http status for the express endpoint: `400` wrong request, `404` not found, `409` already exists,
  `422` file is not a valid snippet, `500` problem with the disk.
- `{"ok":false,"error":"..."}` is only for problems of the protocol: line is not a valid json (`invalid json`),
  bug in matcher (`internal error of matcher, see its log`)
- json is printed **not formatted: everything in one line**. Use `jq` to format it.
- event `changed` is sent to subscribers after every real change of the state, no matter who made it
  (request or watcher). Messages from matcher don't restart `AGENTS_MD_MATCHER_KEEP_ALIVE_SEC`, only messages to it do.

WARNING: a client retries a request when no complete response arrived, so a request can be delivered twice
(process died after handling, before responding). Harmless for everything except `create` / `delete` / `update`
with `new_file`: the second delivery answers `409` / `404` although the first one did the job.

## Requests

| `cmd`                 | other fields                                            | answer (+ `tags`, `errors`)                                   |
| --------------------- | ------------------------------------------------------- | ------------------------------------------------------------- |
| `match`               | `file`, `min_similarity`, `snippets`                    | `md_file`, `list`                                             |
| `compare`             | `old`, `new`                                            | `similarity`, `new_in_old`, `old_in_new`                      |
| `update_from_snippet` | `snippet`, `project`, `md_file`, `old`, `new`, `dryrun` | `result`, `similarity`, `start`, `end`, `diff`, ...           |
| `add_snippet`         | `snippet`, `targets`                                    | `snippet`, `threshold`, `md_files`                            |
| `remove_snippet`      | `snippet`, `targets`                                    | `snippet`, `threshold`, `md_files`                            |
| `projects`            | -                                                       | `threshold`, `projects`                                       |
| `project`             | `name`                                                  | `threshold`, `project`                                        |
| `project_delete`      | `name`, `dryrun`                                        | `name`, `dryrun`, `deleted`, `remaining`                      |
| `project_restore`     | `name`, `project_dir`                                   | `name`, `restored`                                            |
| `projects_search`     | `query`                                                 | `list`                                                        |
| `snippets`            | -                                                       | `snippets`                                                    |
| `search`              | `query`                                                 | `list`                                                        |
| `dirs`                | `query`                                                 | `list`                                                        |
| `tags`                | -                                                       | -                                                             |
| `get`                 | `file`                                                  | `meta`, `body`                                                |
| `create`              | `file`, `meta`, `body`                                  | `meta`, `body`                                                |
| `update`              | `file`, `new_file`, `meta`, `body`, `propagate`         | `meta`, `body` (+ `report`, `md_files` with `propagate`)      |
| `delete`              | `file`, `propagate`                                     | `deleted`, with `propagate`: `projects`, `md_files`, `report` |
| `sync`                | - (+ projects)                                          | -                                                             |
| `stop`                | -                                                       | -                                                             |

Unknown `cmd`, no `cmd`, `data` which is not an object: `400`.

### match

```json
{
  "cmd": "match",
  "file": "/abs/path/to/AGENTS.md",
  "min_similarity": 50,
  "snippets": ["css.md", "react.md"]
}
```

- `file` (required): path to the md file. Relative path is resolved against the cwd of the **process**, so give
  an absolute one.
- `min_similarity` (integer `0`-`100`, default `50`) - how similar the match has to be to the snippet to say that
  the snippet was found, see "Not found"
- `snippets` (optional): paths relative to `AGENTS_MD_STORAGE/snippets`, spaces around are trimmed.
  - not given: all valid snippets of the library, sorted by path
  - given: only these, in the given order (the same path twice is reported twice). `[]` gives `"list": []`.
  - path which is not in the library: `400` (`snippet doesn't exist: path`)
  - path of an invalid snippet: skipped (it is in `errors`)

Answer (formatted only for readability):

```json
{
  "md_file": "/abs/path/to/AGENTS.md",
  "list": [
    {
      "snippet": "css.md",
      "similarity": 100,
      "similarity_start": 120,
      "similarity_end": 152,
      "description": "Some description of this snippet",
      "created": "2025-06-10 12:50:40",
      "tags": ["css"]
    },
    {
      "snippet": "react.md",
      "similarity": 12,
      "similarity_start": null,
      "similarity_end": null,
      "description": null,
      "created": null,
      "tags": []
    }
  ],
  "tags": ["css", "react", "typescript"],
  "errors": []
}
```

| field                    | meaning                                                                    |
| ------------------------ | -------------------------------------------------------------------------- |
| `md_file`                | path to the md file, exactly as given in the request                       |
| `list`                   | one element per snippet                                                    |
| `snippet`                | path to the snippet relative to `AGENTS_MD_STORAGE/snippets`               |
| `similarity`             | integer `0`-`100`, percent. `100` only for the exact substring (see below) |
| `similarity_start`       | first line of the match in the md file                                     |
| `similarity_end`         | last line of the match in the md file                                      |
| `description`, `created` | from the metadata of the snippet, `null` when missing                      |
| `tags` (of a snippet)    | its tags: lowercase, distinct, in the order of the file. `[]` when none    |

Both positions are **line numbers of the md file, 1-based, inclusive** (like in an editor).

Problems of the request are collected and returned together (`400`, joined with `; `): wrong `min_*`, no `file`,
md file which doesn't exist / is not a file / is empty / can't be read, wrong `snippets`.

### compare

```json
{ "cmd": "compare", "old": "alpha\nbeta\ngamma\ndelta", "new": "alpha\nbeta" }
```

```json
{ "similarity": 50, "new_in_old": 100, "old_in_new": 50, "tags": [], "errors": [] }
```

How much a text changed, scored by the very same algorithm which finds snippets in md files (see "Similarity":
exact substring = `100`, otherwise Sellers on lines). Only the two given texts are involved: no snippets, no files.
Used by the form of a snippet in the UI: body as it was loaded vs the edited body (`../ui/SnippetEditor.tsx`).

- `old`, `new` - required strings (can be empty), `400` otherwise (all problems together, joined with `; `)
- both are compared like bodies of snippets: empty lines at the beginning and at the end don't count
- `new_in_old` - `new` as a snippet looked for in `old` (as the md file): the similarity an md file which still has
  the old text will get once the new text is saved as the snippet. Removing whole lines from the beginning / end
  leaves it `100` (still an exact substring)
- `old_in_new` - the other direction. Only adding lines at the beginning / end leaves it `100`
- `similarity` - the lower of the two, so `100` only when nothing changed. One of the texts empty: `0`

Tests: `tests/011`.

### projects

```json
{ "cmd": "projects" }
```

See "Projects".

### project

```json
{ "cmd": "project", "name": "github.com:stopsopa__stopsopa.github.io.git" }
```

The same as `projects`, only one project: `{"threshold":77,"project":{...one element of "projects"...}}`.
Its json file is read again first (`refresh()`, not waiting for the watcher), so the answer is current right after
a save. `400` no `name`, `404` no such project.

### project_delete

```json
{ "cmd": "project_delete", "name": "github.com:stopsopa__play-app.git", "dryrun": true }
```

"Delete" of a project: its json file **stays**, with `"deleted": true` and the lists of snippets, and the project is
removed from memory (see "Deleted projects"). Md files are not touched.
Answer: `{"name":..,"dryrun":true,"deleted":false,"remaining":[{"md_file":"AGENTS.md","snippets":["css/a.md"]}]}`.

- `remaining`: md files which still have text of any matching snippet, listed or not. Not empty: the real run is
  refused with `409`
- `dryrun` (optional boolean): nothing is written, only `remaining`
- already deleted: the same answer as after a delete, nothing is written
- `400` no `name`, `404` no such json file, `422` invalid json file

### project_restore

```json
{ "cmd": "project_restore", "name": "github.com:stopsopa__play-app.git", "project_dir": "dir/of/repo" }
```

Takes `"deleted"` off the json file, the project is in memory again. `project_dir` (optional) replaces the one of the
file. Answer: `{"name":..,"restored":true}`, `false` - the project is not deleted, nothing was changed.

### projects_search

```json
{ "cmd": "projects_search", "query": { "name": "play app", "snippets": "grug" } }
```

See "Search of projects". No `query` is the same as `{}`: all projects.

### snippets

```json
{ "cmd": "snippets" }
```

See "Snippets in sync".

### search

```json
{ "cmd": "search", "query": { "tags": ["css"], "description": "nesting" } }
```

See "Search". No `query` is the same as `{}`: all snippets.

### dirs

```json
{ "cmd": "dirs", "query": "no" }
```

See "Dirs". No `query` is the same as `""`: all directories. `query` which is not a string: `400`.

### tags

```json
{ "cmd": "tags" }
```

Answer: only `tags` and `errors`. See "Tags".

### get

```json
{ "cmd": "get", "file": "typescript/tsconfig.md" }
```

`file` - path relative to `AGENTS_MD_STORAGE/snippets`, in all four commands below:

- required, has to end with `.md`
- only characters `A-Z a-z 0-9 _ - . /` (no `\`, `%`, spaces, ...)
- not absolute, no empty, `.` or `..` segments (`a//b.md`, `./a.md`, `a/../b.md` are refused)
- its real path (symlinks resolved) has to stay inside of `AGENTS_MD_STORAGE/snippets`

So nothing outside of `AGENTS_MD_STORAGE/snippets` can be read / written / deleted.

Answer - the form `create` and `update` answer with too:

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

- `meta.description` / `meta.created` - `null` when missing
- `body` - everything after the metadata section, without empty lines at the beginning and at the end
- the file is read from the disk again before answering, so the answer is current also when the watcher
  didn't report a change yet

Errors: `400` wrong `file`, `404` no such file, `422` the file is not a valid snippet (message as in `errors`).

### create

```json
{
  "cmd": "create",
  "file": "directory/another/file.md",
  "meta": { "description": "Some description", "tags": ["css", "node"] },
  "body": "content"
}
```

- `file` - can't exist yet (`409`). Missing directories (`directory/another/`) are created first.
- `meta.description` - mandatory, not empty, one line
- `meta.tags` - optional array of strings. Stored lowercase, trimmed, distinct, as one line `tags: css, node`.
  A tag can't contain `,` or a new line (`400`). Not sent or `[]` - snippet without tags.
- `body` - mandatory, not empty
- `created` of the metadata is generated (`YYYY-MM-DD HH:MM:SS`, local time). Other keys of `meta` are ignored.
  Top level `created` in the request overrides the generated value - it exists for tests (fixed output).

File which is written (always this form, see "Metadata section of a snippet"):

```
---
description: "Rule: use css"
created: 2025-06-10 12:50:40
tags: css, node
---

content
```

A value is written plain when yaml reads it back as the same text, otherwise in double quotes
(`: ` or ` #` inside, `:` at the end, not a letter / digit at the beginning, `null`).
So snippets written by matcher always have valid yaml.

### update

```json
{
  "cmd": "update",
  "file": "directory/another/file.md",
  "new_file": "other/place.md",
  "meta": { "description": "New description" },
  "body": "new content"
}
```

`file` (has to exist, `404`), `meta.description`, `body` - mandatory, the same rules as in `create`.

- `created` and other metadata keys of the existing file are kept, in their order (`created` is generated when
  the file had none). Values are written back as one line of text (a yaml sequence as `a, b`).
- `meta.tags`: **not sent - tags of the file are kept**, array - replaces them, `[]` - removes the `tags` line
- `descripton` typo key is replaced by `description`, `tag` by `tags`
- existing file which is not a valid snippet has nothing to keep: it is overwritten with a valid one
- `new_file` (optional) - **move / rename**: `file` is where the snippet is now, `new_file` where it should be.
  The same rules as `file` in `create`: can't exist yet (`409`, nothing is changed then), missing directories
  are created. The snippet (with the new description / body / tags) is written to `new_file`, then the old file is
  removed together with directories left empty. `meta.relative_path` of the answer is the new path.
  Not sent, empty or the same as `file` - no move.
- after a move **projects follow**: all projects in memory are iterated and in every `snippets` list which has the
  old path it is replaced by the new one (in its place, the new one already on that list: the old one is only
  removed) - in memory and, for every project changed that way, in its json file (see "Projects").
  The answer of a move has one more key, projects which listed the snippet:
  `"projects": [{ "name": "github.com:a__b.git", "error": null }]`. `error`: the json file couldn't be written
  (the snippet is moved anyway, that project still lists the old path - reported as `missing` by cmd `projects`).
  `AGENTS_MD_STORAGE/projects` not set: `[]`. Md files of the projects are not touched (the text of the snippet is the same).

- `propagate` (optional) - **a changed body goes also to md files** of projects which list the snippet. The whole
  design: `../CHANGE_SNIPPET_CONTENT.md`, code: `src/propagate.rs`, `src/journal.rs`, tests: `tests/012`.

  | `propagate`               | what happens                                                                                   |
  | ------------------------- | ---------------------------------------------------------------------------------------------- |
  | not sent, `null`, `false` | as above: only the snippet is saved                                                            |
  | `"dryrun"`                | **nothing is written** (snippet, md files, report, journal). The answer says what would happen |
  | `true`                    | snippet saved (and moved), md files updated, report written                                    |

  Answer of `"dryrun"` (no `meta` / `body`):
  `"dryrun": true, "threshold": 77, "report": null, "body_changed": true, "rename": null | {"from", "to", "projects": [..]}, "md_files": [..], "errors": []`.
  Answer of `true`: the snippet as usual (+ `projects` after a move) and
  `"dryrun": false, "threshold": 77, "report": "/abs/reports/2026-12-13_10-15-02_css__nesting/update.sh" | null, "md_files": [..], "errors": [..]`.
  `md_files`: one element per md file which lists the snippet, the form of the answer of `update_from_snippet`
  (below). Empty (and `report` `null`) when the body is not changed or nothing lists the snippet.
  Every md file updated (`replaced` / `already`): nothing is left for `update.sh` - the directory of the report
  is removed at the end and `report` is `null` (the same for `delete` with `propagate`).
  `errors`: general problems (journal / `update.sh` can't be written). The directory of the report which can't be
  created is `500` before anything is saved - no md file is replaced without the trace of it.

  Order of the real run: journal entry -> `[AGENTS_MD_STORAGE]/reports/[yyyy-mm-dd_hh-mm-ss]_[snippet]/old.md`, `new.md`
  -> snippet saved (+ move, + rename in projects) -> every md file (`diffs/[project]__[md_file].diff` for each
  replaced one) -> `update.sh` -> journal entry done.

  **Journal** (`[AGENTS_MD_STORAGE]/reports/journal.json`, `src/journal.rs`): the same real run delivered twice (see
  WARNING in "Protocol") is executed once. Key: md5 of `file`, `new_file`, `meta.description`, `meta.tags`, `body`
  of the request. The newest entry of the snippet has that key and is done: the stored answer is returned, nothing
  is executed. Not done (the process died in the middle): executed again into the same directory of the report.
  Entries older than an hour are removed at the beginning of every real run.

### update_from_snippet

```json
{
  "cmd": "update_from_snippet",
  "snippet": "css/nesting.md",
  "project": "github.com:stopsopa__play-app.git",
  "md_file": "AGENTS.md",
  "old": "/abs/reports/2026-12-13_10-15-02_css__nesting/old.md",
  "new": "/abs/reports/2026-12-13_10-15-02_css__nesting/new.md",
  "dryrun": true
}
```

**One md file of one project**: the body of a snippet from the file `old` is replaced there with the body from the
file `new`. It is what `update.sh` of a report calls (through `../cli/matcher.sh`, which prints the answer for
a human and turns it into an exit code), and what cmd `update` with `propagate` does for every md file.
Design: `../CHANGE_SNIPPET_CONTENT.md`, code: `src/propagate.rs`.

- `snippet`, `project`, `md_file` - required, named the way the json file of the project names them (never a path
  of an md file: only md files of registered projects can be touched). `old`, `new` - required, absolute paths of
  files with the bodies (no metadata section). `dryrun` - optional boolean.
- wrong / missing parameters, files which can't be read: `400`, all problems together
- the json file of the project is read again first
- `remove` (optional boolean) - **remove mode**, for the report of a deleted snippet (cmd `delete` with
  `propagate`): the body from `old` is cut out of the md file, `new` is not given. Differences:
  - the md file doesn't have to list the snippet (the delete took it off `snippets` of the project)
  - `replaced` = the lines were removed (with one of the empty lines around the snippet when it had them on both
    sides), `already` = the body is not in the md file (similarity below the threshold). No `not_found`
  - the answer has `"remove": true`
- called through `../cli/matcher.sh` (as `update.sh` of a report does) the result becomes the exit code: `0` only
  for `replaced` and `already`, `1` for everything else (directory of the project / md file doesn't exist, not in
  sync, not found, any error) - table in `../CHANGE_SNIPPET_CONTENT.md` "update_from_snippet"

```json
{
  "dryrun": true,
  "threshold": 77,
  "project": "github.com:stopsopa__play-app.git",
  "project_dir_abs": "/abs/play-app",
  "md_file": "AGENTS.md",
  "md_file_abs": "/abs/play-app/AGENTS.md",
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
```

Checks, in this order - the first which fails decides about `result`:

| `result`      | when                                                                                                                                                                                                               |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `error`       | project not registered / invalid, md file not in its `md_files`, md file doesn't list the snippet, directory of the project or the md file doesn't exist, md file can't be read / written (`error` has the reason) |
| `not_in_sync` | the project is not in sync - the rule of cmd `projects`, all md files of the project. `missing`, `extra`, `conflicts`: what is wrong                                                                               |
| `already`     | the new body is in the md file (`start` - `end`). Nothing is written, the file is not touched at all                                                                                                               |
| `replaced`    | the old body was found with similarity >= `similarity_threshold_percentage` of `config.json` (`500` when it is not there): lines `start` - `end` are replaced with the new body. `dryrun`: would be replaced       |
| `not_found`   | it was not. `similarity`: the best one found                                                                                                                                                                       |

- **in sync is measured with the library as it was before the change**: for `snippet` the old body is used in md
  files which still have it, the new body in the ones already updated. The snippet missing in the md file of the
  request itself is not "not in sync" - it is `not_found`.
- checks before the md file is read: the directory of the project exists (`failed: "directory"` - the repository
  is not cloned on this machine) and it is the git repository of the project (`failed: "git"`): remote `origin`
  (`git -C dir remote get-url origin`, in the answer as `git_remote`) has to name the same repository as the name
  of the project - ssh and https urls are both fine, compared without protocol, user and `.git`. Another repository
  (or no git repository) in that directory is never touched.
- `failed`: the check which stopped the update - `registered`, `directory`, `git`, `exists`, `writable`, `in_sync`, `found`, `write`
  (the real write failed) - the checks before it passed, the ones after it were not made. `null`: nothing stopped
  it (`replaced` / `already`). The UI lists the checks of every md file from it.
- `diff`: unified diff of the replaced block (`-` lines are the lines of the md file). A real replace keeps it in
  `diffs/[project]__[md_file].diff` next to the file `old`.
- **`dryrun` writes nothing. The real run is idempotent**: the second call answers `already`. Also when one body is
  a part of the other (lines added / removed at the end): both are looked for, found at the same place the longer
  one is what the md file has.
- the md file is written as a whole (temporary file + rename), everything outside of the replaced lines stays
  byte for byte

Report of a save, written by cmd `update` with `"propagate": true`:

```
[AGENTS_MD_STORAGE]/reports/
  journal.json
  2026-12-13_10-15-02_css__nesting/
    update.sh     /bin/bash update.sh: dry run of every md file, /bin/bash update.sh --force: updates them
    old.md        body before the save
    new.md        body after the save
    diffs/        what was replaced in md files
```

### add_snippet

```json
{
  "cmd": "add_snippet",
  "snippet": "css/nesting.md",
  "targets": [{ "project": "github.com:stopsopa__play-app.git", "md_file": "AGENTS.md" }]
}
```

**One snippet added to many md files of projects** (`src/add_snippet.rs`). Button "add to projects" of the tab
"Snippets" of the UI, through `POST /agents_md/snippet/add_to_projects` of express. For every target, in order:

1. project registered, md file in its `md_files`, directory of the project exists and is the git repository of the
   project (remote `origin`, the same check as `update_from_snippet`) - otherwise `"error"`
2. md file doesn't exist: `"missing"`, nothing is written (the file is not created)
3. body of the snippet found in the md file (exact, or similarity >= `similarity_threshold_percentage` of
   `config.json`): `"already"`, the md file is not written
4. otherwise the body is appended at the end of the md file (one empty line before it, a new line after it; the file
   is written whole: temporary file + rename): `"added"`

`"already"` and `"added"`: the snippet is put on `snippets` of that md file in the json file of the project (when it is
not there yet - `"listed": true`). A failed write of the json file: `"error"`.

```json
{
  "snippet": "css/nesting.md",
  "threshold": 77,
  "md_files": [
    {
      "project": "github.com:stopsopa__play-app.git",
      "md_file": "AGENTS.md",
      "project_dir_abs": "/abs/play-app",
      "md_file_abs": "/abs/play-app/AGENTS.md",
      "result": "added",
      "start": 41,
      "end": 52,
      "listed": true,
      "error": null
    }
  ]
}
```

`start` / `end`: lines of the body in the md file (1-based, inclusive), `null` for `"missing"` / `"error"`.
`400`: no / not valid snippet, empty body, no / wrong `targets` - nothing is written. No report, no journal: nothing
is replaced, only added.

### remove_snippet

```json
{
  "cmd": "remove_snippet",
  "snippet": "css/nesting.md",
  "targets": [{ "project": "github.com:stopsopa__play-app.git", "md_file": "AGENTS.md" }]
}
```

**One snippet detached from many md files of projects, the snippet itself stays in the library**
(`src/remove_snippet.rs`) - the reverse of `add_snippet`. Button "detach from projects" of the tab "Snippets" of the
UI, through `POST /agents_md/snippet/remove_from_projects` of express. For every target, in order:

1. project registered, md file in its `md_files`, directory of the project exists and is the git repository of the
   project (remote `origin`) - otherwise `"error"`, nothing is touched
2. md file doesn't exist: `"missing"`, there is nothing to cut out
3. body of the snippet found in the md file (exact, or similarity >= `similarity_threshold_percentage` of
   `config.json`): its lines are removed, with one of the empty lines around it when it had them on both sides (as in
   the remove mode of `update_from_snippet`; the file is written whole: temporary file + rename): `"removed"`
4. body not in the md file (also: the snippet is invalid - no body to look for): `"not_found"`, the md file is not
   written

`"missing"`, `"removed"` and `"not_found"`: the snippet is taken off `snippets` of that md file in the json file of
the project (when it was there - `"unlisted": true`). A failed write of the json file: `"error"`.

Differences from `delete` with `propagate`: the file of the snippet is not removed, only the given md files are
touched (not every one which lists it), the project doesn't have to be in sync, no report and no journal.

Answer: as `add_snippet`, with `result` above and `unlisted` instead of `listed`. `start` / `end`: lines the body had
in the md file before it was removed (1-based, inclusive), `null` unless `"removed"`.
`400`: no `snippet`, snippet not in the library, no / wrong `targets` - nothing is written.

### Empty directories

No empty directory is left in the snippets dir (the dir itself always stays):

- `delete`, `update` with `new_file`: the directories that snippet has left empty are removed, from its directory
  up to the snippets dir - only that path, nothing else is walked
- `create` / a move which failed: the directories made for it a moment ago are removed
- a file removed or moved away **outside of matcher** (by hand, by git): the watcher does the same for its path
- everything else - directories which were already empty, left by something matcher didn't see: removed when the
  process starts and by cmd `sync` (the whole snippets dir is walked, any depth)

Never removed: a directory which is not really empty (a `.DS_Store` is a file), directories whose name starts
with `.` with everything inside.

### delete

```json
{ "cmd": "delete", "file": "directory/another/file.md" }
```

Removes the file. Parent directories left empty are removed too (never `AGENTS_MD_STORAGE/snippets` itself).
Answer: `{"deleted":"directory/another/file.md","tags":[...],"errors":[...]}`. No such file: `404`.

- `propagate` (optional) - **the deleted snippet is also removed from projects which list it**. Design:
  `../CHANGE_SNIPPET_CONTENT.md` "Delete of a snippet", code: `src/crud.rs` (`delete_dryrun()`,
  `delete_propagate()`), `src/propagate.rs` "Remove mode", tests: `tests/012`.

  | `propagate`               | what happens                                                                                       |
  | ------------------------- | -------------------------------------------------------------------------------------------------- |
  | not sent, `null`, `false` | as above: only the file of the snippet is removed, projects are not touched                        |
  | `"dryrun"`                | **nothing is written**. The answer: projects which list the snippet and what would happen          |
  | `true`                    | body removed from md files, report written, snippet taken off `snippets` of projects, file removed |

  Answer of `"dryrun"` (json files of projects are read again first, so it can be asked many times):
  `"dryrun": true, "remove": true, "threshold": 77 | null, "report": null, "projects": [{"name", "project_dir_abs", "md_files": [..]}], "md_files": [..], "errors": []`.
  Answer of `true`:
  `"deleted": "css/nesting.md", "dryrun": false, "remove": true, "threshold": 77 | null, "report": "/abs/reports/2026-12-13_10-15-02_css__nesting__deleted/update.sh" | null, "projects": [{"name", "error"}], "md_files": [..], "errors": [..]`.
  `projects` of the dry run: projects which list the snippet, each with its md files which do. Of the real run:
  projects whose json file was rewritten (`error`: the write failed).
  `md_files`: one element per md file which lists the snippet, the form of the answer of `update_from_snippet`
  with `remove` (below): `replaced` = lines of the snippet removed (dry run: would be), `already` = the body is
  not in the md file, the rest (`not_in_sync`, `error`) = not touched, left for `update.sh` of the report.
  Nothing lists the snippet (or the snippet is invalid - no body to look for): no md file is touched, no report.

  Order of the real run: journal entry -> `[AGENTS_MD_STORAGE]/reports/[yyyy-mm-dd_hh-mm-ss]_[snippet]__deleted/old.md`
  -> every md file (`diffs/...diff` for each cleaned one) -> `update.sh` (calls `update_from_snippet` with
  `--remove`) -> snippet taken off `snippets` of every project -> file removed -> journal entry done.
  Journal: key = md5 of `"delete"` + `file`. The newest entry of the snippet has that key, is done and the snippet
  doesn't exist: the same delete delivered again, the stored answer is returned. Not done: executed again into
  the same report.

### sync

```json
{ "cmd": "sync" }
```

Reads the whole library from the disk again (the same as on start). Normally not needed: the watcher does it.
For moments when the answer has to be current for sure right after files were changed by hand (tests do that),
or when the watcher couldn't be started (see the log).

### stop

```json
{ "cmd": "stop" }
```

Answered like `tags`, then the process stops the same way as after `AGENTS_MD_MATCHER_KEEP_ALIVE_SEC` of silence.
The next request starts a new process - with the current binary.

## State in memory

On start the process walks `AGENTS_MD_STORAGE/snippets` and reads every `*.md` file (any depth, symlinks are followed).
One entry per file, key = path relative to the directory (separator `/`), sorted by path:

| entry   | content                                                                                         |
| ------- | ----------------------------------------------------------------------------------------------- |
| valid   | parsed metadata (`description`, `created`, `tags`, all keys in the order of the file), lines of |
|         | the body, words of the description and of the body (for fuzzy search)                           |
| invalid | message why (see "Errors")                                                                      |

Requests work only on this state: `match` / `search` / `tags` don't touch snippet files at all
(`match` reads only the md file).

The state follows the disk. There are a few methods for that (`src/state.rs`) and **everybody who changes files
uses the same ones**:

| method              | when                                         | what it does                                           |
| ------------------- | -------------------------------------------- | ------------------------------------------------------ |
| `refresh_file(rel)` | one file was written / may have changed      | reads + parses it, replaces its entry. File is gone -> |
|                     |                                              | entry is removed                                       |
| `remove(rel)`       | a file or a directory is gone                | removes the entry `rel` and everything under `rel/`    |
| `sync_dir(rel)`     | a directory appeared / was moved in          | walks it: entries of missing files are removed, every  |
|                     |                                              | found file is refreshed                                |
| `sync_all()`        | start, `sync`, watcher lost events           | `sync_dir` of the whole library                        |
| `sync_path(path)`   | watcher: "something happened with this path" | looks what is there now and calls one of the above     |

All of them compare with what is in memory and report a change only when something really changed. So the same
change handled twice (matcher wrote a file and refreshed it, then the watcher reports the same file) does nothing
the second time.

How each operation keeps the state in sync:

| operation                     | calls                                                         |
| ----------------------------- | ------------------------------------------------------------- |
| `get`                         | `refresh_file(file)` before answering                         |
| `create`                      | write, `refresh_file(file)`                                   |
| `update` in place             | write, `refresh_file(file)`                                   |
| `update` with `new_file`      | write new, `refresh_file(new_file)`, remove old + empty       |
|                               | directories, `refresh_file(file)` (removes the entry)         |
| `delete`                      | remove file + empty directories, `refresh_file(file)`         |
| file added / edited by hand   | watcher -> `sync_path` -> `refresh_file`                      |
| file removed by hand          | watcher -> `sync_path` -> `remove`                            |
| new directory with files      | watcher -> `sync_path` -> `sync_dir`                          |
| file / directory moved (`mv`) | watcher: old path -> `remove`, new path -> `refresh_file` /   |
|                               | `sync_dir`                                                    |
| directory removed (`rm -rf`)  | watcher -> `sync_path` -> `remove` (with everything under it) |

`tags` and `errors` of every answer are computed from the state **after** the request was executed, so the answer
of `create` / `update` / `delete` already has the new list of tags.

## Projects

A project = one json file `${AGENTS_MD_STORAGE}/projects/${name}.json` (written by express,
`../express/lib/projectFile.ts`. Matcher writes it in one case only: a snippet was moved / renamed - cmd `update`
with `new_file` - and its path is replaced in `snippets`, `rename_snippet()` of `src/projects.rs`. Each such file is
read again from the disk just before, and written in the form express writes: 2 spaces, new line at the end).
Matcher keeps all of them parsed in memory (`src/projects.rs`,
field `projects` of the state), so the whole list of projects can be iterated fast (e.g. "which projects list this
snippet"), without reading every file again.

```json
{
  "project_dir": "SPECIAL_web/SPECIAL_web",
  "md_files": [{ "md_file": "AGENTS.md", "snippets": ["css/nesting.md"] }]
}
```

- only `*.json` files directly in the directory (no subdirectories), name = file name without `.json`
- `project_dir`: relative to `AGENTS_MD_WORKDIR` (cwd of the process when not set) or absolute
- the state follows the disk: on start, cmd `sync`, and the watcher (every save / delete of a json file by express,
  editor, git). Changes of projects don't change `tags` / `errors`, so no event `changed` for them
- invalid json file: the project is reported with `error`, logged once
- `AGENTS_MD_STORAGE/projects` not set: nothing tracked, cmd `projects` answers `500`.
  **The process reads it only on start**: express passes it (resolved, absolute) together with `AGENTS_MD_WORKDIR`,
  `request.sh` exports both when set. A process started without them has to be stopped to get them.

### Deleted projects

A json file with `"deleted": true` is skipped: not in memory, so no cmd knows that project (`404`). Only
`project_delete` and `project_restore` read such a file. The lists of snippets are kept in it on purpose: after a restore
the md files can be filled from them again. Snippets renamed / deleted in the library in the meantime are **not**
followed in deleted projects - after a restore such a path is `missing`.

### In sync

cmd `projects`, for every md file of every project (md files are not watched - read from the disk on every request):

- **matching** = valid snippets of the library found in the md file: position found (default `min_similarity`
  `50`) and `similarity >= similarity_threshold_percentage` of `../config.json` - the same rule as
  "Matching snippets" of the UI. `similarity_threshold_percentage` missing in the config: `500`
- `missing` = listed in `snippets`, not matching (also a listed path which is not in the library)
- `extra` = matching, not listed in `snippets` (add it to the list, or remove it from the md file) - except the ones
  excluded by a listed snippet, see "Overlapping snippets"
- `conflicts` = listed snippets which overlap each other, see "Overlapping snippets"
- `stale` = listed and matching, but the text in the md file is not exactly the body of the snippet (similarity
  below `100`): `[{ "snippet": "css/a.md", "similarity": 97 }]`. The snippet was changed in the library, or its
  text was edited in the md file. The same strictness as cmd `snippets` ("Snippets in sync"), from the side of the
  project - so a project is never "in sync" while one of its snippets is reported as not the same in its md file.
- `in_sync` = no `missing`, no `extra`, no `conflicts`, no `stale`, the file could be read. Not existing md file = empty file
  (nothing matches)
- `in_sync` of a project = all its md files in sync (project without md files: `true`, invalid json: `false`)
- `{ "cmd": "projects", "exclude_missing": true }` - the answer without projects whose directory doesn't exist
  (`"cloned": false`). Only the answer is filtered, all projects stay in memory. Not a boolean: `400`.
- **directory of the project doesn't exist** (repository not cloned on this machine, or moved): `"cloned": false`
  and `"in_sync": null` - not known, and not "not in sync": nothing can be compared and nothing can be fixed from
  here. Its md files are listed with `"exists": false`, `"in_sync": null` and empty `missing` / `extra` /
  `conflicts` / `stale` - the snippets are not missing in a file, the whole project is. Every project also has
  `project_dir_abs`. Cmd `snippets` follows: rows of such a project have `"cloned": false`, `"in_sync": null` and
  don't make a snippet "not in sync".

```json
{
  "threshold": 77,
  "projects": [
    {
      "name": "github.com:stopsopa__stopsopa.github.io.git",
      "in_sync": false,
      "error": null,
      "md_files": [
        {
          "md_file": "AGENTS.md",
          "md_file_abs": "/abs/SPECIAL_web/SPECIAL_web/AGENTS.md",
          "exists": true,
          "in_sync": false,
          "missing": [],
          "extra": ["context/grug.md"],
          "conflicts": [],
          "error": null
        }
      ]
    }
  ],
  "tags": [],
  "errors": []
}
```

### Overlapping snippets

The library can have more than one snippet for the same text: versions of a snippet for different projects, or a
bigger snippet and a smaller one which is a part of it. All of them match the same lines of the md file, and only one
can be the one the md file is kept in sync with.

- two matching snippets **overlap** when the lines of their matches (`similarity_start` - `similarity_end`) share at
  least one line
- nothing about it is stored. The choice is what is in `snippets`: **a not listed matching snippet which overlaps a
  listed matching one is excluded** - not reported in `extra`, ignored by `in_sync`
- a not listed matching snippet which overlaps no listed one is a regular `extra`: somebody has to be chosen
- two listed matching snippets which overlap each other: both in `conflicts`, not in sync (the UI can't produce it -
  its "pick" takes overlapping ones off the list - only a json edited by hand)
- a listed snippet which doesn't match anymore is `missing` and excludes nobody

Overlapping doesn't have to be complete. `a` lines 1-7, `b` lines 5-11, `c` lines 9-16 (`a` and `c` share nothing):

| `snippets` | `extra`       | `conflicts` | `in_sync` |
| ---------- | ------------- | ----------- | --------- |
| `[]`       | `a`, `b`, `c` |             | `false`   |
| `[b]`      |               |             | `true`    |
| `[a]`      | `c`           |             | `false`   |
| `[a, c]`   |               |             | `true`    |
| `[a, b]`   |               | `a`, `b`    | `false`   |

### Snippets in sync

cmd `snippets` - the other direction of cmd `projects`: for every valid snippet of the library, is it **exactly**
the same in every md file which lists it (`src/projects.rs` `snippets_status()`)? E.g. the snippet was edited in the
library and md files of some projects still have the old text.

```bash
echo '{"cmd":"snippets"}' | /bin/bash pages/ai/xx/agents_md/matcher/request.sh | jq '.snippets[] | select(.in_sync == false)'
```

- md files checked for a snippet = md files of all projects which have it in their `snippets`. Nothing else: an md
  file where the snippet only matches (not listed) is not checked (that is `extra` of cmd `projects`)
- `in_sync` of a row = `similarity` `100` (exact substring, "Similarity"). `99` and less = `false`. Cmd `projects`
  agrees with it: there such a snippet is `stale` and its md file / project is not in sync either (the threshold
  `similarity_threshold_percentage` only decides if it is `missing`). No config is needed here.
  md file not on the disk: `similarity` `0`, `exists` `false`. md file which can't be read: `error`, `false`
- `in_sync` of a snippet = all its rows in sync. Snippet listed nowhere: `true`, `"md_files": []`
- skipped: projects with an invalid json file (reported by cmd `projects`), listed paths which are not valid
  snippets of the library (`missing` of cmd `projects`)
- md files are read from the disk on every request, only the ones which list something
- `AGENTS_MD_STORAGE/projects` not set on start: `500`

```json
{
  "snippets": [
    {
      "snippet": "context/grug.md",
      "in_sync": false,
      "md_files": [
        {
          "project": "github.com:stopsopa__stopsopa.github.io.git",
          "md_file": "AGENTS.md",
          "md_file_abs": "/abs/SPECIAL_web/SPECIAL_web/AGENTS.md",
          "exists": true,
          "similarity": 93,
          "in_sync": false,
          "error": null
        }
      ]
    },
    { "snippet": "css/nesting.md", "in_sync": true, "md_files": [] }
  ],
  "tags": [],
  "errors": []
}
```

## Watcher

The process watches `AGENTS_MD_STORAGE/snippets` recursively (crate `notify`: FSEvents on macOS, inotify on Linux),
so changes made outside of matcher (editor, `git checkout`, `mv`, `rm -rf`) land in the state without any request.

- events of the system are used only as "look at this path": what exactly an event means differs between systems
  (a rename can be one event or two, a moved directory gives no events for files inside), so `sync_path()` checks
  what is on the disk now and acts on that
- events arriving within 50 ms are handled together (one save in an editor = a few events)
- watcher error, "rescan needed" from the system, path outside of the library: the whole library is read again
- it is asynchronous: a change is visible in answers a moment later (usually well below a second).
  When the answer has to be current for sure: `sync` first.
- when the watcher can't be started the process still works (the reason is in the log), changes made outside of
  matcher need `sync` then
- only `*.md` files are snippets, other files are ignored
- `AGENTS_MD_STORAGE/projects` (when set) is watched too, not recursively: its events go to `projects.sync_path()`

## Errors

Matcher tries to work as stable as possible. An invalid snippet in the library **doesn't stop anything**:
it is skipped by `match` / `search` / `tags`, and reported

- in `errors` (array of strings, sorted by path) at the end of **every** answer, as long as the file is invalid
- in the log of the process, once, when the problem is found

```json
{ "tags": ["css"], "errors": ["snippet has no body after the metadata section: css/new.md"] }
```

Messages (path relative to `AGENTS_MD_STORAGE/snippets`):

| snippet                                                            | message                                                                                                             |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------- |
| no characters or only whitespace                                   | `snippet is empty: path`                                                                                            |
| no separator at all                                                | `snippet has no metadata section (some text and then a line of 3 or more dashes is required before the body): path` |
| only the leading separator, no closing one                         | the same                                                                                                            |
| no text before the closing separator (`---` and `---` right after) | the same                                                                                                            |
| nothing (or only whitespace) after the metadata section            | `snippet has no body after the metadata section: path`                                                              |
| metadata is not a valid yaml                                       | `snippet has invalid yaml in the metadata section: path (message of the parser with line and column)`               |
| file can't be read (permissions, not utf-8)                        | `snippet can't be read: path (message of the system)`                                                               |

The entry of an invalid file disappears from `errors` when the file is fixed or removed.

Problems of a single request are a different thing: `error` + `status` in the answer to that request only,
see "Protocol".

## Similarity

For every snippet (its body, see "Metadata section of a snippet". Everywhere below "snippet" means the body):

1. **exact check**: the snippet is a substring of the md file -> `similarity: 100`,
   `similarity_start` / `similarity_end` = lines where the substring starts / ends. Done.
2. otherwise **Sellers on lines** (details in ../TOOLS.md):
   - lines are compared after trimming trailing whitespace
   - insert / delete of a line costs `1`
   - replace of line A with line B costs `levenshtein(A, B) / max(A.length, B.length)`,
     but when that is more than `0.5` the lines are just different lines and the cost is `1`
     (without it a missing line of the snippet is "replaced" by any unrelated neighbour line of the md file
     and the range grows by lines which don't belong to the match)
   - result: `distance`, `similarity_start`, `similarity_end`
   - when a few alignments have the same distance: a line of the md file different than the line of the snippet
     is never taken into the range at its edges, and an extra line of the md file between two matching lines is
     part of the range
3. `similarity = floor(max(0, 1 - distance / number of lines of the snippet) * 100)`
4. `100` is reserved for step 1. When step 3 gives `100` (difference only in trailing whitespace) it is reported as `99`.

When more than one place in the md file has the same best distance, the first one wins.

### Not found

Sellers always returns some best match, even when the snippet is not in the md file at all.
So when `similarity` is lower than `min_similarity` (default `50`):

- `similarity` is still the calculated number
- `similarity_start`, `similarity_end` are `null`

The same when no line of the md file was matched at all (`similarity` `0`): there is no range to show,
also with `"min_similarity": 0`.

## Search

```bash
echo '{"cmd":"search","query":{"description":"type stripping","tags":["node"]}}' | /bin/bash request.sh | jq
```

Ranks all valid snippets of the library against a query.

### Query

```json
{
  "description": "type stripping",
  "body": "tsconfig strict",
  "path": "style/web coding",
  "tags": ["node", "typescript"],
  "dir": ["node_js", "typescript"],
  "priority": ["tags", "description"]
}
```

Every key is optional. Five **criteria**, each gives every snippet its own score `0`-`100`:

| key           | type     | compared with                                           | how      |
| ------------- | -------- | ------------------------------------------------------- | -------- |
| `description` | string   | `description` of the metadata (`descripton` typo works) | fuzzy    |
| `body`        | string   | body of the snippet                                     | fuzzy    |
| `path`        | string   | whole path relative to the snippets dir, with file name | fuzzy    |
| `tags`        | string[] | `tags` of the metadata (see "Tags")                     | counting |
| `dir`         | string[] | directories of the path relative to the snippets dir    | counting |

- a criterion with nothing to search for (`""`, only whitespace, `[]`, `null`, key not present) is **not given**:
  it doesn't take part in the score at all
- `priority`: string[], names of criteria, see "Score"
- query which is not an object, unknown key, wrong type, unknown or repeated element of `priority` - `400`,
  all problems in one message (each starts with `search query:`, joined with `; `).
  Unknown keys are errors on purpose: a typo (`descripton`) would silently search for nothing.

### Fuzzy: `description`, `body`, `path`

Text is compared word by word, so order of words and everything around them doesn't matter.

1. both texts: lowercase, split into words. Word = letters, digits and `_`, everything else separates words
   (`type-stripping` is two words, `node_js` is one)
2. for every word of the query: the best similarity among words of the snippet's text

   | word of the query vs word of the text                      | similarity                                               |
   | ---------------------------------------------------------- | -------------------------------------------------------- |
   | the same                                                   | `1`                                                      |
   | part of it (`script` in `typescript`, `nest` in `nesting`) | `0.8 + 0.2 * length of query word / length of text word` |
   | similar (typo): levenshtein / longer length `< 0.5`        | `1 - levenshtein / longer length`                        |
   | anything else                                              | `0`                                                      |

3. score = average over words of the query, `* 100`

"Part of it" is there for searching while typing: `types` already finds `typescript`. The limit `0.5` is the same idea
as in matching of lines: without it every word matches every other word a little.

`path`: the path relative to `AGENTS_MD_STORAGE/snippets` split into words the same way, file name and extension
included: `style/web-general-coding-style.md` -> `style`, `web`, `general`, `coding`, `md`. So `style web coding`
gives `100`, `css nest` finds `css/nesting.md`. Unlike `dir` (whole directory names, counting) it is fuzzy and sees
the file name.

`path` differs in step 2: **every occurrence counts**. Words of the path are not made distinct, and the
similarities of a query word to all words of the path are joined as "at least one matches":
`1 - (1 - s1) * (1 - s2) * ...`. Never above `1`, one exact match already gives `1`, each next partial match brings
it closer to `1`. Query `tyle` (`0.96` against `style`): `style/react.md` -> `96`,
`style/general-coding-style.md` -> `1 - 0.04 * 0.04` -> `100`.

Example, query `typscript nestin`: description `Use native css nesting` -> `nestin` is part of `nesting`
(`0.8 + 0.2 * 6/7 = 0.97`), `typscript` matches nothing (`0`) -> `(0.97 + 0) / 2` -> `49`.

### Counting: `tags`, `dir`

`score = how many elements of the query the snippet has / number of elements of the query * 100`

- elements are compared whole, lowercase, trimmed. Repeated element counts once.
- `tags`: against tags of the snippet. `["node", "typescript"]`: snippet with both -> `100`, with one -> `50`
- `dir`: against directories of the snippet's path relative to `AGENTS_MD_STORAGE/snippets`, **without the file name**.
  Position and order of directories don't matter. An element with `/` is split: `"node_js/typescript"` = two elements.

  `"dir": ["node_js", "typescript"]`:

  | snippet                              | has               | score |
  | ------------------------------------ | ----------------- | ----- |
  | `project/node_js/typescript/file.md` | both              | `100` |
  | `typescript/file.md`                 | only `typescript` | `50`  |
  | `css/file.md`, `file.md`             | none              | `0`   |

### Score

Scores of the given criteria are joined into one `score` `0`-`100`: **weighted average, the weight halves with every
position**.

1. order of criteria: the ones listed in `priority` first (in that order), then the rest in the default order
   `description`, `path`, `tags`, `dir`, `body`
2. from that order only the given criteria are taken. With `n` of them weights are `2^(n-1)`, ..., `4`, `2`, `1`
3. `score = sum(score of criterion * weight) / sum(weights)`

Why this way: fuzzy criteria give any number, counting ones give steps (`0`, `50`, `100`), so plain sorting
"by the first, then by the second" doesn't work - fuzzy scores are almost never equal and the second criterion
would never be used. With halving weights the first criterion weighs more than all the next ones together
(`4 > 2 + 1`): a full difference in it can't be overturned by the rest, but a small difference can. So `priority`
really decides, and lower criteria still order what is close.

Example: `{"tags": ["css"], "dir": ["typescript"]}` - default order, `tags` weight `2`, `dir` weight `1`:

| snippet                  | tags  | dir   | score                      |
| ------------------------ | ----- | ----- | -------------------------- |
| `css/nesting.md`         | `100` | `0`   | `(100*2 + 0*1) / 3` = `67` |
| `typescript/tsconfig.md` | `0`   | `100` | `(0*2 + 100*1) / 3` = `33` |

With `"priority": ["dir"]` weights swap and the order of the result is reversed (`33` and `67`).

### Answer of search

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
  "tags": ["config", "css", "node", "typescript"],
  "errors": []
}
```

| field                    | meaning                                                                      |
| ------------------------ | ---------------------------------------------------------------------------- |
| `list`                   | **all** snippets, the best first. The same `score`: by `snippet`             |
| `snippet`                | path relative to `AGENTS_MD_STORAGE/snippets`                                |
| `score`                  | integer `0`-`100`, rounded. `null` when the query has no criteria            |
| `scores`                 | score of every criterion, rounded. `null` = criterion not given in the query |
| `projects`               | in how many projects the snippet is used (see below), `0` when in none       |
| `description`, `created` | from the metadata, `null` when missing                                       |
| `tags` (of a snippet)    | its tags: lowercase, distinct, in the order of the file. `[]` when none      |
| `tags` (top level)       | all tags of all snippets (not only of the found ones), see "Tags"            |

- the search **only orders, it never limits**: snippets with `score` `0` are in the list too, after the matching ones.
  Who shows the list marks rows with a score above `0` as found (the UI: green). `"list": []` only for an empty library.
- query without any criterion (`{}`, or only empty values): **all** snippets, `"score": null`, sorted by `snippet` -
  the way to list the whole library
- `projects`: number of projects (valid json files, see "Projects") which list the snippet in `snippets` of at least
  one of their md files - two md files of one project count once. Only from json files **kept in memory**
  (`Projects::snippet_usage()` of `src/projects.rs`), nothing is read from the disk, md files are not checked (is
  the body really there: "Snippets in sync"). Only information: not a criterion, the query can't ask about it

## Search of projects

```bash
echo '{"cmd":"projects_search","query":{"name":"play app","snippets":"grug"}}' | /bin/bash request.sh | jq
```

cmd `projects_search` (`src/projects_search.rs`): ranks all projects (see "Projects") against a query. It works only
on json files of projects **kept in memory** - nothing is read from the disk (also md files are not touched), so it
is cheap enough to run on every key typed. That is why the search lives here and not in express: the list is
already here and already follows the disk.

```json
{
  "name": "play app",
  "project_dir": "special web",
  "md_files": "claude",
  "snippets": "grug",
  "priority": ["snippets", "name"]
}
```

Every key is optional. Four criteria, **all fuzzy** (strings), each gives every project its own score `0`-`100`:

| key           | compared with                                                           |
| ------------- | ----------------------------------------------------------------------- |
| `name`        | name of the project (json file without `.json`)                         |
| `project_dir` | `project_dir` of the json file                                          |
| `md_files`    | paths of all `md_files[].md_file` of the project                        |
| `snippets`    | paths of all snippets listed in `md_files[].snippets` (of all md files) |

- `snippets_list` (optional, array of strings): **exact** paths of snippets, not fuzzy. Not a criterion of its own
  (not allowed in `priority`), it is the exact half of the criterion `snippets`: its score = percent of the given
  paths which the project lists in `snippets` of any of its md files (2 of 3 -> `66.67`). Given together with the
  text `snippets`: the score of `snippets` is the average of the two. `[]` / `null` = not given

- fuzzy exactly as in "Fuzzy: `description`, `body`" of "Search" (the same code): word by word, parts of words and
  typos are found. Paths are split into words like any text: `context/grug.md` = `context`, `grug`, `md`;
  `github.com:stopsopa__play-app.git` = `github`, `com`, `stopsopa__play`, `app`, `git` (`_` doesn't separate words,
  `stopsopa` and `play` are found as parts of `stopsopa__play`)
- final `score`: as in "Score" - weighted average, the weight halves with every position. Order: `priority` first,
  then the rest in the default order `name`, `project_dir`, `md_files`, `snippets`. Only given criteria count
  (`""`, only whitespace, `null`, key not present = not given)
- wrong query (not an object, unknown key, value which is not a string, unknown or repeated element of `priority`):
  `400`, all problems in one message (each starts with `projects search query:`, joined with `; `)
- `500` when `AGENTS_MD_STORAGE/projects` was not set when the process started

Answer:

```json
{
  "list": [
    {
      "name": "github.com:stopsopa__play-app.git",
      "score": 67,
      "scores": { "name": 100, "project_dir": null, "md_files": 0, "snippets": null },
      "project_dir": "STOPSOPA__play-app/STOPSOPA__play-app",
      "md_files": [{ "md_file": "AGENTS.md", "snippets": ["context/grug.md"] }],
      "error": null
    }
  ],
  "tags": [],
  "errors": []
}
```

- `list`: **all** projects, the best first, the same `score`: by `name`. The search only orders, never limits
  (projects with score `0` after the found ones). Query without any criterion: `"score": null`, sorted by `name`
- `scores`: score of every criterion, `null` = criterion not given in the query
- `project_dir`, `md_files`: content of the json file as it is in memory
- project with an invalid json file: in the list too, `"project_dir": null`, `"md_files": []`, reason in `error` -
  only its `name` can be found

## Dirs

```bash
echo '{"cmd":"dirs","query":"no"}' | /bin/bash request.sh | jq
```

Directories of the library which match a typed phrase - suggestions for the field "dir" of the search in the UI.

```json
{
  "list": ["fild/no/directory/", "node_js/", "node_js/test/", "abc/banano/"],
  "tags": ["config", "css", "node", "typescript"],
  "errors": []
}
```

- directories: every directory on the path of every valid snippet (`a/b/c.md` gives `a/` and `a/b/`), distinct,
  relative to the snippets directory, each ends with `/`. Directory without a valid snippet anywhere below it
  is not listed.
- kept: directories which contain the phrase anywhere in the path, case ignored. `/` around the phrase is ignored,
  inside it is fine (`node_js/te` finds `node_js/test/`). Empty phrase: all directories, sorted by path.
- order:
  1. directories where **a whole segment is the phrase** (`no` in `fild/no/directory/`), the more to the left
     that segment is the better
  2. the rest: the more to the left the phrase is found in the path the better (`node_js/` before `abc/banano/`)
  3. the same position: by path
- nothing matches: `"list": []`

## Tags

Tags of a snippet live in its metadata section, in one line:

```
---
description: Some description of this snippet
created: 2025-06-10 12:50:40
tags: node, typescript
---
```

- trimmed, lowercased, empty elements ignored, repeated ones taken once
  (`tags: Node, typescript,, node` -> `node`, `typescript`)
- key `tag` is read the same way as `tags`
- the metadata section is yaml (see "Metadata section of a snippet"), so all three give the same tags:

  ```
  tags: ts, node.js
  ```

  ```
  tags: [ts, "node.js"]
  ```

  ```
  tags:
    - ts
    - node.js
  ```

  A sequence (block or flow) gives its elements, a string is split by `,`.

- the line is optional: snippet without it has no tags
- a tag written in the one line form can't contain `,` (separator) - anything else is allowed, also spaces inside
  (`type stripping`)

**Every answer has `"tags"`** at its top level: tags of **all valid snippets of the library**, distinct,
sorted alphabetically - also answers of `create` / `update` / `delete` (already with the change they made) and
answers with `error`. It costs nothing (it comes from the state in memory) and whoever talks to matcher always has
the current list to choose from, without asking for it.

To get only that list: `{"cmd":"tags"}`

```json
{ "tags": ["config", "css", "node", "typescript"], "errors": [] }
```

Empty library: `{"tags":[],"errors":[]}`.

## Metadata section of a snippet

Every snippet file has to start with a metadata section, then the **body** follows.
Only the body is searched for in the md file.

```
---
description: Some description of this snippet
created: 2025-06-10 12:50:40
---

Rest of the snippet: the body, the actual text we look for in the md file
```

or without the leading `---`:

```
description: Some description of this snippet
created: 2025-06-10 12:50:40
---

Rest of the snippet: the body, the actual text we look for in the md file
```

Rules:

- **separator** = a line with only dashes, 3 or more (`---`, `-----`). Whitespace around the dashes is ignored.
  Two dashes (`--`) or dashes with any other character (`--- x`) are not a separator.
- the leading separator is optional. It is the leading one only when there is nothing except whitespace before it.
- then the metadata: some text is required (at least one not empty line)
- the first separator after that text ends the metadata section
- everything after it is the body. Next separators are part of the body (e.g. horizontal rule of markdown).
- for matching the metadata is cut off (together with the separators). But it has to be there.
- **the metadata is yaml** (front matter) and is parsed as regular yaml (YAML 1.2, crate `yaml-rust2`).
  From its top level mapping are read: `tags` (or `tag`, see "Tags"), `description` (or `descripton`) and `created`.
  Other keys are ignored (`update` keeps them). Scalars are taken as text (`description: 2025` is the text `2025`).
- metadata which is valid yaml but not a mapping (just some text) is fine: nothing is read from it
- **invalid yaml makes the snippet invalid** (see "Errors"). Typical case: `: ` inside of a not quoted value -
  `description: Rule: use css` has to be `description: "Rule: use css"`
- empty lines at the beginning and at the end of the body are ignored
- windows line endings are fine

Snippet which breaks these rules is invalid: skipped and reported, see "Errors".

WARNING: the form without the leading `---` is read by markdown formatters (prettier) as a header underlined
with `---` and gets rewritten. In files kept in git prefer the form with the leading `---` (front matter).
Matcher itself always writes that form.

## Implementation

Rust, the standard library + three dependencies: `yaml-rust2` (parser of the metadata section; without its default
`encoding` feature), `notify` (filesystem watcher) and `serde_json` (json: parsing, escaping of strings, formatted
json files of projects; feature `preserve_order` - keys of an object in the order of the text).
Responses are still one line built with `format!()` (fixed order of keys), only their values go through `serde_json`. A few functions of libc are called directly instead of
adding crates for them: `flock`, `signal`, `localtime_r`. Unix only (macOS, Linux).

| file                     | what it is                                                                                          |
| ------------------------ | --------------------------------------------------------------------------------------------------- |
| `src/main.rs`            | entry: env vars, `log()`                                                                            |
| `src/server.rs`          | the process: lock, socket, one thread per connection, protocol, subscribers, idle stop, signals     |
| `src/handler.rs`         | `cmd` of a request -> module which executes it. Adds `tags` + `errors` (or `error` + `status`)      |
| `src/matching.rs`        | `match`: exact check, Sellers on lines                                                              |
| `src/projects.rs`        | json files of projects in memory, cmd `projects` (md files in sync with their `snippets`)           |
| `src/projects_search.rs` | `projects_search`: fuzzy ranking of projects kept in memory (scoring shared with `search.rs`)       |
| `src/search.rs`          | `search`: query, scores, ranking                                                                    |
| `src/dirs.rs`            | `dirs`: directories of the library matching a phrase                                                |
| `src/crud.rs`            | `get` / `create` / `update` / `delete`: validation of `file`, writes, refresh of the state          |
| `src/state.rs`           | all snippets in memory + methods which bring it in sync with the disk (see "State in memory")       |
| `src/snippet.rs`         | one file <-> `Snippet`: metadata section, yaml, tags, words for search; writing of a snippet file   |
| `src/watcher.rs`         | filesystem events -> `state.sync_path()`                                                            |
| `src/json.rs`            | json: `serde_json` + helpers (`Json` = `serde_json::Value`, `string()`, `pretty()`, `kind()`)       |
| `src/clock.rs`           | local time (`created`, lines of the log)                                                            |
| `request.sh`             | `xx request` - json on stdin -> matcher (started when needed) -> one line of json on stdout         |
| `compile.sh`             | `xx compile` - cargo build, binary in `target/release/matcher` (gitignored)                         |
| `path.sh`                | `xx path` - prints path to the binary relative to pwd (no new line), compiles silently when missing |
| `test.sh`                | `xx test` - compiles and runs all tests from `tests/`                                               |
| `tests/NNN/`             | `test.sh` + `EXPLANATION.md` + fixed files; `out.*` are generated and gitignored                    |
| `bash/test.sh`           | testing library, copy from the `bash-tests` skill                                                   |
| `xx.ts`                  | commands above for `xx`                                                                             |

Outside of this directory: `bash/socket/socket_on_demand/onDemandSocket.sh` (generic shell client, used by
`request.sh`) and `onDemandSocket.ts` next to it (node client, used by express).

### Threads

```
main thread      accept loop: every connection gets its own thread
connection       reads one line -> request (answer, close) or subscribe (stays open)
timer            every 100 ms: signal received? idle for AGENTS_MD_MATCHER_KEEP_ALIVE_SEC? "stop" requested? -> stop sequence
watcher          waits for filesystem events -> updates the state
(notify)         internal thread of the crate, feeds the watcher thread through a channel
```

Shared between them (`Shared` in `server.rs`): the state behind one mutex (requests are executed one at a time,
the watcher waits for the same mutex - so nobody ever sees a half updated state), list of subscribers,
moment of the last incoming message.

### Data flow

Start:

```
main.rs: env vars ok?
  -> server.rs: flock(AGENTS_MD_MATCHER_LOCK) taken -> exit 0
              remove stale socket, bind       (clients which connect now wait in the backlog)
              state.sync_all()                walk AGENTS_MD_STORAGE/snippets, snippet::load() every *.md
              watcher::start()
              timer thread, accept loop
```

Request:

```
client: {"type":"request","data":{"cmd":"update",...}}
  -> server.rs connection(): restart idle countdown, parse json            invalid -> {"ok":false,...}
  -> lock state
  -> handler.rs handle() -> dispatch() by "cmd"
       match   -> matching.rs  reads the md file, compares with snippets of the state
       search  -> search.rs    ranks snippets of the state
       tags    -> nothing to do
       get / create / update / delete -> crud.rs
                               validate -> write / remove files -> state.refresh_file()
       sync    -> state.sync_all()
  -> handler.rs: answer + "tags" + "errors" from the state as it is now  (or "error" + "status")
  -> unlock state
  -> server.rs: {"ok":true,"data":<answer>}\n, close the connection
  -> state changed? -> {"event":"changed",...} to subscribers
```

Change on the disk made by somebody else:

```
editor / git / mv / rm
  -> notify (FSEvents / inotify) -> watcher.rs: collect events for 50 ms, distinct paths
  -> lock state
  -> state.sync_path(path) for every path:
       directory now -> sync_dir()      *.md file now -> refresh_file()      nothing there -> remove()
  -> unlock state
  -> state changed? -> log, {"event":"changed",...} to subscribers
```

Stop (idle for `AGENTS_MD_MATCHER_KEEP_ALIVE_SEC`, or `stop`):

```
timer thread: remove the socket file (only when it is still ours) + release the lock
              -> new clients get "no such file" and start a new instance, which can start at once
           -> 200 ms: connections made just before are still accepted and answered
           -> close subscribers, wait for requests in progress, exit 0
```

## Tests

```bash
xx test
/bin/bash pages/ai/xx/agents_md/matcher/test.sh

# one test, with the existing binary
/bin/bash pages/ai/xx/agents_md/matcher/tests/008/test.sh
```

Tests talk to matcher the same way a user does: `request.sh`. Every `tests/NNN` has its own library and its own
process (socket `tests/NNN/out.sock`, lock `out.sock.lock`, log `out.sock.log` left for inspection - all three
set with the `AGENTS_MD_MATCHER_*` variables, so values from `.env` exported in the shell don't leak into tests,
`AGENTS_MD_MATCHER_KEEP_ALIVE_SEC=3`).
`nc` is needed.

| test  | what                                                                                          |
| ----- | --------------------------------------------------------------------------------------------- |
| `001` | `match`: exact matches, form of the answer, `snippets`                                        |
| `002` | `match`: similarity of not exact matches, `min_similarity`                                    |
| `004` | invalid snippets in `errors`, wrong requests (`error` + `status`), broken json                |
| `005` | metadata section: valid and invalid forms                                                     |
| `006` | `search`                                                                                      |
| `007` | tags, yaml forms, invalid yaml                                                                |
| `008` | `create` / `get` / `update` (move, projects follow) / `delete`: files and state in sync       |
| `009` | watcher (files changed by hand), lifecycle (one instance, `stop`, start on demand, idle stop) |
| `010` | `projects_search`                                                                             |
| `013` | `project_delete` / `project_restore`: json file kept, memory, refused while text is left      |

## Decisions (confirmed)

- matcher is a process behind a unix socket started on demand (`onDemandSocket`), no command line modes
- all snippets are kept in memory, loaded once on start, kept in sync by own writes + filesystem watcher (`notify`)
- matcher is the only one who writes snippets (`create`, `update`, `delete`), express only forwards
- every answer has `tags` and `errors`
- invalid snippets don't stop anything: skipped, listed in `errors` of every answer and in the log
- wrong request is an answer with `error` + `status`, `ok: false` only for problems of the protocol
- name of the number: `similarity`
- positions are lines (1-based, inclusive), not character offsets
- `similarity` is an integer, so "almost exact" is `99`
- below `min_similarity` positions are `null`, but the real `similarity` is still returned
- `min_similarity`: default `50`
- search: one `score` = weighted average of criteria, weight halves with every position of `priority`
  (default order: `description`, `tags`, `dir`, `body`)
- search: `description` / `body` are fuzzy (word by word), `tags` / `dir` are counting
- search: snippets with score `0` are dropped, query without criteria lists everything
- tags: `tags` in the metadata (yaml sequence or one line `tags: a, b`), always lowercase
- metadata section is parsed as regular yaml
