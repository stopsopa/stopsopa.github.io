/**
 * Router with all agents_md endpoints, mounted in server.ts under /agents_md:
 *
 *   app.use("/agents_md", agentsMdRouter);
 *
 * All endpoints work on snippets from env var AGENTS_MD_SNIPPETS_DIR (see lib/snippetsDir.ts).
 *
 * Endpoints are documented in ENDPOINTS.md
 */
import express from "express";

import matcher from "./matcher.ts";
import matcherStatus from "./matcherStatus.ts";
import matcherStop from "./matcherStop.ts";
import matcherCompare from "./matcherCompare.ts";
import snippet from "./snippet/index.ts";
import project from "./project/index.ts";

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

// CRUD of snippets from AGENTS_MD_SNIPPETS_DIR (no way out of that directory): GET, POST, PUT, DELETE /snippet,
// see snippet/index.ts
router.use(snippet);

// CRUD of projects (json files in AGENTS_MD_PROJECTS_DIR): GET /project/list, GET, POST, PUT, DELETE /project,
// and their fuzzy search: POST /project/search, see project/index.ts
router.use(project);

export default router;
