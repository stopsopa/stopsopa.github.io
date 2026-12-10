# agents_md endpoints

Endpoints of the local dev server (`server.ts`) for the snippet matcher
(`../matcher/MATCHER.md`). They exist only on the dev server, not on GitHub Pages.

## How it is wired

- `index.ts` - `express.Router({ caseSensitive: true, strict: true })` with all agents_md routes
- `matcher.ts` - handler of `/matcher`
- `snippet/index.ts` - router of `/snippet` (CRUD), one module per http verb next to it:
  `snippet/get.ts`, `snippet/post.ts`, `snippet/put.ts`, `snippet/delete.ts`,
  and `snippet/search.ts` (`/snippet/search`), `snippet/tags.ts` (`/snippet/tags`),
  `snippet/paths.ts` (`/snippet/paths`)
- `lib/` - directory for libraries of this express setup: shared modules used by handlers
  (not handlers, not routes - those live next to `index.ts`). New shared logic goes there.
  - `lib/snippetCodec.ts` - snippet file <-> `{ meta, body }`: `decodeSnippet()` (used by both handlers)
    and `encodeSnippet()`
  - `lib/snippetFile.ts` - shared by `snippet/*.ts`: validation of `file` and of `{ meta, body }` payload,
    `loadSnippet()` (response form), `HttpError` + `sendError()`
  - `lib/matcherCli.ts` - `runMatcher()`: calls the matcher binary directly (list of snippets on stdin, query through
    `sub()` of `/lib/cli.ts` - equivalent of bash `<(...)`), used by `/snippet/search` and `/snippet/tags`
  - `lib/snippetsDir.ts` - `getSnippetsDir()`: reads and validates env var `AGENTS_MD_SNIPPETS_DIR`
- `server.ts` (project root) mounts the router with one line:

  ```ts
  app.use("/agents_md", agentsMdRouter);
  ```

  so every route of `index.ts` is available under `/agents_md/...`.
  server.ts runs the `.ts` files directly (node native type stripping), no build needed - just restart the server
  after changing them.

- UI: `../ui/index.html` + `../ui/agents_md.entry.tsx` (bundled to `/dist/agents_md.entry.bundle.js` + `.css`),
  open `/pages/ai/xx/agents_md/ui/index.html` on the dev server.

## Env var AGENTS_MD_SNIPPETS_DIR

Directory with snippets used by **all** endpoints (usually `pages/ai/xx/agents_md/snippets`, but can be any directory).

- absolute path, has to exist and be a directory
- read on every request: when missing / wrong every endpoint returns `500` with the reason in `error`
  (server still starts)
- passed to `matcher.sh` -> `find_snippets.sh` + matcher binary through inherited env of the server process
- every path of a snippet returned by endpoints (`/matcher` `list[].snippet`, `/snippet` `meta.relative_path`)
  is relative to this directory (symlinks resolved), and that is the form `/snippet` takes in `file`

## Tags: `tags` in every response which reads all snippets

Snippets can have tags (`tags` in the metadata section, which is yaml: a sequence or one line `tags: a, b`,
see `../matcher/MATCHER.md` "Tags"). `POST` / `PUT /agents_md/snippet` always write the one line form.

