---
name: github-actions-fix
description: Skill to fix github-actions
license: GPL-2.0-only
metadata:
  author: stopsopa
  version: "1.0.0"
  website: https://github.com/stopsopa/stopsopa.github.io
  created: "2026-12-10 04:53:42"
---

# use versions

I often see errors

```

Annotations
🛡️ Pre-flight Gate Check
Node.js 20 is deprecated. The following actions target Node.js 20 but are being forced to run on Node.js 24: actions/checkout@v4. For more information see: https://github.blog/changelog/2025-09-19-deprecation-of-node-20-on-github-actions-runners/
🧪 Run Tests & Build
Node.js 20 is deprecated. The following actions target Node.js 20 but are being forced to run on Node.js 24: actions/checkout@v4, actions/setup-node@v4, actions/upload-artifact@v4. For more information see: https://github.blog/changelog/2025-09-19-deprecation-of-node-20-on-github-actions-runners/

```

usually solution is to use actions with at least these versions: 

- actions/checkout@v7
- actions/setup-node@v7
- actions/upload-artifact@v7
- actions/download-artifact@v8

