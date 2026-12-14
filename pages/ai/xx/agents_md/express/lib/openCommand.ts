/**
 * "Open in IDE": the command of a project which opens one of its files in an IDE at a given line and column.
 * Stored in the json file of the project ("open_command", ./projectFile.ts), executed by
 * POST /agents_md/project/open (../project/open.ts) when a button is pressed in the UI.
 *
 * The command is a template, written the way it would be typed in a terminal (quotes, "\" + new line to continue):
 *
 *   "/Users/me/Visual Studio Code.app/Contents/Resources/app/bin/code" \
 *         --folder-uri "file://$AGENTS_MD_WORKDIR/$project_dir" \
 *         --goto "$ABSOLUTE_PATH_TO_FILE:$LINE:$COLUMN"
 *
 * Placeholders:
 *   $ABSOLUTE_PATH_TO_FILE        required - absolute path of the file to open
 *   $LINE                         required - line, 1-based
 *   $COLUMN                       required - column, 1-based
 *   $AGENTS_MD_WORKDIR            optional - value of that env var
 *   $project_dir                  optional - "project_dir" of the json file of the project
 *     "$AGENTS_MD_WORKDIR/$project_dir" together = absolute directory of the project, so one default command
 *     fits all projects. Written exactly like that it is replaced as a whole with the resolved directory - right
 *     also for a project whose "project_dir" is an absolute path.
 *
 * Default for a project which has no command yet (all existing ones) and for a new one: "open_in_ide_command" of
 * ../../config.json (AGENTS_MD_MATCHER_DIR/config.json, read again on every call).
 *
 *   missingPlaceholders('code --goto "$ABSOLUTE_PATH_TO_FILE"')   // ["$LINE", "$COLUMN"]
 *   defaultOpenCommand()                                          // "open_in_ide_command" of config.json, throws when wrong
 *   openArgs(command, { file: "/w/app/AGENTS.md", line: "10", column: "1", workdir: "/w", project_dir: "app", project_dir_abs: "/w/app" })
 *     // ["/Users/me/.../bin/code", "--folder-uri", "file:///w/app", "--goto", "/w/app/AGENTS.md:10:1"]
 *
 * NO SHELL is involved: the template is split into arguments here (splitCommand()), placeholders are replaced
 * inside of every argument and the program is started directly with that list. So a value of a placeholder can
 * never become another argument or another command, whatever characters a path has.
 */
import { configFile, readConfig } from "./configFile.ts";

import { HttpError } from "./snippetFile.ts";

// have to be in every command
export const REQUIRED_PLACEHOLDERS = ["$ABSOLUTE_PATH_TO_FILE", "$LINE", "$COLUMN"];

// optional ones, see the top comment
const WORKDIR_PLACEHOLDER = "$AGENTS_MD_WORKDIR";
const PROJECT_DIR_PLACEHOLDER = "$project_dir";

// key of ../../config.json with the default command
export const CONFIG_KEY = "open_in_ide_command";

// required placeholders which are not in the command, in the order of REQUIRED_PLACEHOLDERS
export function missingPlaceholders(command: string): string[] {
  return REQUIRED_PLACEHOLDERS.filter((placeholder) => !command.includes(placeholder));
}

/**
 * Validates a command (of a request, of a json file, of config.json): not empty string with all required
 * placeholders. Returns it as it is (new lines and indentation are a part of how the user wrote it).
 * `what` names the value in the message. Throws HttpError 400.
 */
export function validateOpenCommand(command: unknown, what: string): string {
  if (typeof command !== "string" || command.trim() === "") {
    throw new HttpError(400, `${what} is required (command which opens a file in an IDE)`);
  }

  const missing = missingPlaceholders(command);

  if (missing.length > 0) {
    throw new HttpError(400, `${what} has to contain ${missing.join(", ")}`);
  }

  return command;
}

// "open_in_ide_command" of config.json. Throws Error (-> 500) when the config can't be read or the value is wrong
export function defaultOpenCommand(): string {
  const json = readConfig();

  try {
    return validateOpenCommand(json[CONFIG_KEY], `'${CONFIG_KEY}' of ${configFile()}`);
  } catch (e) {
    // wrong config is a problem of the server, not of the request
    throw new Error((e as Error).message);
  }
}