The matcher binary parses the metadata section as regular yaml and fails the whole run (`500` of `/matcher`,
`/snippet/search`, `/snippet/tags`, parser's message in `error`) when any snippet has invalid yaml there.
`POST` / `PUT` write values quoted when needed (`description: "Rule: use css"`), so snippets saved through the api
are always valid. `GET /agents_md/snippet` reads the metadata with its own simple reader (`lib/snippetCodec.ts`,
no yaml library in node here): `key: value` lines, quoted values, `- item` lists and `[a, b]` of tags -
enough for what the api writes and for typical hand written front matter, not the whole yaml.
The matcher binary reads all snippets on every run, so on every run it also prints the list of **all tags of all
snippets** (distinct, sorted, lowercase). Endpoints pass it through as top level `tags`:

| endpoint                         | `tags` in the response |
| -------------------------------- | ---------------------- |
| `GET/POST /agents_md/matcher`    | yes                    |
| `POST /agents_md/snippet/search` | yes                    |
| `GET /agents_md/snippet/tags`    | yes (only that)        |

UI should replace its list of tags (to choose from) with `tags` of every such response - it is always the full,
current list, so it stays in sync without extra requests. After create / update / delete of a snippet
(these don't run the binary) call `GET /agents_md/snippet/tags`.

## POST /agents_md/matcher (also GET)

Runs matcher for all snippets from `AGENTS_MD_SNIPPETS_DIR` against one md file.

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

### What happens

1. `file` is validated - on error `400`, `AGENTS_MD_SNIPPETS_DIR` is validated - on error `500`
2. `/bin/bash ../matcher.sh <file>` is executed (cwd: `pages/ai/xx/agents_md`):
   - `find_snippets.sh` lists `${AGENTS_MD_SNIPPETS_DIR}/**/*.md` (subdirectories are just groups)
   - the list is piped to `matcher/target/release/matcher <file>` (has to be compiled: `xx compile` in `../matcher`),
     matcher normalises every path to the path relative to `AGENTS_MD_SNIPPETS_DIR`
3. json printed by matcher is parsed
4. for every element of `list` the metadata section of the snippet is read and `description`, `created`
   and `tags` (tags of that snippet) are added (`descripton` typo in metadata is accepted as `description`)
5. `md_content` - content of the md file - is added
6. non zero exit code of matcher.sh (or any other exception) - `500` with stderr in `error`

### Response 200

All fields of matcher (see `../matcher/MATCHER.md` "Output", also top level `tags`) + `description`, `created`,
`tags` of every snippet, `md_content`:

```json
{
  "md_file": "/abs/path/to/AGENTS.md",
  "list": [
    {
      "snippet": "node_js/typestripping.md",
      "similarity": 100,
      "similarity_start": 120,
      "similarity_end": 152,
      "md_section_start": 118,
      "md_section_end": 152,
      "description": "Some description of this snippet",
      "created": "2025-06-10 12:50:40",
      "tags": ["node", "typescript"]
    },
    {
      "snippet": "esbuild/esbuild.md",
      "similarity": 12,
      "similarity_start": null,
      "similarity_end": null,
      "md_section_start": null,
      "md_section_end": null,
      "description": "...",
      "created": "...",
      "tags": []
    }
  ],
  "tags": ["esbuild", "node", "typescript"],
  "md_content": "# Language\n\nSpeak English\n..."
}
```

- `snippet` - path relative to `AGENTS_MD_SNIPPETS_DIR` (normalised by matcher),
  ready to be passed as `file` to `/agents_md/snippet`
- `similarity_start` = `null` - snippet not found in the md file
- line numbers are 1-based, inclusive - they index lines of `md_content`
- `description` / `created` - `null` when missing in the metadata
- `list[].tags` - tags of that snippet (`[]` when none), top level `tags` - all tags of all snippets

### Errors

```json
{ "error": "message" }
```

| status | when                                                                              |
| ------ | --------------------------------------------------------------------------------- |
| `400`  | `file` missing, not absolute, not `.md`, doesn't exist / not a file               |
| `500`  | matcher.sh failed (binary not compiled, invalid snippet, ...) - stderr in `error` |
| `500`  | `AGENTS_MD_SNIPPETS_DIR` not set, not absolute, not a directory                   |

## Snippet CRUD: /agents_md/snippet

| verb     | action | module              | success |
| -------- | ------ | ------------------- | ------- |
| `GET`    | read   | `snippet/get.ts`    | `200`   |
| `POST`   | create | `snippet/post.ts`   | `201`   |
| `PUT`    | update | `snippet/put.ts`    | `200`   |
| `DELETE` | delete | `snippet/delete.ts` | `200`   |

Next to them: `POST /agents_md/snippet/search` (`snippet/search.ts`), `GET /agents_md/snippet/tags`
(`snippet/tags.ts`) and `GET /agents_md/snippet/paths` (`snippet/paths.ts`) - sections at the end of this document.

All of them take `file` - path of the snippet relative to `AGENTS_MD_SNIPPETS_DIR` (rules in the GET section below).
`POST` no longer reads a snippet - it creates one.

## GET /agents_md/snippet

Returns one snippet from `AGENTS_MD_SNIPPETS_DIR`, parsed into metadata and body.

```bash
curl "http://localhost:${NODE_API_PORT}/agents_md/snippet?file=typescript/tsconfig.md" | jq
```

Parameter `file` (query; old name `path` is still accepted by GET) - path relative to `AGENTS_MD_SNIPPETS_DIR`:

- required, has to end with `.md`
- only characters `A-Z a-z 0-9 _ - . /` (no `\`, `%`, spaces, ...)
- not absolute, no empty, `.` or `..` segments (`a//b.md`, `./a.md`, `a/../b.md` are rejected)
- resolved path and its realpath (symlinks resolved) have to stay inside `AGENTS_MD_SNIPPETS_DIR`
- has to exist and be a file

So nothing outside of `AGENTS_MD_SNIPPETS_DIR` can be read / written / deleted with these endpoints.

### Response 200

```json
{
  "meta": {
    "description": "Some description of this snippet",
    "created": "2025-06-10 12:50:40",
    "tags": ["typescript", "config"],
    "relative_path": "typescript/tsconfig.md"
  },
  "body": "..."
}
```

- metadata section is parsed with the same rules as in matcher (`../matcher/MATCHER.md`
  "Metadata section of a snippet"), see `lib/snippetCodec.ts`
- `meta.description` / `meta.created` - `null` when missing (`descripton` typo is accepted as `description`)
- `meta.tags` - tags of the snippet: lowercase, distinct, `[]` when the snippet has none (`tag` key is read too)
- `meta.relative_path` - path relative to `AGENTS_MD_SNIPPETS_DIR`, symlinks resolved
  (the same form as `snippet` in `/matcher` response)
- `body` - everything after the metadata section, without empty lines at the beginning and at the end

### Errors

```json
{ "error": "message" }
```

| status | when                                                                       |
| ------ | -------------------------------------------------------------------------- |
| `400`  | `file` missing, not `.md`, not allowed characters/segments, points outside |
| `404`  | file doesn't exist / not a file                                            |
| `422`  | snippet has no valid metadata section                                      |
| `500`  | `AGENTS_MD_SNIPPETS_DIR` not set / wrong, any other exception              |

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

Response `201` - the same form as GET (snippet read back from the disk).

| status | when                                                                                       |
| ------ | ------------------------------------------------------------------------------------------ |
| `400`  | wrong `file`, `meta.description`, `meta.tags` or `body`, parent segment is not a directory |
| `409`  | `file` already exists                                                                      |
| `500`  | `AGENTS_MD_SNIPPETS_DIR` not set / wrong, any other exception                              |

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

  ```bash
  curl -X PUT "http://localhost:${NODE_API_PORT}/agents_md/snippet" \
    -H "Content-Type: application/json" \
    -d '{"file": "directory/another/file.md", "new_file": "other/place.md", "meta": {"description": "New description"}, "body": "new content"}' | jq
  ```

Response `200` - the same form as GET.

| status | when                                                                |
| ------ | ------------------------------------------------------------------- |
| `400`  | wrong `file`, `new_file`, `meta.description`, `meta.tags` or `body` |
| `404`  | file doesn't exist / not a file                                     |
| `409`  | `new_file` already exists                                           |
| `500`  | `AGENTS_MD_SNIPPETS_DIR` not set / wrong, any other exception       |

## DELETE /agents_md/snippet

Removes one snippet. Parent directories left empty are removed too (never `AGENTS_MD_SNIPPETS_DIR` itself).

```bash
curl -X DELETE "http://localhost:${NODE_API_PORT}/agents_md/snippet?file=directory/another/file.md" | jq

# the same with json body
curl -X DELETE "http://localhost:${NODE_API_PORT}/agents_md/snippet" \
  -H "Content-Type: application/json" \
  -d '{"file": "directory/another/file.md"}' | jq
```

Response `200`:

```json
{ "deleted": "directory/another/file.md" }
```

| status | when                                                          |
| ------ | ------------------------------------------------------------- |
| `400`  | wrong `file`                                                  |
| `404`  | file doesn't exist / not a file                               |
| `500`  | `AGENTS_MD_SNIPPETS_DIR` not set / wrong, any other exception |

## POST /agents_md/snippet/search

Ranks snippets from `AGENTS_MD_SNIPPETS_DIR` against a query: fuzzy by `description` and `body`, counting by `tags`
and `dir`, with `priority` deciding which of them matters more.

```bash
curl -X POST "http://localhost:${NODE_API_PORT}/agents_md/snippet/search" \
  -H "Content-Type: application/json" \
  -d '{"description": "type stripping", "tags": ["node", "typescript"], "dir": ["node_js"], "priority": ["tags"]}' | jq
```

**The search itself is done by the matcher binary**, the endpoint only passes the query and returns the answer.
Everything about how it searches is documented in `../matcher/MATCHER.md` "Search": fuzzy and counting rules,
how `priority` builds the final `score`, format of the output. The endpoint calls it this way:

```bash
find "${AGENTS_MD_SNIPPETS_DIR}" -type f -name '*.md' | "${MATCHER}" --search <(echo "${JSON_BODY_OF_THE_REQUEST}")
```

done from node without a shell (`lib/matcherCli.ts`): the list comes from `../find_snippets.sh`, goes to stdin of the
binary (`stdin` option of `/lib/cli.ts`), the query is given with `sub()` of `/lib/cli.ts` (equivalent of `<(...)`).
The binary has to be compiled: `xx compile` in `../matcher`.

Json body, every key optional:

| key           | type     | searched in                                                   | how      |
| ------------- | -------- | ------------------------------------------------------------- | -------- |
| `description` | string   | `description` of the metadata                                 | fuzzy    |
| `body`        | string   | body of the snippet                                           | fuzzy    |
| `tags`        | string[] | tags of the snippet                                           | counting |
| `dir`         | string[] | directories of the snippet path (`["node_js", "typescript"]`) | counting |
| `priority`    | string[] | names of the keys above: the first is the most important      | -        |

In short (details in MATCHER.md):

- every given key scores every snippet `0`-`100`; empty value (`""`, `[]`, `null`) = key not given
- fuzzy: word by word, typos and parts of words are found (`typscript`, `types` find `typescript`)
- counting: how many of the given elements the snippet has. `dir: ["node_js", "typescript"]` gives
  `project/node_js/typescript/file.md` `100` and `typescript/file.md` `50`
- final `score`: weighted average, weight halves with every position. Order: `priority` first, then the rest in the
  default order `description`, `tags`, `dir`, `body`. So the first key of `priority` weighs more than all the others
  together, the rest orders what is close. To change what matters send a different `priority` - no need to list
  all keys, and keys not given in the query are skipped.
- snippets with score `0` are not returned. No key given at all (`{}`): all snippets, `score: null`, sorted by path -
  the way to list the whole library.

### Response 200

Output of the binary as it is:

```json
{
  "list": [
    {
      "snippet": "project/node_js/typescript/strip.md",
      "score": 100,
      "scores": { "description": null, "body": null, "tags": 100, "dir": 100 },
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
- top level `tags` - all tags of all snippets (not only of the found ones), see "Tags" above

### Errors

| status | when                                                                                                    |
| ------ | ------------------------------------------------------------------------------------------------------- |
| `400`  | body is not a json object, unknown key, wrong type of a value, unknown / repeated element of `priority` |
| `500`  | binary not compiled or failed (invalid snippet in the library, ...) - its stderr in `error`             |
| `500`  | `AGENTS_MD_SNIPPETS_DIR` not set / wrong, any other exception                                           |

## GET /agents_md/snippet/tags

All tags used in snippets from `AGENTS_MD_SNIPPETS_DIR`: distinct, sorted, lowercase.

```bash
curl "http://localhost:${NODE_API_PORT}/agents_md/snippet/tags" | jq
```

```json
{ "tags": ["config", "css", "node", "typescript"] }
```

Done by the matcher binary (`../matcher/MATCHER.md` "Tags"), called from `lib/matcherCli.ts`:

```bash
find "${AGENTS_MD_SNIPPETS_DIR}" -type f -name '*.md' | "${MATCHER}" --tags
```

The same list comes with every `/matcher` and `/snippet/search` response (see "Tags" above), so this endpoint is
needed only when neither was just called - typically after create / update / delete of a snippet.

| status | when                                                                                        |
| ------ | ------------------------------------------------------------------------------------------- |
| `500`  | binary not compiled or failed (invalid snippet in the library, ...) - its stderr in `error` |
| `500`  | `AGENTS_MD_SNIPPETS_DIR` not set / wrong, any other exception                               |

## GET /agents_md/snippet/paths

Suggestions for `file` of a new snippet: what already exists in `AGENTS_MD_SNIPPETS_DIR` under the path typed so far -
directories to continue with and files (existing snippets, so names which are taken).
Used by the field "file" of the "New snippet" form in the UI.

```bash
curl "http://localhost:${NODE_API_PORT}/agents_md/snippet/paths?q=node_js/ty" | jq
```

Done in node only (`fs.readdir`), the matcher binary is not involved.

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

- `path` - relative to `AGENTS_MD_SNIPPETS_DIR`, directory ends with `/` (ready to type the next segment and to be
  sent as `q` again)
- directories first, then files, both sorted by name. At most 50 elements.
- directory from `q` doesn't exist (the user is typing a new one), nothing matches: `"list": []` - not an error
- names with characters not allowed in `file` and symlinks pointing outside of the snippets directory are skipped

### Errors

| status | when                                                                        |
| ------ | --------------------------------------------------------------------------- |
| `400`  | `q` has not allowed characters, is absolute, has `.` / `..` / empty segment |
| `500`  | `AGENTS_MD_SNIPPETS_DIR` not set / wrong, any other exception               |
