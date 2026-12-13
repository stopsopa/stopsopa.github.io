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
 *   # and to copy it to the clipboard ("command_text": one line to paste to a terminal)
 *   {"name": "github.com:stopsopa__play-app.git", "md_file": "AGENTS.md", "line": 10, "column": 1, "dryrun": true}
 *     -> {"opened": false, "command": [...], "command_text": "..."}
 *
 * What can be executed is limited by what is validated:
 *   - the command is never taken from the request: only from the json file of the project / config.json
 *   - "md_file" has to be one of "md_files" of the project (../lib/projectFile.ts resolveMdFile()) and the file
 *     has to exist - so $ABSOLUTE_PATH_TO_FILE is always a path of an existing md file of that project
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

import { spawn } from "node:child_process";

import type { Request, Response } from "express";

import { getProjectsDir, getWorkdir, loadProject, resolveMdFile } from "../lib/projectFile.ts";
import { openArgs, shellLine } from "../lib/openCommand.ts";
import { HttpError, sendError } from "../lib/snippetFile.ts";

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

export default async function open(req: Request, res: Response) {
  try {
    const projectsDir = getProjectsDir();

    const { name, md_file } = req.body ?? {};

    const line = position(req.body?.line, "line");
    const column = position(req.body?.column, "column");

    // 400 when md_file is not listed in md_files of the project, 404 when there is no such project
    const { md_file_abs } = await resolveMdFile(projectsDir, name, md_file);

    if (!fs.existsSync(md_file_abs) || !fs.statSync(md_file_abs).isFile()) {
      throw new HttpError(404, `md file doesn't exist: ${md_file_abs}`);
    }

    const project = await loadProject(projectsDir, name);

    const [program, ...args] = openArgs(project.open_command, {
      file: md_file_abs,
      line,
      column,
      workdir: getWorkdir(),
      project_dir: project.project_dir,
      project_dir_abs: project.project_dir_abs,
    });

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
