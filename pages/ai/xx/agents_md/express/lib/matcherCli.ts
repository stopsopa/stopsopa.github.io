/**
 * Runs the matcher binary (../../matcher/target/release/matcher, spec: ../../matcher/MATCHER.md) directly
 * from node, without a shell script in between - for its modes which don't need an md file:
 *
 *   find "${AGENTS_MD_MATCHER_DIR}/snippets" -type f -name '*.md' | matcher --search <(echo "${JSON}")
 *   find "${AGENTS_MD_MATCHER_DIR}/snippets" -type f -name '*.md' | matcher --tags
 *
 * Steps:
 *   1. list of snippets: ../../find_snippets.sh (the same list matcher.sh uses)
 *   2. matcher binary with that list on stdin (lib/cli.ts "stdin"), query as sub() argument (lib/cli.ts equivalent of <())
 *   3. parse json from its stdout
 *
 *   const snippetsDir = getSnippetsDir();
 *
 *   const { list, tags } = await runMatcher(snippetsDir, ["--search", sub(JSON.stringify({ tags: ["css"] }))]);
 *   const { tags } = await runMatcher(snippetsDir, ["--tags"]);
 *
 * Throws when the binary is not compiled (xx compile in ../../matcher) or exits with non zero code (its stderr
 * is in the message).
 */
import path from "node:path";

import { fileURLToPath } from "node:url";

import { cli, type Substitution } from "../../../../../../lib/cli.ts";

import { getMatcherDir, MATCHER_DIR_ENV } from "./projectFile.ts";

const th = (msg: string) => new Error(`agents_md matcherCli.ts error: ${msg}`);

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// pages/ai/xx/agents_md
const agentsMdDir = path.resolve(__dirname, "..", "..");

const findSnippetsSh = path.join(agentsMdDir, "find_snippets.sh");

const matcherBinary = path.join(agentsMdDir, "matcher", "target", "release", "matcher");

export async function runMatcher(snippetsDir: string, args: (string | Substitution)[]): Promise<any> {
  // find_snippets.sh lists ${AGENTS_MD_MATCHER_DIR}/snippets (snippetsDir is that directory, realpath)
  const env = { [MATCHER_DIR_ENV]: getMatcherDir() };

  const list = await cli("/bin/bash", [findSnippetsSh], { env });

  if (list.code !== 0) {
    throw th(`find_snippets.sh failed (exit code ${list.code}): ${list.stderr.trim()}`);
  }

  let result;
  try {
    result = await cli(matcherBinary, args, { env, stdin: list.stdout });
  } catch (e) {
    if ((e as NodeJS.ErrnoException)?.code === "ENOENT") {
      throw th(`matcher binary not found: ${matcherBinary} - compile it: 'xx compile' in ${agentsMdDir}/matcher`);
    }

    throw e;
  }

  if (result.code !== 0) {
    throw th(`matcher failed (exit code ${result.code}, signal ${result.signal}): ${result.stderr.trim()}`);
  }

  return JSON.parse(result.stdout);
}
