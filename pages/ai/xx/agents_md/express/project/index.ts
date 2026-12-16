/**
 * Router with CRUD of projects (json files in AGENTS_MD_STORAGE/projects), one module per http verb.
 * Used by ../index.ts: router.use(projectRouter), so paths here are relative to /agents_md.
 *
 *   GET    /agents_md/project/list   all projects  list.ts
 *   GET    /agents_md/project/sync   md files of one project in sync with their snippets (matcher)  sync.ts
 *   POST   /agents_md/project/search fuzzy search of projects: name, project_dir, md_files, snippets (matcher)  search.ts
 *
 *   GET    /agents_md/project   read    get.ts
 *   POST   /agents_md/project   create  post.ts
 *   PUT    /agents_md/project   update  put.ts
 *   DELETE /agents_md/project   mark as deleted (matcher)  delete.ts
 *
 *   GET    /agents_md/project/md_file   content of one md file of a project        mdFileGet.ts
 *   PUT    /agents_md/project/md_file   save content of one md file of a project   mdFilePut.ts
 *
 *   POST   /agents_md/project/open      open one md file of a project in an IDE (runs "open_command")  open.ts
 *
 * Shared logic: ../lib/projectFile.ts. Only node, except list.ts with ?sync=1, sync.ts, search.ts and delete.ts: they ask the
 * matcher process.
 * Documented in ../ENDPOINTS.md "Projects"
 */
import express from "express";

import list from "./list.ts";
import sync from "./sync.ts";
import search from "./search.ts";
import get from "./get.ts";
import post from "./post.ts";
import put from "./put.ts";
import del from "./delete.ts";
import mdFileGet from "./mdFileGet.ts";
import mdFilePut from "./mdFilePut.ts";
import open from "./open.ts";

const router = express.Router({ caseSensitive: true, strict: true });

router.get("/project/list", list);

router.get("/project/sync", sync);

router.post("/project/search", search);

router.get("/project", get);

router.post("/project", post);

router.put("/project", put);

router.delete("/project", del);

router.get("/project/md_file", mdFileGet);

router.put("/project/md_file", mdFilePut);

router.post("/project/open", open);

export default router;
