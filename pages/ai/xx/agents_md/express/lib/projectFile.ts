/**
 * Shared logic of the project CRUD handlers (../project/list.ts, get.ts, post.ts, put.ts, delete.ts).
 *
 * A project = one json file ${AGENTS_MD_STORAGE}/projects/${name}.json, where name is the normalised git url of the
 * repository (../../lib/projectName.ts): github.com:stopsopa__select-component.git.json
 *
 *   {
 *     "project_dir": "SPECIAL_web/SPECIAL_web",     // relative to AGENTS_MD_WORKDIR or absolute
 *     "md_files": [
 *       { "md_file": "AGENTS.md", "snippets": [] }, // relative to AGENTS_MD_WORKDIR / project_dir
 *       { "md_file": "docs/MY_FILE.md", "snippets": [] }
 *     ],
 *     // optional: command which opens a file of the project in an IDE (./openCommand.ts).
 *     // Not in the file: "open_in_ide_command" of ../../config.json is used (loadProject() returns it)
 *     "open_command": "code --goto \"$ABSOLUTE_PATH_TO_FILE:$LINE:$COLUMN\"",
 *     // only in a deleted project: "delete" never removes the file (../project/delete.ts), so the lists of snippets
 *     // survive and the project can be restored. For every endpoint such a project doesn't exist (404)
 *     "deleted": true
 *   }
 *
 * Env vars, read on every call (missing / wrong value fails only requests with 500, not the server on start):
 *   AGENTS_MD_STORAGE  - data directory of agents_md, relative to AGENTS_MD_WORKDIR or absolute. Fixed layout:
 *                              config.json - config of agents_md (./configFile.ts)
 *                              snippets/   - snippets (./snippetsDir.ts), has to exist
 *                              projects/   - json files of projects, created when missing
 *                              reports/    - reports of changed snippets + journal.json, created when missing
 *   AGENTS_MD_WORKDIR      - absolute path, base of relative "project_dir" and AGENTS_MD_STORAGE
 *
 *   const dir = getProjectsDir();
 *
 *   const file = projectFile(dir, name);                // HttpError 400 when name is not a name of a project
 *   const data = validateProject(req.body);             // HttpError 400, { project_dir, md_files }
 *   await writeProject(file, data);
 *   res.json(await loadProject(dir, name));             // HttpError 404, form of the response of all endpoints
 *
 * Only node, the matcher process is not involved.
 */
import crypto from "node:crypto";
import fs from "node:fs/promises";
import fsSync from "node:fs";
import path from "node:path";

import { denormaliseGitUrl, isProjectName } from "../../lib/projectName.ts";

import { HttpError } from "./snippetFile.ts";

import { defaultOpenCommand, validateOpenCommand } from "./openCommand.ts";

// data directory of agents_md: config.json, snippets/, projects/, reports/ (see the top comment)
export const MATCHER_DIR_ENV = "AGENTS_MD_STORAGE";

export const WORKDIR_ENV = "AGENTS_MD_WORKDIR";

// fixed names inside of AGENTS_MD_STORAGE - the matcher (../../matcher/src/main.rs) uses the same ones
export const CONFIG_FILE_NAME = "config.json";
export const SNIPPETS_DIR_NAME = "snippets";
export const PROJECTS_DIR_NAME = "projects";
// reports of changed snippets (matcher writes them, ../../CHANGE_SNIPPET_CONTENT.md) and journal.json
export const REPORTS_DIR_NAME = "reports";

export type MdFile = {
  md_file: string;
  snippets: string[];
};

export type ProjectData = {
  project_dir: string;
  md_files: MdFile[];
  // command which opens a file of the project in an IDE (./openCommand.ts). undefined: not set, the default is used
  open_command?: string;
};

// absolute AGENTS_MD_STORAGE (relative one is resolved from AGENTS_MD_WORKDIR), not checked for existence
export function getMatcherDir(): string {
  const value = process.env[MATCHER_DIR_ENV];

  if (typeof value !== "string" || value.trim() === "") {
    throw new Error(
      `env var ${MATCHER_DIR_ENV} is not set (data directory of agents_md: config.json, snippets, projects, reports)`
    );
  }

  // relative path is resolved from AGENTS_MD_WORKDIR (needed only then)
  return path.isAbsolute(value) ? value : path.resolve(getWorkdir(), value);
}

