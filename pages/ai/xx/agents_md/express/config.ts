/**
 * Express handler: config.json of agents_md for the browser - the file named by env var AGENTS_MD_MATCHER_CONFIG
 * (lib/configFile.ts), the same one the matcher process reads.
 *
 *   GET /agents_md/config
 *     -> {"similarity_threshold_percentage": 88, "min_section_coverage": 50, "open_in_ide_command": "...",
 *         "config_file": "/abs/path/config.json"}
 *
 * Why an endpoint: the UI used to fetch the static file /pages/ai/xx/agents_md/config.json. With
 * AGENTS_MD_MATCHER_CONFIG pointing somewhere else (another repository, an absolute path) the browser showed
 * values of a file nobody else was using.
 *
 * The content of the file as it is + "config_file" (absolute path of the file which was read).
 * Read on every request: a change of the file works without restart of the server.
 *
 * Details: ENDPOINTS.md
 */
import type { Request, Response } from "express";

import { configFile, readConfig } from "./lib/configFile.ts";

import { sendError } from "./lib/snippetFile.ts";

export default function config(req: Request, res: Response) {
  try {
    res.set("Cache-Control", "no-store").json({ ...readConfig(), config_file: configFile() });
  } catch (e) {
    sendError(res, e);
  }
}
