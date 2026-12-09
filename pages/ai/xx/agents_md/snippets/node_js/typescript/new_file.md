---
description: New file
created: 2026-12-09 05:12:38
tags: node.js, ts
---

# snippet

I would like to do this and that

- Endpoint: GET /agents_md/snippet/paths?q=<typed so far>, node only, no Rust. It lists one directory level: subdirectories (with trailing /) first, then existing .md files, filtered by the name typed after the last /.
- Checked responses: q=ty gives typescript/, q=project/ gives project/node_js/, a not-yet-existing directory gives an empty list, ../, spaces and absolute paths give 400.
- File field: suggestions appear under the "file" input on focus and while typing. Picking a directory fills dir/ and lists what is inside; arrows + Enter work, Esc or click outside closes.
- Existing files in the list: they are shown greyed with an "exists" mark so you see taken names. Picking one fills the field, and saving is then refused with 409.
- Reused project copies: popover.css comes from pages/services/url/, same place as the modal.