// absolute ${AGENTS_MD_STORAGE}/projects, created when missing
export function getProjectsDir(): string {
  const dir = path.join(getMatcherDir(), PROJECTS_DIR_NAME);

  fsSync.mkdirSync(dir, { recursive: true });

  return dir;
}

// absolute ${AGENTS_MD_STORAGE}/reports, created when missing
export function getReportsDir(): string {
  const dir = path.join(getMatcherDir(), REPORTS_DIR_NAME);

  fsSync.mkdirSync(dir, { recursive: true });

  return dir;
}

export function getWorkdir(): string {
  const value = process.env[WORKDIR_ENV];

  if (typeof value !== "string" || value.trim() === "") {
    throw new Error(`env var ${WORKDIR_ENV} is not set (absolute path, base of relative paths)`);
  }

  if (!path.isAbsolute(value)) {
    throw new Error(`env var ${WORKDIR_ENV}=>${value}< has to be an absolute path`);
  }

  return value;
}

// absolute path of the json file of a project. name has no "/" (isProjectName), so it can't leave the directory
export function projectFile(projectsDir: string, name: unknown): string {
  if (!isProjectName(name)) {
    throw new HttpError(400, "'name' is not a name of a project, expected form: github.com:owner__repo.git");
  }

  return path.join(projectsDir, `${name}.json`);
}

export async function exists(file: string): Promise<boolean> {
  return fs.stat(file).then(
    () => true,
    () => false
  );
}

/**
 * Validates json payload of create / update: { project_dir, md_files: [{ md_file, snippets }] }.
 *   project_dir - not empty, one line. Relative (to AGENTS_MD_WORKDIR) or absolute
 *   md_files    - optional array. md_file: relative, ends with .md, no empty / "." / ".." segment, distinct.
 *                 snippets: optional array of strings ([] when not sent)
 *   open_command - optional. When sent: not empty, with $ABSOLUTE_PATH_TO_FILE, $LINE and $COLUMN (./openCommand.ts)
 */
export function validateProject(payload: any): ProjectData {
  const project_dir = payload?.project_dir;

  if (typeof project_dir !== "string" || project_dir.trim() === "") {
    throw new HttpError(400, "'project_dir' is required");
  }

  if (/[\r\n]/.test(project_dir)) {
    throw new HttpError(400, "'project_dir' can't contain new line");
  }

  const raw = payload?.md_files ?? [];

  if (!Array.isArray(raw)) {
    throw new HttpError(400, "'md_files' has to be an array");
  }

  const md_files: MdFile[] = [];

  for (const row of raw) {
    const md_file: string = typeof row?.md_file === "string" ? row.md_file.trim() : "";

    if (md_file === "") {
      throw new HttpError(400, "'md_files[].md_file' is required");
    }

    if (!md_file.endsWith(".md")) {
      throw new HttpError(400, `'md_files[].md_file' >${md_file}< has to end with .md`);
    }

    if (path.isAbsolute(md_file) || /[\r\n\\]/.test(md_file)) {
      throw new HttpError(400, `'md_files[].md_file' >${md_file}< has to be relative to the directory of the project`);
    }

    if (md_file.split("/").some((segment) => segment === "" || segment === "." || segment === "..")) {
      throw new HttpError(400, `'md_files[].md_file' >${md_file}< can't contain empty, '.' or '..' segments`);
    }

    if (md_files.some((existing) => existing.md_file === md_file)) {
      throw new HttpError(400, `'md_files[].md_file' >${md_file}< is listed more than once`);
    }

    const snippets = row.snippets ?? [];

    if (!Array.isArray(snippets) || snippets.some((snippet) => typeof snippet !== "string")) {
      throw new HttpError(400, `'md_files[].snippets' of >${md_file}< has to be an array of strings`);
    }

    md_files.push({ md_file, snippets });
  }

  const data: ProjectData = { project_dir: project_dir.trim(), md_files };

  // key added only when it was sent: a json file without it stays without it (the default of config.json is used)
  if (payload?.open_command !== undefined && payload?.open_command !== null) {
    data.open_command = validateOpenCommand(payload.open_command, "'open_command'");
  }

  return data;
}

// is it the json file of a deleted project ("deleted": true). No file / invalid json: false
export async function isDeleted(file: string): Promise<boolean> {
  try {
    return JSON.parse(await fs.readFile(file, "utf8"))?.deleted === true;
  } catch {
    return false;
  }
}

