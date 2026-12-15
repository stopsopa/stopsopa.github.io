/**
 * POST /agents_md/project/open - opens one md file of a project in an IDE, at a line and a column:
 * runs the command of that project ("open_command" of its json file, default: "open_in_ide_command" of
 * ../../config.json) on the machine of the server - which is the machine of the user, it is a local dev server.
 * The button "open in IDE" of the UI calls it.
 *
 *   POST /agents_md/project/open
 *   {"name": "github.com:stopsopa__play-app.git", "md_file": "AGENTS.md", "line": 10, "column": 1}
 *     -> {"opened": true, "command": ["/Users/me/.../bin/code", "--folder-uri", "file:///abs/play-app",
 *                                     "--goto", "/abs/play-app/AGENTS.md:10:1"],
 *         "command_text": "\"/Users/me/.../bin/code\" --folder-uri \"file:///abs/play-app\" --goto \"/abs/play-app/AGENTS.md:10:1\""}
 *         (every value in double quotes - a path with a space stays one argument when the line is pasted)
 *
 *   # the same + "dryrun": true - nothing is started, only the command which would be: for the UI to show it
 *   # and to copy it to the clipboard ("command_text": one line to paste to a terminal).
 *   # An md file of a project doesn't have to exist for it (the repository may be not cloned yet): the UI shows
 *   # the command and the button anyway, the real request - when the button is pressed - checks the file.
 *   {"name": "github.com:stopsopa__play-app.git", "md_file": "AGENTS.md", "line": 10, "column": 1, "dryrun": true}
 *     -> {"opened": false, "command": [...], "command_text": "..."}
 *
 * Instead of "name" + "md_file": "file" - absolute path of a file of a report (update.sh, old.md ... of
 * ../../CHANGE_SNIPPET_CONTENT.md). It has to exist and to be inside of AGENTS_MD_STORAGE/reports (real paths, so no
 * ".." and no symlink leads out of it). No project is involved: the default command of config.json is used, with
 * the directory of that file as the directory of the "project" ($AGENTS_MD_WORKDIR/$project_dir).
 *
 *   {"file": "/abs/reports/2026-12-13_10-15-02_css__nesting/update.sh"}
 *
 * Instead of all of the above: "config": true - opens config.json of agents_md (${AGENTS_MD_STORAGE}/config.json,
 * ../lib/configFile.ts) with the default command of config.json. The directory AGENTS_MD_STORAGE plays the role of
 * the directory of the "project". Button next to the header of the UI (../../ui/ConfigOpen.tsx).
 *
 *   {"config": true}
 *
 * Or "snippet": path of a snippet relative to AGENTS_MD_STORAGE/snippets (as the UI lists it) - opens that snippet
 * with the default command of config.json, AGENTS_MD_STORAGE as the directory of the "project" (the IDE opens the
 * whole storage with the snippet in front). The snippet has to exist, its real path has to stay inside of
 * AGENTS_MD_STORAGE/snippets (../lib/snippetFile.ts resolveExisting()). Button in the column "snippet" of the
 * tab "Snippets" (../../ui/SearchTab.tsx).
 *
 *   {"snippet": "style/react.md"}
 *
 * What can be executed is limited by what is validated:
 *   - the command is never taken from the request: only from the json file of the project / config.json
 *   - "md_file" has to be one of "md_files" of the project (../lib/projectFile.ts resolveMdFile()) and the file
 *     has to exist - so $ABSOLUTE_PATH_TO_FILE is always a path of an existing md file of that project
 *     ("file": an existing file inside of AGENTS_MD_STORAGE/reports, "config": the existing config.json).
 *     Nothing else on the disk can be opened
 *   - "line" and "column" have to match /^\d+$/ (number or string), not sent: 1
 *   - no shell: the command is split into arguments and the program is started directly
 *     (../lib/openCommand.ts openArgs())
 *
 * The program is started DETACHED: own process group, no stdio shared with the server, not waited for (unref).
 * Stopping the server doesn't stop what it started (the IDE). The response is sent when the program has started
 * ("spawn" of node), or 500 when it could not be started (not found, no permission).
 *
 * Documented in ../ENDPOINTS.md
 */
import fs from "node:fs";
import path from "node:path";

import { spawn } from "node:child_process";

import type { Request, Response } from "express";

import {
  getMatcherDir,
  getProjectsDir,
  getReportsDir,
  getWorkdir,
  loadProject,
  resolveMdFile,
} from "../lib/projectFile.ts";
import { configFile } from "../lib/configFile.ts";
import { getSnippetsDir } from "../lib/snippetsDir.ts";
import { defaultOpenCommand, openArgs, shellLine, type OpenValues } from "../lib/openCommand.ts";
import { HttpError, resolveExisting, sendError } from "../lib/snippetFile.ts";

// "line" / "column" of the request -> digits as a string. Not sent: "1"
function position(value: unknown, name: string): string {
  if (value === undefined || value === null) {
    return "1";
  }

  const text = String(value);

  if ((typeof value !== "number" && typeof value !== "string") || !/^\d+$/.test(text)) {
    throw new HttpError(400, `'${name}' has to match /^\\d+$/, got >${text}<`);
  }

  return text;
}

