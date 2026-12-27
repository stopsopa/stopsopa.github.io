/**
 * config.json of agents_md as express sees it: ${AGENTS_MD_STORAGE}/config.json - the very
 * same file the matcher process reads (../../matcher/src/config.rs), so the server, matcher and the UI
 * (GET /agents_md/config, ../config.ts) always work with one config.
 *
 * AGENTS_MD_STORAGE can be relative to AGENTS_MD_WORKDIR or absolute (./projectFile.ts getMatcherDir()):
 *
 *   AGENTS_MD_STORAGE="STOPSOPA__agents_md/STOPSOPA__agents_md"  ->  $AGENTS_MD_WORKDIR/STOPSOPA__agents_md/STOPSOPA__agents_md/config.json
 *   AGENTS_MD_STORAGE="/Users/me/Workspace/agents_md"            ->  /Users/me/Workspace/agents_md/config.json
 *
 *   configFile()   // "/abs/.../config.json"
 *   readConfig()   // { similarity_threshold_percentage: 88, open_in_ide_command: "..." }
 *
 * Read from the disk on every call: a change of the file works without restart.
 * Both throw Error (-> 500): env var not set, file can't be read, not a json object.
 */
import fs from "node:fs";
import path from "node:path";

import { CONFIG_FILE_NAME, getMatcherDir, MATCHER_DIR_ENV } from "./projectFile.ts";

// absolute path of the config file
export function configFile(): string {
  return path.join(getMatcherDir(), CONFIG_FILE_NAME);
}

// content of the config file
export function readConfig(): Record<string, unknown> {
  const file = configFile();

  let json: unknown;

  try {
    json = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (e) {
    throw new Error(
      `config ${MATCHER_DIR_ENV}/${CONFIG_FILE_NAME}=>${file}< can't be read or is not a valid json: ${
        (e as Error).message
      }`
    );
  }

  if (typeof json !== "object" || json === null || Array.isArray(json)) {
    throw new Error(`config ${MATCHER_DIR_ENV}/${CONFIG_FILE_NAME}=>${file}< has to be a json object`);
  }

  return json as Record<string, unknown>;
}
