Read files:

- [express/ENDPOINTS.md](express/ENDPOINTS.md)
- [matcher/MATCHER.md](matcher/MATCHER.md)
- [ui/UI.md](ui/UI.md)

# General design

Library of snippets (`*.md` files in `AGENTS_MD_SNIPPETS_DIR`) and tools to tell which of them are present in a
given **md file** (`AGENTS.md`, `CLAUDE.md`, ...):

- `matcher/` - rust process: keeps the library in memory, compares snippets with an md file, searches the library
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
- **matcher**: reads `min_section_coverage` (file from env var `AGENTS_MD_MATCHER_CONFIG`, relative to the root
  of the project) on start and again on every `match` - change of the file works without restart.
  `min_similarity` is still only in the request (default 50): below it matcher doesn't report a position at all.
  `similarity_threshold_percentage` is the decision made on top of what matcher reports.
