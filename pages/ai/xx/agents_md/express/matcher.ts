/**
 * Express handler: asks the matcher process (cmd "match", see lib/matcherClient.ts) which snippets of
 * AGENTS_MD_SNIPPETS_DIR are present in one *.md file (AGENTS.md, CLAUDE.md, ...) and returns its answer
 * extended with:
 *   - md_content - content of the md file
 *
 * Everything else comes from matcher as it is: md_file, list[] (positions + description, created, tags of each
 * snippet), "tags" (all tags of all snippets), "errors" (invalid snippets of the library).
 *
 *   POST /agents_md/matcher   body: {"file": "/abs/path/AGENTS.md"}
 *   GET  /agents_md/matcher?file=/abs/path/AGENTS.md
 *
 * list[].snippet is relative to AGENTS_MD_SNIPPETS_DIR (see lib/snippetsDir.ts).
 *
 * Details: ENDPOINTS.md, matcher itself: ../matcher/MATCHER.md
 */
import path from "path";

import fs from "fs";

import type { Request, Response } from "express";

import { matcherRequest } from "./lib/matcherClient.ts";

import { sendError } from "./lib/snippetFile.ts";

/**
 * Validates "file" parameter: absolute path to an existing *.md file.
 * Returns error message or null when valid.
 */
function validateFile(file: unknown): string | null {
  if (typeof file !== "string" || file.trim() === "") {
    return `parameter 'file' is required (absolute path to *.md file)`;
  }

  if (!path.isAbsolute(file)) {
    return `'${file}' is not an absolute path`;
  }

  if (!file.endsWith(".md")) {
    return `'${file}' has to have .md extension`;
  }

  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) {
    return `'${file}' doesn't exist or is not a file`;
  }

  return null;
}

export default async function matcher(req: Request, res: Response) {
  const file: unknown = req.method === "GET" ? req.query.file : req.body?.file;

  const problem = validateFile(file);

  if (problem) {
    res.status(400).json({ error: problem });
    return;
  }

  const mdFile = file as string;

  try {
    const output = await matcherRequest({ cmd: "match", file: mdFile });

    res.json({
      ...output,
      md_content: fs.readFileSync(mdFile, "utf8"),
    });
  } catch (e) {
    sendError(res, e);
  }
}
