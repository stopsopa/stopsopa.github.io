# agents_md endpoints

Endpoints of the local dev server (`server.ts`) for the snippet matcher
(`../matcher/MATCHER.md`). They exist only on the dev server, not on GitHub Pages.

## How it is wired

- `index.ts` - `express.Router({ caseSensitive: true, strict: true })` with all agents_md routes
- `matcher.ts` - handler of `/matcher`
- `snippet/index.ts` - router of `/snippet` (CRUD), one module per http verb next to it:
  `snippet/get.ts`, `snippet/post.ts`, `snippet/put.ts`, `snippet/delete.ts`
- `lib/` - directory for libraries of this express setup: shared modules used by handlers
  (not handlers, not routes - those live next to `index.ts`). New shared logic goes there.
  - `lib/snippetCodec.ts` - snippet file <-> `{ meta, body }`: `decodeSnippet()` (used by both handlers)
    and `encodeSnippet()`
  - `lib/snippetFile.ts` - shared by `snippet/*.ts`: validation of `file` and of `{ meta, body }` payload,
    `loadSnippet()` (response form), `HttpError` + `sendError()`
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
4. for every element of `list` the metadata section of the snippet is read and `description` and `created`
   are added (`descripton` typo in metadata is accepted as `description`)
5. `md_content` - content of the md file - is added
6. non zero exit code of matcher.sh (or any other exception) - `500` with stderr in `error`

### Response 200

All fields of matcher (see `../matcher/MATCHER.md` "Output") + `description`, `created`, `md_content`:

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
      "created": "2025-06-10 12:50:40"
    },
    {
      "snippet": "esbuild/esbuild.md",
      "similarity": 12,
      "similarity_start": null,
      "similarity_end": null,
      "md_section_start": null,
      "md_section_end": null,
      "description": "...",
      "created": "..."
    }
  ],
  "md_content": "# Language\n\nSpeak English\n..."
}
```

- `snippet` - path relative to `AGENTS_MD_SNIPPETS_DIR` (normalised by matcher),
  ready to be passed as `file` to `/agents_md/snippet`
- `similarity_start` = `null` - snippet not found in the md file
- line numbers are 1-based, inclusive - they index lines of `md_content`
- `description` / `created` - `null` when missing in the metadata

### Errors

```json
{ "error": "message" }
```

| status | when                                                                                 |
| ------ | ------------------------------------------------------------------------------------ |
| `400`  | `file` missing, not absolute, not `.md`, doesn't exist / not a file                  |
| `500`  | matcher.sh failed (binary not compiled, invalid snippet, ...) - stderr in `error`    |
| `500`  | `AGENTS_MD_SNIPPETS_DIR` not set, not absolute, not a directory                      |

## Snippet CRUD: /agents_md/snippet

| verb     | action | module              | success |
| -------- | ------ | ------------------- | ------- |
| `GET`    | read   | `snippet/get.ts`    | `200`   |
| `POST`   | create | `snippet/post.ts`   | `201`   |
| `PUT`    | update | `snippet/put.ts`    | `200`   |
| `DELETE` | delete | `snippet/delete.ts` | `200`   |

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
    "relative_path": "typescript/tsconfig.md"
  },
  "body": "..."
}
```

- metadata section is parsed with the same rules as in matcher (`../matcher/MATCHER.md`
  "Metadata section of a snippet"), see `lib/snippetCodec.ts`
- `meta.description` / `meta.created` - `null` when missing (`descripton` typo is accepted as `description`)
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
  -d '{"file": "directory/another/file.md", "meta": {"description": "Some description"}, "body": "content"}' | jq
```

Json body:

- `file` - the same rules as in GET, but it can't exist yet.
  Missing directories (`directory/another/`) are created first.
- `meta.description` - mandatory, not empty, one line
- `meta.created` - not accepted, generated by the server (`YYYY-MM-DD HH:MM:SS`, local time). Other keys of `meta` are ignored.
- `body` - mandatory, not empty

Response `201` - the same form as GET (snippet read back from the disk).

| status | when                                                                          |
| ------ | ----------------------------------------------------------------------------- |
| `400`  | wrong `file`, `meta.description` or `body`, parent segment is not a directory |
| `409`  | `file` already exists                                                         |
| `500`  | `AGENTS_MD_SNIPPETS_DIR` not set / wrong, any other exception                 |

## PUT /agents_md/snippet

Replaces description and body of an existing snippet.

```bash
curl -X PUT "http://localhost:${NODE_API_PORT}/agents_md/snippet" \
  -H "Content-Type: application/json" \
  -d '{"file": "directory/another/file.md", "meta": {"description": "New description"}, "body": "new content"}' | jq
```

Json body: `file` (has to exist), `meta.description`, `body` - all mandatory, the same rules as in POST.

- `created` and other metadata keys of the existing file are kept (`created` is generated when the file had none)
- `descripton` typo key is replaced by `description`
- file is not moved / renamed with this endpoint

Response `200` - the same form as GET.

| status | when                                                          |
| ------ | ------------------------------------------------------------- |
| `400`  | wrong `file`, `meta.description` or `body`                    |
| `404`  | file doesn't exist / not a file                               |
| `500`  | `AGENTS_MD_SNIPPETS_DIR` not set / wrong, any other exception |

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
