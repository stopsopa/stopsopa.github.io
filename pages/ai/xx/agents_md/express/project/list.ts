/**
 * GET /agents_md/project/list - all projects from AGENTS_MD_STORAGE/projects, sorted by name.
 *
 *   { "list": [{ name, ssh, https, project_dir, project_dir_abs, md_files }], "errors": [] }
 *
 * Files which are not projects (name is not a normalised git url + ".json") are skipped,
 * invalid json files are listed in "errors". Deleted projects ("deleted": true) are skipped.
 *
 * GET /agents_md/project/list?sync=1 - also: is every md file of every project in sync with its "snippets" list
 * (cmd "projects" of the matcher process, which keeps json files of projects in memory - ../../matcher/MATCHER.md
 * "Projects"). Added to every project of "list":
 *
 *   in_sync - true: all md files in sync, false: something to correct, null: matcher didn't say (see sync_error)
 *   sync    - [{ md_file, md_file_abs, exists, in_sync, missing, extra, conflicts, error }] | null
 *
 * and at the top level: "threshold" (similarity_threshold_percentage used) and "sync_error" (message | null) -
 * the list is returned also when matcher fails.
 *
 * Documented in ../ENDPOINTS.md
 */
import fs from "node:fs/promises";

import type { Request, Response } from "express";

import { isProjectName } from "../../lib/projectName.ts";

import { matcherRequest } from "../lib/matcherClient.ts";
import { getProjectsDir, loadProject } from "../lib/projectFile.ts";
import { HttpError, sendError } from "../lib/snippetFile.ts";

export default async function list(req: Request, res: Response) {
  try {
    const projectsDir = getProjectsDir();

    const names = (await fs.readdir(projectsDir))
      .filter((file) => file.endsWith(".json"))
      .map((file) => file.slice(0, -".json".length))
      .filter(isProjectName)
      .sort();

    const list: Awaited<ReturnType<typeof loadProject>>[] = [];

    const errors: string[] = [];

    for (const name of names) {
      try {
        list.push(await loadProject(projectsDir, name));
      } catch (e) {
        const deleted = e instanceof HttpError && e.extra.deleted === true;

        // deleted project: not an error, it is just not listed
        if (!deleted) {
          errors.push((e as Error).message);
        }
      }
    }

    // ?exclude_missing=1: without projects whose directory doesn't exist (repository not cloned on this machine).
    // Filtered by matcher (cmd "projects" with "exclude_missing"), so it needs matcher also without ?sync=1
    const excludeMissing = req.query.exclude_missing === "1";

    if (req.query.sync === undefined && !excludeMissing) {
      res.json({ list, errors });

      return;
    }

    // sync of md files from matcher, merged by name. Failure of matcher doesn't fail the list
    let sync_error: string | null = null;
    let threshold: number | null = null;
    const byName = new Map<string, any>();

    try {
      const answer = await matcherRequest({ cmd: "projects", exclude_missing: excludeMissing });

      threshold = answer.threshold;

      for (const project of answer.projects) {
        byName.set(project.name, project);
      }
    } catch (e) {
      sync_error = (e as Error).message;
    }

    res.json({
      // exclude_missing: only projects matcher has returned (it left out the not cloned ones). Matcher didn't
      // answer: nothing can be excluded, the whole list is returned with "sync_error"
      list: list
        .filter((project) => !excludeMissing || sync_error !== null || byName.has(project.name))
        .map((project) => {
          const found = byName.get(project.name);

          // cloned: false - the directory of the project doesn't exist (repository not cloned on this machine):
          // in_sync is null then (unknown), it is not "not in sync". null: matcher didn't answer / invalid project
          return {
            ...project,
            in_sync: found?.in_sync ?? null,
            cloned: found?.cloned ?? null,
            sync: found?.md_files ?? null,
          };
        }),
      errors,
      threshold,
      sync_error,
    });
  } catch (e) {
    sendError(res, e);
  }
}
