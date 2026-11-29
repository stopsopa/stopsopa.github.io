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
