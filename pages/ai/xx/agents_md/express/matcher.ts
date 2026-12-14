/**
 * Express handler: asks the matcher process (cmd "match", see lib/matcherClient.ts) which snippets of
 * AGENTS_MD_MATCHER_DIR/snippets are present in one *.md file (AGENTS.md, CLAUDE.md, ...) and returns its answer
 * extended with:
 *   - md_content - content of the md file
 *
 * Everything else comes from matcher as it is: md_file, list[] (positions + description, created, tags of each
 * snippet), "tags" (all tags of all snippets), "errors" (invalid snippets of the library).
 *
 *   POST /agents_md/matcher   body: {"file": "/abs/path/AGENTS.md"}
 *   GET  /agents_md/matcher?file=/abs/path/AGENTS.md
 *
 *   POST /agents_md/matcher   body: {"content": "# Language\n..."}
 *     instead of "file": text to match (content of an editor in the UI, not saved yet). Matcher reads only files,
 *     so the text is written to a temporary *.md file (os.tmpdir()), matched, and the file is removed.
 *     "content" wins when both are sent. md_content of the response is that text, md_file the temporary path.
 *
 * ?sync=1 in the url (GET and POST): also is every snippet exactly the same in every md file of every project which
 * lists it: "in_sync" + "md_files" in every element of "list", top level "sync_error" (lib/snippetsSync.ts).
 *
 * list[].snippet is relative to AGENTS_MD_MATCHER_DIR/snippets (see lib/snippetsDir.ts).
 *
 * Details: ENDPOINTS.md, matcher itself: ../matcher/MATCHER.md
 */
import path from "path";

import fs from "fs";

import os from "os";

import crypto from "crypto";

import type { Request, Response } from "express";

import { matcherRequest } from "./lib/matcherClient.ts";

import { sendError } from "./lib/snippetFile.ts";

import { withSnippetsSync } from "./lib/snippetsSync.ts";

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

/**
 * Match of a text instead of a file ("content" of POST): temporary *.md file with the text is given to matcher
 * and removed afterwards (also on error).
 */
async function matchContent(content: string, req: Request, res: Response) {
  const tmp = path.join(os.tmpdir(), `agents_md_matcher_${process.pid}_${crypto.randomUUID()}.md`);

  try {
    fs.writeFileSync(tmp, content);

    const output = await withSnippetsSync(req, await matcherRequest({ cmd: "match", file: tmp }));

    res.json({
      ...output,
      md_content: content,
    });
  } catch (e) {
    sendError(res, e);
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}

export default async function matcher(req: Request, res: Response) {
  if (req.method !== "GET" && typeof req.body?.content === "string") {
    await matchContent(req.body.content, req, res);
    return;
  }

  const file: unknown = req.method === "GET" ? req.query.file : req.body?.file;

  const problem = validateFile(file);

  if (problem) {
    res.status(400).json({ error: problem });
    return;
  }

  const mdFile = file as string;

  try {
    const output = await withSnippetsSync(req, await matcherRequest({ cmd: "match", file: mdFile }));

    res.json({
      ...output,
      md_content: fs.readFileSync(mdFile, "utf8"),
    });
  } catch (e) {
    sendError(res, e);
  }
}
