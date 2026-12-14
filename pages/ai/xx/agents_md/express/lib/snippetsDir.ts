/**
 * Directory with snippets for all agents_md endpoints: ${AGENTS_MD_MATCHER_DIR}/snippets (has to exist).
 * AGENTS_MD_MATCHER_DIR is absolute, or relative - then resolved from env var AGENTS_MD_WORKDIR
 * (./projectFile.ts getMatcherDir()).
 *
 * Read on every call (not cached at import), so a missing / wrong value fails only requests (500),
 * not the whole server.ts on start.
 *
 *   import { getSnippetsDir } from "./lib/snippetsDir.ts";
 *   const dir = getSnippetsDir(); // realpath of the directory, throws when not configured / not a directory
 */
import fs from "node:fs";
import path from "node:path";

import { getMatcherDir, MATCHER_DIR_ENV, SNIPPETS_DIR_NAME } from "./projectFile.ts";

export function getSnippetsDir(): string {
  const dir = path.join(getMatcherDir(), SNIPPETS_DIR_NAME);

  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) {
    throw new Error(`${MATCHER_DIR_ENV}/${SNIPPETS_DIR_NAME} (resolved: >${dir}<) doesn't exist or is not a directory`);
  }

  // realpath - the same form matcher (rust) uses to compute relative paths of snippets
  return fs.realpathSync(dir);
}
