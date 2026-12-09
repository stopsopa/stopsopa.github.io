/**
 * Router with CRUD of snippets from AGENTS_MD_SNIPPETS_DIR, one module per http verb.
 * Used by ../index.ts: router.use(snippetRouter), so paths here are relative to /agents_md.
 *
 *   GET    /agents_md/snippet   read    get.ts
 *   POST   /agents_md/snippet   create  post.ts
 *   PUT    /agents_md/snippet   update  put.ts
 *   DELETE /agents_md/snippet   delete  delete.ts
 *
 * Shared logic: ../lib/snippetFile.ts. Documented in ../ENDPOINTS.md
 */
import express from "express";

import get from "./get.ts";
import post from "./post.ts";
import put from "./put.ts";
import del from "./delete.ts";

const router = express.Router({ caseSensitive: true, strict: true });

router.get("/snippet", get);

router.post("/snippet", post);

router.put("/snippet", put);

router.delete("/snippet", del);

export default router;
