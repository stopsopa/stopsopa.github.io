/**
 * Express handler: runs ../matcher.sh (matcher binary over all snippets found by ../find_snippets.sh)
 * against one *.md file (AGENTS.md, CLAUDE.md, ...) and returns matcher's json extended with:
 *   - list[].description, list[].created, list[].tags - read from the metadata section of each snippet
 *   - md_content                         - content of the md file
 *
 * "tags" (all tags of all snippets, printed by matcher itself) is passed through.
 *
 *   POST /agents_md/matcher   body: {"file": "/abs/path/AGENTS.md"}
 *   GET  /agents_md/matcher?file=/abs/path/AGENTS.md
 *
 * Snippets come from env var AGENTS_MD_SNIPPETS_DIR (see lib/snippetsDir.ts), matcher.sh gets it through inherited
 * env, list[].snippet is relative to that directory.
 *
 * Details: ENDPOINTS.md, matcher itself: ../matcher/MATCHER.md
 */
import path from "path";

import fs from "fs";

import { fileURLToPath } from "url";

import type { Request, Response } from "express";

import { cli } from "../../../../../lib/cli.ts";

import { decodeSnippet } from "./lib/snippetCodec.ts";

import { tagsOf } from "./lib/snippetFile.ts";

import { getSnippetsDir } from "./lib/snippetsDir.ts";

// one element of "list" printed by the matcher binary (see ../matcher/MATCHER.md "Output")
type MatcherItem = {
  snippet: string;
  similarity: number;
  similarity_start: number | null;
  similarity_end: number | null;
  md_section_start: number | null;
  md_section_end: number | null;
};

type MatcherOutput = {
  md_file: string;
  list: MatcherItem[];
  // distinct, sorted tags of all snippets
  tags: string[];
};

const th = (msg: string) => new Error(`agents_md matcher.ts error: ${msg}`);

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// pages/ai/xx/agents_md - matcher.sh lives there (snippet paths in its output are relative to AGENTS_MD_SNIPPETS_DIR)
const agentsMdDir = path.resolve(__dirname, "..");

const matcherSh = path.join(agentsMdDir, "matcher.sh");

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

// runs matcher.sh (via lib/cli.ts), resolves with its stdout, throws with its stderr when exit code is not 0
async function runMatcherSh(file: string): Promise<string> {
  const { code, signal, stdout, stderr } = await cli("/bin/bash", [matcherSh, file], { pwd: agentsMdDir });

  if (code === 0) {
    return stdout;
  }

  throw th(`matcher.sh failed (exit code ${code}, signal ${signal}): ${stderr.trim()}`);
}

/**
 * Reads "key: value" lines from the metadata section of a snippet.
 * Section rules are the same as in matcher (../matcher/MATCHER.md "Metadata section of a snippet"):
 * optional leading separator, some text, closing separator (line of 3 or more dashes).
 * Returns {} when there is no closing separator.
 * Parsing itself is shared with snippet.ts: lib/snippetCodec.ts
 */
function readMetadata(file: string): Record<string, string> {
  return decodeSnippet(fs.readFileSync(file, "utf8"))?.meta ?? {};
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
    // validated before running matcher.sh - clear error instead of matcher's stderr
    const snippetsDir = getSnippetsDir();

    const output: MatcherOutput = JSON.parse(await runMatcherSh(mdFile));

    const list = output.list.map((item) => {
      // item.snippet is relative to AGENTS_MD_SNIPPETS_DIR (normalised by matcher) - the same format
      // /snippet endpoint takes in "path"
      const meta = readMetadata(path.resolve(snippetsDir, item.snippet));

      return {
        ...item,
        // "descripton" - typo present in some snippets, accepted as fallback
        description: meta.description ?? meta.descripton ?? null,
        created: meta.created ?? null,
        tags: tagsOf(meta),
      };
    });

    res.json({
      ...output,
      list,
      md_content: fs.readFileSync(mdFile, "utf8"),
    });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
}
