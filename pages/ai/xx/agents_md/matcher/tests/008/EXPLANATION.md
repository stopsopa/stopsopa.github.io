# Test 008: create / get / update / delete

Matcher is the only one who writes snippets (cmd `create`, `update`, `delete`). After every write it refreshes its
state in memory for the touched file, so the answer to the very same request already shows the new state.

The library of this test (`out.snippets`) starts empty and everything in it is made through requests.

What is checked:

- **create**: missing directories are created, tags are normalised (`CSS`, `node`, `css` -> `css`, `node`),
  body loses empty lines around it. File on the disk: leading `---`, value with `: ` quoted (valid yaml),
  tags in one line. Top level `tags` of the answer have the new tags at once.
- **get**: the same form as the answer of create.
- **validation**: existing file (`409`), `..` segment, not `.md`, missing description / body, `,` in a tag (`400`).
- **update in place**: new description + body, `created` kept, tags not sent = tags kept.
- **update with `new_file`** (move): file lands in the new place, old file and directories left empty are removed,
  `tags: []` removes the `tags` line. State knows only the new path (search lists it, get of the old path is `404`).
  **Projects follow** (`out.projects`, `AGENTS_MD_MATCHER_DIR/projects`): the json file of a project which listed the old
  path has the new one in its place (no duplicate when the new one was listed too), written in the form of express
  (2 spaces), the answer names that project in `projects`, memory knows it at once (`projects_search`).
  Json file of a project which didn't list the snippet stays byte for byte.
- **move to a taken path**: `409`, nothing changed.
- **delete**: file removed, directory left empty removed (never the snippets dir), tags gone from `tags` at once.
  Second delete: `404`.

`created` is sent in requests only to get a fixed value in the expected output. Normally matcher generates it.

Why it matters: the state in memory is the source for `match` / `search` / `tags`. If a write didn't refresh it,
answers would be stale until the watcher catches up - this test would see old `tags` then.
