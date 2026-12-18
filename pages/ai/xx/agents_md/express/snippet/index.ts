/**
 * Router with CRUD of snippets from AGENTS_MD_STORAGE/snippets, one module per http verb.
 * Used by ../index.ts: router.use(snippetRouter), so paths here are relative to /agents_md.
 *
 *   GET    /agents_md/snippet   read    get.ts
 *   POST   /agents_md/snippet   create  post.ts
 *   PUT    /agents_md/snippet   update  put.ts
 *   DELETE /agents_md/snippet   delete  delete.ts
 *
 *   POST   /agents_md/snippet/search   ranking against a query  search.ts
 *   GET    /agents_md/snippet/tags     all tags                 tags.ts
 *   GET    /agents_md/snippet/dirs     directories by a phrase  dirs.ts
 *   GET    /agents_md/snippet/paths    suggestions of "file"    paths.ts
 *
 *   POST   /agents_md/snippet/add_to_projects   append to md files of projects + list it (matcher)  addToProjects.ts
 *   POST   /agents_md/snippet/remove_from_projects   cut out of md files of projects + unlist it (matcher)  removeFromProjects.ts
 *
 * Shared logic: ../lib/snippetFile.ts. Documented in ../ENDPOINTS.md
 */
import express from "express";

import get from "./get.ts";
import post from "./post.ts";
import put from "./put.ts";
import del from "./delete.ts";
import search from "./search.ts";
import tags from "./tags.ts";
import dirs from "./dirs.ts";
import paths from "./paths.ts";
import addToProjects from "./addToProjects.ts";
import removeFromProjects from "./removeFromProjects.ts";

const router = express.Router({ caseSensitive: true, strict: true });

router.get("/snippet", get);

router.post("/snippet", post);

router.put("/snippet", put);

router.delete("/snippet", del);

router.post("/snippet/search", search);

router.get("/snippet/tags", tags);

router.get("/snippet/dirs", dirs);

router.get("/snippet/paths", paths);

router.post("/snippet/add_to_projects", addToProjects);

router.post("/snippet/remove_from_projects", removeFromProjects);

export default router;
