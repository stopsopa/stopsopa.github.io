/**
 * POST /agents_md/snippet/search - ranks snippets from AGENTS_MD_SNIPPETS_DIR against a query
 *
 *   POST /agents_md/snippet/search
 *   {
 *     "description": "type stripping",
 *     "body": "tsconfig strict",
 *     "tags": ["node", "typescript"],
 *     "dir": ["node_js", "typescript"],
 *     "priority": ["tags", "description"]
 *   }
 *
 * Every key is optional. Searching itself is done by the matcher binary (../../matcher/MATCHER.md "Search"),
 * called like this (see ../lib/matcherCli.ts):
 *
 *   find "${AGENTS_MD_SNIPPETS_DIR}" -type f -name '*.md' | matcher --search <(echo "${JSON}")
 *
 * Here only: types of the query are validated (400 instead of stderr of the binary) and its output is passed through:
 * { list: [...], tags: [...all tags of all snippets...] }
 *
 * Documented in ../ENDPOINTS.md
 */
import type { Request, Response } from "express";

import { sub } from "../../../../../../lib/cli.ts";

import { runMatcher } from "../lib/matcherCli.ts";
import { getSnippetsDir } from "../lib/snippetsDir.ts";
import { HttpError, sendError } from "../lib/snippetFile.ts";

const FIELDS = ["description", "body", "tags", "dir"];

const isStringList = (value: unknown) => Array.isArray(value) && value.every((v) => typeof v === "string");

/**
 * Picks known keys of the query and checks their types (null / undefined = not given).
 * The same rules the binary has, repeated here only to answer with 400 and a message about the request.
 */
function validateQuery(input: any): Record<string, unknown> {
  if (input === null || typeof input !== "object" || Array.isArray(input)) {
    throw new HttpError(400, "json object is required in the body");
  }

  const query: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(input)) {
    if (value === null || value === undefined) {
      continue;
    }

    if (key === "description" || key === "body") {
      if (typeof value !== "string") {
        throw new HttpError(400, `'${key}' has to be a string`);
      }
    } else if (key === "tags" || key === "dir" || key === "priority") {
      if (!isStringList(value)) {
        throw new HttpError(400, `'${key}' has to be an array of strings`);
      }
    } else {
      throw new HttpError(400, `unknown key '${key}' (allowed: ${FIELDS.join(", ")}, priority)`);
    }

    query[key] = value;
  }

  const priority = (query.priority ?? []) as string[];

  const unknown = priority.find((name) => !FIELDS.includes(name));

  if (unknown !== undefined) {
    throw new HttpError(400, `'priority' has unknown element '${unknown}' (allowed: ${FIELDS.join(", ")})`);
  }

  if (new Set(priority).size !== priority.length) {
    throw new HttpError(400, "'priority' can't have the same element more than once");
  }

  return query;
}

export default async function search(req: Request, res: Response) {
  try {
    // realpath, throws (-> 500) when AGENTS_MD_SNIPPETS_DIR is not configured properly
    const snippetsDir = getSnippetsDir();

    const query = validateQuery(req.body);

    res.json(await runMatcher(snippetsDir, ["--search", sub(JSON.stringify(query))]));
  } catch (e) {
    sendError(res, e);
  }
}