/**
 * Splits a command into arguments the way a shell would, without running one:
 *   - arguments are separated by whitespace (also new lines)
 *   - "double quotes": one argument, \" and \\ inside are " and \
 *   - 'single quotes': one argument, nothing is special inside
 *   - \ + new line: continuation of the line (removed), \ + other character outside of quotes: that character
 * Nothing else of a shell exists here: no variables, no $(...), no pipes, no globs.
 *
 *   splitCommand('"/a b/code" \\\n  --goto "x:1"')   // ["/a b/code", "--goto", "x:1"]
 *
 * Throws HttpError 400 for a quote which is not closed.
 */
export function splitCommand(command: string): string[] {
  const args: string[] = [];

  let current = "";

  // an argument was started (also an empty one: "")
  let started = false;

  let quote: '"' | "'" | null = null;

  for (let i = 0; i < command.length; i++) {
    const c = command[i];

    if (quote === "'") {
      if (c === "'") {
        quote = null;
      } else {
        current += c;
      }
    } else if (quote === '"') {
      if (c === '"') {
        quote = null;
      } else if (c === "\\" && (command[i + 1] === '"' || command[i + 1] === "\\")) {
        current += command[++i];
      } else {
        current += c;
      }
    } else if (c === "'" || c === '"') {
      quote = c;
      started = true;
    } else if (c === "\\" && i + 1 < command.length) {
      const next = command[++i];

      // "\" + new line (also \r\n) continues the line: both are dropped
      if (next === "\r" && command[i + 1] === "\n") {
        i++;
      } else if (next !== "\n") {
        current += next;
        started = true;
      }
    } else if (/\s/.test(c)) {
      if (started) {
        args.push(current);
      }

      current = "";
      started = false;
    } else {
      current += c;
      started = true;
    }
  }

  if (quote !== null) {
    throw new HttpError(400, `command to open a file in an IDE has a quote (${quote}) which is not closed`);
  }

  if (started) {
    args.push(current);
  }

  return args;
}

/**
 * Program + arguments -> one line which does the same when pasted to a terminal.
 * EVERY argument goes in double quotes (with \ " $ and ` escaped), also the ones which would not need it today:
 * the line is copied, edited and reused, and a path which is safe now stops being safe the moment a directory
 * with a space in its name appears in it. Only names of options (--goto, -n) stay bare, to keep it readable.
 *
 *   shellLine(["/a b/code", "--goto", "/x/AGENTS.md:10:1"])   // "/a b/code" --goto "/x/AGENTS.md:10:1"
 */
export function shellLine(args: string[]): string {
  return args
    .map((arg) => (/^--?[A-Za-z0-9][A-Za-z0-9_-]*$/.test(arg) ? arg : `"${arg.replace(/[\\"$`]/g, "\\$&")}"`))
    .join(" ");
}

// values of the placeholders, already validated by the caller
export type OpenValues = {
  file: string;
  line: string;
  column: string;
  // AGENTS_MD_WORKDIR
  workdir: string;
  // "project_dir" of the json file of the project, as it is there (relative or absolute)
  project_dir: string;
  // the two above resolved: absolute directory of the project
  project_dir_abs: string;
};

/**
 * Command of a project -> program + arguments with the placeholders replaced (inside of every argument, after
 * the split - see the top comment). Throws HttpError 400 when the command is wrong.
 */
export function openArgs(command: string, values: OpenValues): string[] {
  validateOpenCommand(command, "'open_command' of the project");

  const args = splitCommand(command).map((arg) =>
    arg
      // the pair first, as a whole: right also when "project_dir" is absolute
      .split(`${WORKDIR_PLACEHOLDER}/${PROJECT_DIR_PLACEHOLDER}`)
      .join(values.project_dir_abs)
      .split(WORKDIR_PLACEHOLDER)
      .join(values.workdir)
      .split(PROJECT_DIR_PLACEHOLDER)
      .join(values.project_dir)
      .split("$ABSOLUTE_PATH_TO_FILE")
      .join(values.file)
      .split("$LINE")
      .join(values.line)
      .split("$COLUMN")
      .join(values.column)
  );

  if (args.length === 0 || args[0].trim() === "") {
    throw new HttpError(400, "command to open a file in an IDE has no program to run");
  }

  return args;
}
