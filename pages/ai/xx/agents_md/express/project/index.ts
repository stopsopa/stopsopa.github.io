/**
 * Router with CRUD of projects (json files in AGENTS_MD_PROJECTS_DIR), one module per http verb.
 * Used by ../index.ts: router.use(projectRouter), so paths here are relative to /agents_md.
 *
 *   GET    /agents_md/project/list   all projects  list.ts
 *
 *   GET    /agents_md/project   read    get.ts
 *   POST   /agents_md/project   create  post.ts
 *   PUT    /agents_md/project   update  put.ts
 *   DELETE /agents_md/project   delete  delete.ts
 *
 *   GET    /agents_md/project/md_file   content of one md file of a project        mdFileGet.ts
 *   PUT    /agents_md/project/md_file   save content of one md file of a project   mdFilePut.ts
 *
 * Shared logic: ../lib/projectFile.ts. Only node, the matcher process is not involved.
 * Documented in ../ENDPOINTS.md "Projects"
 */
import express from "express";

import list from "./list.ts";
import get from "./get.ts";
import post from "./post.ts";
import put from "./put.ts";
import del from "./delete.ts";
import mdFileGet from "./mdFileGet.ts";
import mdFilePut from "./mdFilePut.ts";

const router = express.Router({ caseSensitive: true, strict: true });

router.get("/project/list", list);

router.get("/project", get);

router.post("/project", post);

router.put("/project", put);

router.delete("/project", del);

router.get("/project/md_file", mdFileGet);

router.put("/project/md_file", mdFilePut);

export default router;
