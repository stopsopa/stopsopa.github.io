/**
 * Express handler: runs ../matcher.sh (matcher binary over all snippets found by ../find_snippets.sh)
 * against one *.md file (AGENTS.md, CLAUDE.md, ...) and returns matcher's json extended with:
 *   - list[].description, list[].created - read from the metadata section of each snippet
 *   - md_content                         - content of the md file
 *
 *   POST /agents_md/matcher   body: {"file": "/abs/path/AGENTS.md"}
 *   GET  /agents_md/matcher?file=/abs/path/AGENTS.md
 *
 * Details: endpoints.md, matcher itself: ../matcher/MATCHER.md
 */
import path from "path";

import fs from "fs";

import { fileURLToPath } from "url";

import type { Request, Response } from "express";

import { cli } from "../../../../../lib/cli.ts";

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
};

const th = (msg: string) => new Error(`agents_md matcher.ts error: ${msg}`);

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// pages/ai/xx/agents_md - matcher.sh cds there, so snippet paths in its output are relative to this directory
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
 */
function readMetadata(file: string): Record<string, string> {
  const lines = fs.readFileSync(file, "utf8").split(/\r?\n/);

  const isSeparator = (line: string) => /^\s*-{3,}\s*$/.test(line);

  let i = 0;

  while (i < lines.length && lines[i].trim() === "") {
    i += 1;
  }

  if (i < lines.length && isSeparator(lines[i])) {
    i += 1;
  }

  const meta: Record<string, string> = {};

  for (; i < lines.length; i += 1) {
    if (isSeparator(lines[i])) {
      return meta;
    }

    const m = lines[i].match(/^\s*([^:]+?)\s*:\s*(.*?)\s*$/);

    if (m) {
      meta[m[1]] = m[2];
    }
  }

  return {};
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
    const output: MatcherOutput = JSON.parse(await runMatcherSh(mdFile));

    const list = output.list.map((item) => {
      const meta = readMetadata(path.resolve(agentsMdDir, item.snippet));

      return {
        ...item,
        // relative to ../snippets (prefix "snippets/" cut off) - the same format /snippet endpoint takes in "path"
        snippet: item.snippet.replace(/^snippets\//, ""),
        // "descripton" - typo present in some snippets, accepted as fallback
        description: meta.description ?? meta.descripton ?? null,
        created: meta.created ?? null,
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
