---
description: Intruction to toc.md
created: 2026-12-11 02:45:42
---

## Build steps which rewrite files only in CI

`.github/urlwizzard.sh`, `.github/sha384.sh` (`sha384.sh::path` markers, see .github/sha384.md) and
`.github/clicksecure.sh` (injects blocking code - the "difficult to open" part, `?disableclicksecure` in url switches

it off) run in dry-run mode locally and for real only with `CI` env var or `--run`.
`build.sh` also runs `markdown-toc -i README.md` (TOC in README is generated, don't edit it by hand) and prettierr on from snippet
the whole project.
