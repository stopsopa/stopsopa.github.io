Read files:

- [express/ENDPOINTS.md](express/ENDPOINTS.md)
- [matcher/MATCHER.md](matcher/MATCHER.md)
- [ui/UI.md](ui/UI.md)

# General design

Library of snippets (`*.md` files in `AGENTS_MD_SNIPPETS_DIR`) and tools to tell which of them are present in a
given **md file** (`AGENTS.md`, `CLAUDE.md`, ...):

- `matcher/` - rust process: keeps the library in memory, compares snippets with an md file, searches the library,
  keeps json files of projects (`AGENTS_MD_PROJECTS_DIR`) in memory and tells which md files are not in sync with their
  `"snippets"` lists
- `express/` - `/agents_md/...` endpoints of the local dev server, they talk to the matcher process
- `ui/` - page using those endpoints
- `config.json` - settings of the tool which are not about the environment (those are env vars in `.env`)

# config.json

[config.json](config.json), next to this file. One place for decisions of the tool, shared by all its parts.

```json
{
  "similarity_threshold_percentage": 80
}
```

| key                               | type            | meaning                                                                                                                                                                                                                                                                              |
| --------------------------------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `min_section_coverage`            | integer 0 - 100 | read by **matcher** (env var `AGENTS_MD_MATCHER_CONFIG`, `matcher/src/config.rs`): how much of a chunk the match has to cover to report `md_section_start` / `md_section_end` (`matcher/MATCHER.md` "Which chunks the match belongs to"). Required: matcher doesn't start without it |
| `similarity_threshold_percentage` | integer 0 - 100 | acceptance threshold: a snippet is accepted as **matching** the md file when its `similarity` (`matcher/MATCHER.md` "Similarity") is equal or higher than this                                                                                                                       |

Who reads it:

- **ui**: loaded live by the browser (plain `fetch` of `/pages/ai/xx/agents_md/config.json`, not bundled, no
  cache) every time "Run matcher" is pressed in the tab "Matcher" - rows of snippets are marked as matching / not
  matching by it (`ui/config.ts`, `ui/UI.md` "config.json"). Change of the file works without a build.
- **matcher** also reads `similarity_threshold_percentage` (optional for it, required by cmd `projects`: which md
  files of projects are in sync with their `snippets`, `matcher/MATCHER.md` "Projects") - on every `projects`.
- **matcher**: reads `min_section_coverage` (file from env var `AGENTS_MD_MATCHER_CONFIG`, relative to the root
  of the project) on start and again on every `match` - change of the file works without restart.
  `min_similarity` is still only in the request (default 50): below it matcher doesn't report a position at all.
  `similarity_threshold_percentage` is the decision made on top of what matcher reports.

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

# how to see examples of project and snippets files

You can see them in directories

__linked/STOPSOPA__agents_md/snippets
and
__linked/STOPSOPA__agents_md/projects

in this repository
these live there but I have linked them into this project for AI to see under this locations

