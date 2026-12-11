/**
 * Directory with snippets for all agents_md endpoints: env var AGENTS_MD_SNIPPETS_DIR (has to exist).
 * Absolute path, or relative - then resolved from env var AGENTS_MD_WORKDIR (./projectFile.ts getWorkdir()).
 * Usually pages/ai/xx/agents_md/snippets, but can point to any directory.
 *
 * Read on every call (not cached at import), so a missing / wrong value fails only requests (500),
 * not the whole server.ts on start.
 *
 *   import { getSnippetsDir } from "./lib/snippetsDir.ts";
 *   const dir = getSnippetsDir(); // realpath of the directory, throws when not configured / not a directory
 */
import fs from "node:fs";
import path from "node:path";

import { getWorkdir } from "./projectFile.ts";

export const SNIPPETS_DIR_ENV = "AGENTS_MD_SNIPPETS_DIR";

export function getSnippetsDir(): string {
  const value = process.env[SNIPPETS_DIR_ENV];

  if (typeof value !== "string" || value.trim() === "") {
    throw new Error(`env var ${SNIPPETS_DIR_ENV} is not set (path to the directory with snippets)`);
  }

  // relative path is resolved from AGENTS_MD_WORKDIR (needed only then)
  const dir = path.isAbsolute(value) ? value : path.resolve(getWorkdir(), value);

  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) {
    throw new Error(`env var ${SNIPPETS_DIR_ENV}=>${value}< (resolved: >${dir}<) doesn't exist or is not a directory`);
  }

  // realpath - the same form matcher (rust) uses to compute relative paths of snippets
  return fs.realpathSync(dir);
}
