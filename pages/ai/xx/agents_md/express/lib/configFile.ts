/**
 * config.json of agents_md as express sees it: the file named by env var AGENTS_MD_MATCHER_CONFIG - the very
 * same file the matcher process reads (../../matcher/src/config.rs), so the server, matcher and the UI
 * (GET /agents_md/config, ../config.ts) always work with one config.
 *
 * The value can be relative to the root of the repository or absolute:
 *
 *   AGENTS_MD_MATCHER_CONFIG="pages/ai/xx/agents_md/config.json"
 *   AGENTS_MD_MATCHER_CONFIG="/Users/me/Workspace/agents_md/config.json"
 *
 *   configFile()   // "/abs/.../config.json"
 *   readConfig()   // { similarity_threshold_percentage: 88, min_section_coverage: 50, open_in_ide_command: "..." }
 *
 * Read from the disk on every call: a change of the file works without restart.
 * Both throw Error (-> 500): env var not set, file can't be read, not a json object.
 */
import fs from "node:fs";
import path from "node:path";

import { fileURLToPath } from "node:url";

export const CONFIG_ENV = "AGENTS_MD_MATCHER_CONFIG";

// pages/ai/xx/agents_md/express/lib -> root of the repository: base of a relative AGENTS_MD_MATCHER_CONFIG
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "..", "..");

// absolute path of the config file
export function configFile(): string {
  const value = (process.env[CONFIG_ENV] ?? "").trim();

  if (value === "") {
    throw new Error(`env var ${CONFIG_ENV} is not set (config.json of agents_md)`);
  }

  // an absolute value replaces the root
  return path.resolve(root, value);
}

// content of the config file
export function readConfig(): Record<string, unknown> {
  const file = configFile();

  let json: unknown;

  try {
    json = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (e) {
    throw new Error(`config ${CONFIG_ENV}=>${file}< can't be read or is not a valid json: ${(e as Error).message}`);
  }

  if (typeof json !== "object" || json === null || Array.isArray(json)) {
    throw new Error(`config ${CONFIG_ENV}=>${file}< has to be a json object`);
  }

  return json as Record<string, unknown>;
}
