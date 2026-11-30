---
name: bash-tests
description: >
  Set of rules for testing anything from the shell perspective
  name: bash-tests
license: GPL-2.0-only
metadata:
  author: stopsopa
  version: "1.0.0"
  website: https://github.com/stopsopa/bash-tests
  created: "2026-11-29 18:30:14"
---

# General layout

When this skill is used it is general suggestion for how to structure tests for given set of tests. So generally it desired to first focus on directory and files structure.
Ideally we want to have directory for tests like `test` or `tests` and then in it directories like `001`, `002`, `003` ... and so on. In each directory we will have single test.sh which can be called directly like:

```sh
/bin/bash tests/003/test.sh

# or

cd tests/003
/bin/bash test.sh

```

the pwd directory doesn't matter for that usually.

How to write these test.sh scripts generally follow 'bash-scripting' skill. There you will find

We will definitely need `_DIR=` producing section from `bash-scripting` skill in each file and using that as relative path.

each `003` like directory should have it's own .gitignore and ignore all ephemeral files which test.sh will create in this directory.

When test.sh produces any files it doesn't hurt to leave them in place after finishing test for manual inspection - acutally this is even desired.

But each test.sh should clean own directory leaving only not ephemeral files (fixed files) prepared for this given test.

# Test runner: bash/test.sh

It is encourage to run tests via and assess this way extracted values https://github.com/stopsopa/stopsopa.github.io/blob/master/bash/test.sh

If the project doesn't have it yet, pull it. Run from the root of the project:

```sh
mkdir -p bash
curl -fsSL "https://raw.githubusercontent.com/stopsopa/stopsopa.github.io/master/bash/test.sh" -o bash/test.sh
```

Rules:

- The file always goes to `bash/test.sh` (relative to the project root) and only there. Never save it under a different name or in a different directory.
- If `bash/test.sh` already exists, don't overwrite it without asking the user.
- Don't modify the pulled file - it is a copy of the upstream. To update it, pull it again with the command above.
- If `curl` fails (`-f` makes it exit non-zero on HTTP errors), stop and report it. Don't create the file by hand.

