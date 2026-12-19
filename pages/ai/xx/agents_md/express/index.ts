/**
 * Router with all agents_md endpoints, mounted in server.ts under /agents_md:
 *
 *   app.use("/agents_md", agentsMdRouter);
 *
 * All endpoints work on snippets from env var AGENTS_MD_STORAGE/snippets (see lib/snippetsDir.ts).
 *
 * Endpoints are documented in ENDPOINTS.md
 *
 * WARNING: loading this module is enough to stop the server. Every AGENTS_MD_* env var has to exist and make
 * sense (lib/envCheck.ts, ../CONTEXT.md "Env vars") - checked right here, when the module is evaluated, and
 * with any problem it throws with all of them listed. So a server which imports this router doesn't start
 * with a broken configuration of agents_md, instead of failing single requests with 500 later.
 *   - imports are evaluated before the body of server.ts (so before its dotenv.config()): .env of the root of
 *     the repository is loaded here first. Variables already in the environment are left alone.
 *   - exception: CI (env var CI, set by GitHub Actions). agents_md is a tool of a local machine - its directories
 *     (.env.pipeline points to paths of that machine) don't exist in the pipeline, and the server is needed there
 *     for tests of the rest of the site. In CI the problems are only printed, the endpoints answer 500.
 */
import path from "node:path";

import { fileURLToPath } from "node:url";

import express from "express";

import * as dotenv from "dotenv";

import { agentsMdEnvProblems } from "./lib/envCheck.ts";

import matcher from "./matcher.ts";
import matcherStatus from "./matcherStatus.ts";
import matcherStop from "./matcherStop.ts";
import matcherCompare from "./matcherCompare.ts";
import config from "./config.ts";
import prettierFormat from "./prettier.ts";
import snippet from "./snippet/index.ts";
import project from "./project/index.ts";
import git from "./git/index.ts";

// pages/ai/xx/agents_md/express -> root of the repository: its .env, base of relative AGENTS_MD_MATCHER_* paths
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "..");

// see WARNING at the top: all AGENTS_MD_* env vars are checked when this module is loaded
{
  const env = path.join(root, ".env");

  dotenv.config({ path: env });

  const problems = agentsMdEnvProblems(root);

  if (problems.length > 0) {
    const message = `agents_md express/index.ts error: wrong env vars (${env}):\n  ${problems.join("\n  ")}`;

    if (process.env.CI) {
      console.log(`${message}\n(CI: not fatal, /agents_md/... endpoints will answer 500)`);
    } else {
      throw new Error(message);
    }
  }
}

const router = express.Router({ caseSensitive: true, strict: true });

// run matcher against one *.md file, see matcher.ts
router.get("/matcher", matcher);
router.post("/matcher", matcher);

// is the matcher process running in the background, see matcherStatus.ts
router.get("/matcher/status", matcherStatus);

// stop the matcher process now (it ends with exit 1), see matcherStop.ts
router.post("/matcher/stop", matcherStop);

// how much a text changed (old vs new), scored by the algorithm of matcher, see matcherCompare.ts
router.post("/matcher/compare", matcherCompare);

// config.json of agents_md (the file of AGENTS_MD_STORAGE/config.json) for the browser, see config.ts
router.get("/config", config);

// format a text with prettier of this repository (prettier.config.cjs), nothing is written, see prettier.ts
router.post("/prettier", prettierFormat);

// CRUD of snippets from AGENTS_MD_STORAGE/snippets (no way out of that directory): GET, POST, PUT, DELETE /snippet,
// see snippet/index.ts
router.use(snippet);

// CRUD of projects (json files in AGENTS_MD_STORAGE/projects): GET /project/list, GET, POST, PUT, DELETE /project,
// and their fuzzy search: POST /project/search, see project/index.ts
router.use(project);

// git of the AGENTS_MD_STORAGE repository: GET /git/status, GET /git/diff, POST /git/stage, /git/unstage,
// /git/commit, /git/fetch, /git/pull, /git/push, GET /git/history, see git/index.ts
router.use(git);

export default router;