/**
 * "file" of the request: a file of a report. Returns the command to use and the values of its placeholders.
 * HttpError 400 when it is not an absolute path inside of AGENTS_MD_STORAGE/reports, 404 when it doesn't exist.
 */
function reportFile(file: unknown, line: string, column: string): { command: string; values: OpenValues } {
  if (typeof file !== "string" || !path.isAbsolute(file)) {
    throw new HttpError(400, "'file' has to be an absolute path of a file inside of AGENTS_MD_STORAGE/reports");
  }

  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) {
    throw new HttpError(404, `file doesn't exist: ${file}`);
  }

  // real paths on both sides: ".." and symlinks can't lead out of the directory of reports
  const real = fs.realpathSync(file);

  const reports = fs.realpathSync(getReportsDir());

  if (!real.startsWith(reports + path.sep)) {
    throw new HttpError(400, `'file' >${file}< is not inside of AGENTS_MD_STORAGE/reports (${reports})`);
  }

  const workdir = getWorkdir();

  // the directory of the file plays the role of the directory of the project
  const dir = path.dirname(real);

  return {
    command: defaultOpenCommand(),
    values: { file: real, line, column, workdir, project_dir: path.relative(workdir, dir), project_dir_abs: dir },
  };
}

/**
 * "config": true of the request: config.json of agents_md. Returns the command to use and the values of its
 * placeholders. HttpError 404 when the file doesn't exist.
 */
function configTarget(line: string, column: string): { command: string; values: OpenValues } {
  const file = configFile();

  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) {
    throw new HttpError(404, `config file doesn't exist: ${file}`);
  }

  const workdir = getWorkdir();

  // AGENTS_MD_STORAGE plays the role of the directory of the project
  const dir = getMatcherDir();

  return {
    command: defaultOpenCommand(),
    values: { file, line, column, workdir, project_dir: path.relative(workdir, dir), project_dir_abs: dir },
  };
}

/**
 * "snippet" of the request: path of a snippet relative to AGENTS_MD_STORAGE/snippets. Returns the command to use and
 * the values of its placeholders. HttpError 400 when it leads out of the snippets directory, 404 when it doesn't exist.
 */
async function snippetTarget(
  snippet: unknown,
  line: string,
  column: string
): Promise<{ command: string; values: OpenValues }> {
  const file = await resolveExisting(getSnippetsDir(), snippet);

  const workdir = getWorkdir();

  // AGENTS_MD_STORAGE plays the role of the directory of the project
  const dir = getMatcherDir();

  return {
    command: defaultOpenCommand(),
    values: { file, line, column, workdir, project_dir: path.relative(workdir, dir), project_dir_abs: dir },
  };
}

// "name" + "md_file" of the request: an md file of a project. HttpError 400 / 404, see the top comment
async function projectMdFile(
  name: unknown,
  md_file: unknown,
  line: string,
  column: string,
  // true ("dryrun" of the request): the md file doesn't have to exist, only the command is built
  dryrun: boolean
): Promise<{ command: string; values: OpenValues }> {
  const projectsDir = getProjectsDir();

  // 400 when md_file is not listed in md_files of the project, 404 when there is no such project
  const { md_file_abs } = await resolveMdFile(projectsDir, name, md_file);

  if (!dryrun && (!fs.existsSync(md_file_abs) || !fs.statSync(md_file_abs).isFile())) {
    throw new HttpError(404, `md file doesn't exist: ${md_file_abs}`);
  }

  const project = await loadProject(projectsDir, name);

  return {
    command: project.open_command,
    values: {
      file: md_file_abs,
      line,
      column,
      workdir: getWorkdir(),
      project_dir: project.project_dir,
      project_dir_abs: project.project_dir_abs,
    },
  };
}

export default async function open(req: Request, res: Response) {
  try {
    const { name, md_file, file, config, snippet } = req.body ?? {};

    const line = position(req.body?.line, "line");
    const column = position(req.body?.column, "column");

    // "config": config.json of agents_md, "file": a file of a report, "snippet": a snippet,
    // otherwise an md file of a project
    let target: { command: string; values: OpenValues };

    if (config === true) {
      target = configTarget(line, column);
    } else if (file !== undefined && file !== null) {
      target = reportFile(file, line, column);
    } else if (snippet !== undefined && snippet !== null) {
      target = await snippetTarget(snippet, line, column);
    } else {
      target = await projectMdFile(name, md_file, line, column, req.body?.dryrun === true);
    }

    const { command, values } = target;

    const [program, ...args] = openArgs(command, values);

    const answer = { command: [program, ...args], command_text: shellLine([program, ...args]) };

    // everything was validated the same way, nothing is started
    if (req.body?.dryrun === true) {
      res.json({ opened: false, ...answer });

      return;
    }

    // detached + ignored stdio + unref: the server is not the one the program depends on, see the top comment
    const child = spawn(program, args, { detached: true, stdio: "ignore" });

    child.once("error", (e) => {
      sendError(res, new Error(`can't start >${program}<: ${e.message}`));
    });

    child.once("spawn", () => {
      child.unref();

      res.json({ opened: true, ...answer });
    });
  } catch (e) {
    sendError(res, e);
  }
}
