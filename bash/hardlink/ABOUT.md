## Working on the script itself

- there are two implementations which have to stay in sync: `bash/hardlink/hardlink.ts` and its pure bash port
  `bash/hardlink/hardlink.sh`. Every change of logic, option or message goes to both
- one test suite for both, env var `CALL` (required, absolute path to the script) decides which one is tested.
  Run both and extend them after every change (single test: the same with `tests/001/test.sh` at the end):

  ```
  CALL="node $(pwd)/bash/hardlink/hardlink.ts" /bin/bash bash/hardlink/tests/test.sh
  CALL="/bin/bash $(pwd)/bash/hardlink/hardlink.sh" /bin/bash bash/hardlink/tests/test.sh
  ```

- plan and history of decisions: `bash/hardlink/tests/PLAN.md`
- help text lives in `showHelp()` and is the documentation - keep it (and this file) in sync with the logic
- logic is exported (`run`, `parseArgs`, `parseConfigFile`, `updateGitignore`, ...) and throws `HardlinkError`,
  only the entry point at the bottom calls `process.exit()`