export async function writeProject(file: string, data: ProjectData) {
  await fs.writeFile(file, `${JSON.stringify(data, null, 2)}\n`);
}

/**
 * Reads a project from the disk and returns it in the form all project endpoints respond with:
 * content of the json + name, both forms of the git url and project_dir resolved against AGENTS_MD_WORKDIR.
 *
 * Deleted project: 404 with "deleted": true in the response, unless withDeleted - used only to show its data
 * before it is restored (../project/get.ts ?deleted=true).
 */
export async function loadProject(projectsDir: string, name: unknown, withDeleted = false) {
  const file = projectFile(projectsDir, name);

  let content: string;
  try {
    content = await fs.readFile(file, "utf8");
  } catch {
    throw new HttpError(404, "project not found");
  }

  let data: ProjectData;
  let deleted: boolean;
  try {
    const json = JSON.parse(content);

    deleted = json?.deleted === true;

    data = validateProject(json);
  } catch (e) {
    throw new HttpError(422, `project >${name}< - invalid json file: ${(e as Error).message}`);
  }

  if (deleted && !withDeleted) {
    throw new HttpError(404, `project >${name}< is deleted`, { deleted: true });
  }

  return {
    name: name as string,
    ssh: denormaliseGitUrl(name as string, "ssh"),
    https: denormaliseGitUrl(name as string, "https"),
    project_dir: data.project_dir,
    // absolute project_dir is returned as it is
    project_dir_abs: path.resolve(getWorkdir(), data.project_dir),
    md_files: data.md_files,
    // always filled: the one of the json file, or the default of config.json for a project which has none
    open_command: data.open_command ?? defaultOpenCommand(),
    // true: the json file has no command, the default above is used
    open_command_default: data.open_command === undefined,
    // true only with withDeleted
    deleted,
  };
}

/**
 * Absolute path of one md file of a project (../project/mdFileGet.ts, mdFilePut.ts).
 * Only md files listed in "md_files" of the project are accepted (HttpError 400 for anything else), and those
 * are validated by validateProject() (relative, no "..", end with .md) - so nothing else can be read / written.
 *
 *   const { md_file, md_file_abs } = await resolveMdFile(getProjectsDir(), name, "docs/MY_FILE.md");
 *
 * "snippets" of that md file (as stored in the json of the project) are returned too.
 */
export async function resolveMdFile(projectsDir: string, name: unknown, md_file: unknown) {
  const project = await loadProject(projectsDir, name);

  const found = project.md_files.find((row) => row.md_file === md_file);

  if (!found) {
    throw new HttpError(400, `'md_file' >${md_file}< is not listed in md_files of the project >${project.name}<`);
  }

  return {
    name: project.name,
    md_file: found.md_file,
    md_file_abs: path.join(project.project_dir_abs, found.md_file),
    snippets: found.snippets,
  };
}

/**
 * Replaces "snippets" of one md file in the json of a project, the rest of the json stays as it is
 * (../project/mdFilePut.ts - saved together with the content of the md file).
 * md file not listed in "md_files" yet: it is added.
 *
 *   await writeMdFileSnippets(getProjectsDir(), name, "AGENTS.md", ["css/nesting.md", "node_js/strip.md"]);
 */
export async function writeMdFileSnippets(projectsDir: string, name: unknown, md_file: string, snippets: string[]) {
  const project = await loadProject(projectsDir, name);

  const found = project.md_files.find((row) => row.md_file === md_file);

  if (found) {
    found.snippets = snippets;
  } else {
    project.md_files.push({ md_file, snippets });
  }

  await writeProject(projectFile(projectsDir, name), {
    project_dir: project.project_dir,
    md_files: project.md_files,
    // a project without its own command stays without it
    ...(project.open_command_default ? {} : { open_command: project.open_command }),
  });
}

/**
 * md5 (hex) of a content - the "version" of an md file in GET / PUT /agents_md/project/md_file
 * (../ENDPOINTS.md "Save sequence").
 *
 *   md5("abc")                        // "900150983cd24fb0d6963f7d28e17f72"
 *   md5(await fs.readFile(file))      // Buffer: of the bytes on the disk
 */
export function md5(content: string | Buffer): string {
  return crypto.createHash("md5").update(content).digest("hex");
}
