/**
 * Router with all agents_md endpoints, mounted in server.ts under /agents_md:
 *
 *   app.use("/agents_md", agentsMdRouter);
 *
 * Endpoints are documented in endpoints.md
 */
import express from "express";

import matcher from "./matcher.ts";
import snippet from "./snippet.ts";

const router = express.Router({ caseSensitive: true, strict: true });

// run matcher against one *.md file, see matcher.ts
router.get("/matcher", matcher);
router.post("/matcher", matcher);

// read one snippet from ../snippets (no way out of that directory), see snippet.ts
router.get("/snippet", snippet);
router.post("/snippet", snippet);

export default router;
