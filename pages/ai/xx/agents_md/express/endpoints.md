# agents_md endpoints

Endpoints of the local dev server (`server.ts`) for the snippet matcher
(`../matcher/MATCHER.md`). They exist only on the dev server, not on GitHub Pages.

## How it is wired

- `index.ts` - `express.Router({ caseSensitive: true, strict: true })` with all agents_md routes
- `matcher.ts` - handler of `/matcher`
- `snippet.ts` - handler of `/snippet`
- `server.ts` (project root) mounts the router with one line:

  ```ts
  app.use("/agents_md", agentsMdRouter);
  ```

  so every route of `index.ts` is available under `/agents_md/...`.
  server.ts runs the `.ts` files directly (node native type stripping), no build needed - just restart the server
  after changing them.

- UI: `../ui/index.html` + `../ui/agents_md.entry.tsx` (bundled to `/dist/agents_md.entry.bundle.js` + `.css`),
  open `/pages/ai/xx/agents_md/ui/index.html` on the dev server.

## POST /agents_md/matcher (also GET)

Runs matcher for all snippets from `../snippets` against one md file.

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

1. `file` is validated - on error `400`
2. `/bin/bash ../matcher.sh <file>` is executed (cwd: `pages/ai/xx/agents_md`):
   - `find_snippets.sh` lists `snippets/**/*.md` (subdirectories are just groups)
   - the list is piped to `matcher/target/release/matcher <file>` (has to be compiled: `xx compile` in `../matcher`)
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

- `snippet` - path relative to `../snippets` (matcher prints `snippets/...`, the prefix is cut off),
  ready to be passed as `path` to `/agents_md/snippet`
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

## GET /agents_md/snippet (also POST)

Returns content of one snippet from `../snippets`.

```bash
curl "http://localhost:${NODE_API_PORT}/agents_md/snippet?path=typescript/tsconfig.md" | jq

# the same with POST
curl -X POST "http://localhost:${NODE_API_PORT}/agents_md/snippet" \
  -H "Content-Type: application/json" \
  -d '{"path": "typescript/tsconfig.md"}' | jq
```

Parameter `path` (query for GET, json body for POST) - path relative to `../snippets`:

- required, has to end with `.md`
- only characters `A-Z a-z 0-9 _ - . /` (no `\`, `%`, spaces, ...)
- not absolute, no empty, `.` or `..` segments (`a//b.md`, `./a.md`, `a/../b.md` are rejected)
- resolved path and its realpath (symlinks resolved) have to stay inside `../snippets`
- has to exist and be a file

So nothing outside of `../snippets` can be read with this endpoint.

### Response 200

```json
{
  "snippet": "typescript/tsconfig.md",
  "content": "..."
}
```

- `snippet` - path relative to `../snippets` (the same as `path` and as `snippet` in `/matcher` response)
- `content` - whole file as is (metadata section included)

### Errors

```json
{ "error": "message" }
```

| status | when                                                                       |
| ------ | -------------------------------------------------------------------------- |
| `400`  | `path` missing, not `.md`, not allowed characters/segments, points outside |
| `404`  | file doesn't exist / not a file                                            |
| `500`  | any other exception                                                        |
