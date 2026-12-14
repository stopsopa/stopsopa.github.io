/**
 * Runs scripts/coordinate.sh of the repository with the library of snippets before a snippet is changed / deleted
 * with "propagate" (../snippet/put.ts, ../snippet/delete.ts), ../../CHANGE_SNIPPET_CONTENT.md "coordinate.sh".
 *
 * What the script is: [AGENTS_MD_MATCHER_DIR]/reports/../scripts/coordinate.sh - it runs update.sh of every report
 * waiting in AGENTS_MD_MATCHER_DIR/reports, oldest first (and with --force removes the reports which have finished).
 * So md files of projects are brought up to date with the older changes of snippets BEFORE the next change is
 * judged (dry run) / made (real run):
 *
 *   await runCoordinate("dryrun")   // /bin/bash [reports]/../scripts/coordinate.sh           changes nothing
 *   await runCoordinate(true)       // /bin/bash [reports]/../scripts/coordinate.sh --force   just before the real run
 *     -> { script: "/abs/scripts/coordinate.sh", args: ["--force"], code: 0, output: "...", error: null }
 *     -> null                       // "propagate" not sent: nothing is run
 *
 * Why here and not in matcher: update.sh talks to the matcher process (cli/matcher.sh). The process handles one
 * request at a time - started from inside of a request it would wait for itself forever. Express is not in
 * that queue: script first, then the request to matcher.
 *
 * It never stops the save / delete: a script which is not there, fails or times out is only reported in
 * "coordinate" of the response (code, error, output) - a report waiting for a repository which is not cloned
 * here makes it exit 1 every time, that is a normal state.
 */
import { execFile } from "node:child_process";
import fsSync from "node:fs";
import path from "node:path";

import { getReportsDir } from "./projectFile.ts";

// a run of all waiting reports: every md file is one call of cli/matcher.sh
const TIMEOUT_MS = 5 * 60 * 1000;

// only the end of the output goes to the response (the script keeps the whole log in its var/ directory)
const OUTPUT_LIMIT = 20000;

export type Coordinate = {
  // absolute path of the script
  script: string;
  args: string[];
  // exit code, null: not executed (no such file) / killed (timeout)
  code: number | null;
  // stdout + stderr, the last OUTPUT_LIMIT characters
  output: string;
  // why it was not executed / not finished, null: it was
  error: string | null;
};

export async function runCoordinate(propagate: unknown): Promise<Coordinate | null> {
  if (propagate !== "dryrun" && propagate !== true) {
    return null;
  }

  const script = path.resolve(getReportsDir(), "..", "scripts", "coordinate.sh");

  const args = propagate === true ? ["--force"] : [];

  if (!fsSync.existsSync(script)) {
    return { script, args, code: null, output: "", error: `script doesn't exist: ${script}` };
  }

  return new Promise((resolve) => {
    execFile(
      "/bin/bash",
      [script, ...args],
      { cwd: path.dirname(path.dirname(script)), timeout: TIMEOUT_MS, maxBuffer: 50 * 1024 * 1024 },
      (error, stdout, stderr) => {
        const output = `${stdout}${stderr}`.slice(-OUTPUT_LIMIT);

        if (error) {
          // exit code other than 0: error.code is that number. Anything else (timeout, can't be started): a message
          const code = typeof error.code === "number" ? error.code : null;

          resolve({ script, args, code, output, error: code === null ? error.message : null });
        } else {
          resolve({ script, args, code: 0, output, error: null });
        }
      }
    );
  });
}
