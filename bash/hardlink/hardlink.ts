/**
 * hardlink.ts
 *
 * Keeps path B linked to path A for every "A <arrow> B" pair from a markdown config file.
 * Kind of link is always explicit - chosen by the arrow, never guessed:
 *
 *   A -> B     hardlink            (files only - hardlink to a directory is not possible)
 *   A ~> B     relative symlink    (file, or directory when path A ends with "/")
 *   A ~~> B    absolute symlink    (file, or directory when path A ends with "/")
 *
 * "?" right after the arrow ("->?", "~>?", "~~>?") makes the pair optional: skipped when path A doesn't exist
 * (path A which is only on some machines, e.g. config of an application not installed in CI).
 *
 * Full documentation (config format, rules for every arrow, options, examples) lives in ONE place - the help page:
 *   NODE_OPTIONS= node bash/hardlink/hardlink.ts --help          (text is in showHelp() below)
 *
 * Plan, history of decisions and list of tests:
 *   bash/hardlink/tests/PLAN.md
 *   CALL="node $(pwd)/bash/hardlink/hardlink.ts" /bin/bash bash/hardlink/tests/test.sh
 *
 * Pure bash port of this file (the same logic, messages and tests - keep both in sync):
 *   bash/hardlink/hardlink.sh
 *   CALL="/bin/bash $(pwd)/bash/hardlink/hardlink.sh" /bin/bash bash/hardlink/tests/test.sh
 *
 * Implementation notes (not interesting for the operator, so not in the help page):
 *   - Two phases: validation of all pairs (nothing is changed, all errors reported at once), then execution.
 *   - Existing path B is replaced atomically (new entry under temporary name next to B, then rename over B -
 *     B is never missing).
 *   - Path B is checked with lstat (symlink itself, not what it points to).
 *   - Expected failures are thrown as HardlinkError - only the entry point at the bottom calls process.exit().
 */

import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import process from "node:process";
import { fileURLToPath } from "node:url";

/**
 * Expected, operator facing failure (wrong arguments, failed validation, ...).
 * Entry point at the bottom of this file prints its message as is and exits with code 1.
 * Thrown instead of calling process.exit() so the logic stays testable.
 */
export class HardlinkError extends Error {}

function fail(msg: string): never {
  throw new HardlinkError(msg);
}

export type LinkKind = "hardlink" | "symlink-relative" | "symlink-absolute";

// arrow used in config.md -> kind of link it creates
const ARROWS: Record<string, LinkKind> = {
  "->": "hardlink",
  "~>": "symlink-relative",
  "~~>": "symlink-absolute",
};

export interface ParsedPair {
  rawLine: string;
  rawA: string;
  rawB: string;
  resolvedA: string;
  resolvedB: string;
  // arrow as written in config.md: "->", "~>" or "~~>", with "?" at the end when the pair is optional
  arrow: string;
  // true when the arrow ends with "?" ("->?", "~>?", "~~>?"): missing path A is not an error, the pair is skipped
  optional: boolean;
  // set by validation phase: optional pair and path A doesn't exist - nothing is checked nor done for it
  skipped?: boolean;
  // kind of link derived from the arrow
  kind: LinkKind;
  // true when path A ends with "/" - path A is declared to be a directory (allowed only for symlinks)
  isDir: boolean;
  // only for symlink pairs: what symlink B should contain (relative or absolute path to A)
  symlinkTarget: string;
  // set by validation phase, only with --aggressive: what was wrong with existing path B (it will be replaced anyway)
  overwritten?: string;
}

export interface CliOptions {
  configFile?: string;
  pwdOverride?: string;
  useCwd?: boolean;
  gitignorePath?: string;
  unlink?: boolean;
  // --aggressive: path B which is in the way (different content, symlink pointing elsewhere, ...) is replaced, not reported
  aggressive?: boolean;
  // --delete: remove path B of every pair, nothing is linked
  delete?: boolean;
  // --template was given (with or without path)
  template?: boolean;
  // path given to --template, undefined -> DEFAULT_TEMPLATE_PATH
  templatePath?: string;
  help?: boolean;
}

// where --template (given without path) creates example config - relative to current working directory
const DEFAULT_TEMPLATE_PATH = "hardlink.md";

/**
 * Example config created by --template.
 * WARNING: it goes through the same parser as every config, so outside of prettier ignore blocks
 * there can't be any line with an arrow surrounded by spaces (it would be a pair outside of the block).
 * Test 039 runs generated template as a real config to guard that.
 */
const TEMPLATE = `\`\`\`sh

NODE_OPTIONS= node bash/hardlink/hardlink.ts hardlink.md --gitignore .gitignore
NODE_OPTIONS= node bash/hardlink/hardlink.ts --help

\`\`\`

Arrows (spaces around the arrow are required):

- SOURCE ->|~>|~~> TARGET
- where SOURSE|TARGET can be ./test/log || "./test/log" || [whatever](./test/my file.log)
- \`->\` hardlink (files only)
- \`~>\` relative symlink (file or directory)
- \`~~>\` absolute symlink (file or directory)
- \`?\` right after the arrow (\`->?\`, \`~>?\`, \`~~>?\`): optional pair, skipped when SOURCE doesn't exist
- directories have to end with / in SOURCE

<!-- prettier-ignore-start -->
./lib/test.ts -> ./bin/test.ts
[label a](./lib/test.ts) ~> [label b](./bin/relative link.ts)
"./lib/test.ts" ~~> "./bin/absolute link.ts"
<!-- prettier-ignore-end -->
`;

/**
 * --template [path]: create example config under given path (default: DEFAULT_TEMPLATE_PATH in cwd).
 *   - path already exists (file, directory, even broken symlink) -> error, nothing is overwritten
 *   - missing parent directories are created
 * Returns absolute path of created file.
 */
export function createTemplate(templatePath: string | undefined): string {
  const raw = templatePath ?? DEFAULT_TEMPLATE_PATH;
  const resolved = path.resolve(process.cwd(), expandHome(raw));

  // lstat: broken symlink also counts as "something is already there"
  if (lstatOrNull(resolved) !== null) {
    fail(`Error: --template: path "${raw}" already exists, refusing to overwrite it: "${resolved}"`);
  }

  try {
    fs.mkdirSync(path.dirname(resolved), { recursive: true });
    // "wx" - fail if the file appeared in the meantime, never overwrite
    fs.writeFileSync(resolved, TEMPLATE, { encoding: "utf-8", flag: "wx" });
  } catch (err) {
    fail(`Error: --template: cannot create "${resolved}": ${(err as Error).message}`);
  }

  return resolved;
}

/**
 * Print help page and exit with code 1
 * This is the full documentation of the tool - keep it in sync with the logic.
 */
export function showHelp(): never {
  const helpText = `
Keeps path B linked to path A for every pair from a markdown config file.

Usage:
  NODE_OPTIONS= node bash/hardlink/hardlink.ts <path/to/config.md> [options]

  NODE_OPTIONS= node bash/hardlink/hardlink.ts ./config.md
  NODE_OPTIONS= node bash/hardlink/hardlink.ts ./config.md --pwd
  NODE_OPTIONS= node bash/hardlink/hardlink.ts ./config.md --pwd /custom/base/dir
  NODE_OPTIONS= node bash/hardlink/hardlink.ts ./config.md --gitignore ./path/to/.gitignore
  NODE_OPTIONS= node bash/hardlink/hardlink.ts ./config.md --unlink
  NODE_OPTIONS= node bash/hardlink/hardlink.ts ./config.md --aggressive
  NODE_OPTIONS= node bash/hardlink/hardlink.ts ./config.md --delete
  NODE_OPTIONS= node bash/hardlink/hardlink.ts --template                      # creates ./${DEFAULT_TEMPLATE_PATH} with example config
  NODE_OPTIONS= node bash/hardlink/hardlink.ts --template path/to/config.md    # creates example config under given path

Arrows (kind of link is always explicit):
  A -> B      hardlink           B is another name of file A (same inode). Files only, same filesystem only.
  A ~> B      relative symlink   B is a symlink with path to A relative to the directory of B.
  A ~~> B     absolute symlink   B is a symlink with absolute path to A.

  "?" right after the arrow (A ->? B, A ~>? B, A ~~>? B) makes the pair optional: it is skipped when path A
  doesn't exist. See "Optional pair" below.

File or directory (explicit too - decided by the end of path A, checked against the disk):
  path A without "/" at the end   A has to be a regular file
  path A with "/" at the end      A has to be a directory (only with ~> and ~~>)

    ./lib/test.ts -> ./bin/test.ts       hardlink to a file
    ./lib/test.ts ~> ./bin/test.ts       relative symlink to a file
    ./lib/test.ts ~~> ./bin/test.ts      absolute symlink to a file
    ./lib/ ~> ./bin/lib                  relative symlink to a directory
    ./lib/ ~~> ./bin/lib                 absolute symlink to a directory

  Errors:
    ./lib/ -> ./bin/lib                  hardlink to a directory is not possible - use ~> or ~~>
    ./lib -> ./bin/lib                   (lib is a directory) the same
    ./lib ~> ./bin/lib                   (lib is a directory) path A has to end with "/"
    ./lib/test.ts/ ~> ./bin/test.ts      (test.ts is a file) path A can't end with "/"
    ./lib/test.ts -> ./bin/              path B ends with "/" but path A doesn't

Config file format:
  One pair per line: <path A> <arrow> <path B> (spaces around the arrow are required).
  Paths can be in plain text, in quotes (paths with spaces) or in markdown link format [label](path).
  Tilde (~) expands to the current user's home directory.
  Lines which are not pairs (any other markdown, empty lines) are ignored.

  Pairs have to be inside of prettier ignore block (any number of blocks, any markdown around them):
    <!-- prettier-ignore-start -->
    ./lib/test.ts -> ./bin/test.ts
    <!-- prettier-ignore-end -->
  Otherwise prettier escapes characters like * and _ in paths (we*ird.txt -> we\\*ird.txt).
  Pair outside of a block, not closed block, end without start, start inside of opened block -> error.

  Example config.md:
    any markdown here (but not pairs)

    <!-- prettier-ignore-start -->
    [one](./lib/test.ts) -> [two](./bin/test.ts)
    [one](./node_modules/some_lib/test.ts) -> [two](somewhere else/test.ts)
    path/to/file.log -> [two](./bin/path/to/file2.log)
    [one](./test/ttt.sh) ~> ./test/ttt2.sh
    <!-- prettier-ignore-end -->

    any markdown between blocks (but not pairs)

    <!-- prettier-ignore-start -->
    "path/with/ spaces /file log.log" -> [two](./bin/path/with/ spaces /file log2.log)
    ~/.test/ttt.sh ~~> [in home user](./test/ttt2.sh)
    [lib dir](./lib/) ~> [link](./bin/lib)
    <!-- prettier-ignore-end -->

Options:
  --pwd                     Resolve paths relative to current working directory (process.cwd())
  --pwd <path>              Resolve paths relative to explicit <path> (also --pwd=<path>)
                            (default: paths are resolved relative to the directory of config.md)
  --gitignore <path>        Path to .gitignore to ensure every path B is ignored (also --gitignore=<path>)
  --unlink                  Turn file B of every hardlinked pair (->) back into independent copy of file A
                            (symlink pairs are skipped, cannot be used with --gitignore)
  --aggressive              Link like without it, but path B which is in the way is REPLACED instead of being
                            reported as an error: path A always wins, what was under path B is lost.
                            See "Aggressive (--aggressive)" below. Cannot be used with --unlink nor --delete.
  --delete                  Remove path B of every pair (file or symlink), nothing is linked.
                            See "Delete (--delete)" below. Cannot be used with --unlink, --aggressive nor --gitignore.
  --template [path]         Create example config under [path] (also --template=<path>) and exit.
                            Default path: ./${DEFAULT_TEMPLATE_PATH} (in current working directory).
                            Missing parent directories are created. Fails if the path already exists.
                            Cannot be used with config file nor with other options.
  --help, -h                Show this help page

  Unknown options and more than one config file are errors.

How it works:
  1. Validation of all pairs - nothing is changed, all errors are reported at once.
  2. Execution - only when there are no errors. Every line is printed with the action taken ("CHANGED" when
     something was changed on disk). Existing path B is replaced atomically, it is never missing.
  3. Update of gitignore (with --gitignore).

Hardlink (->) rules:
  - A has to exist, be a regular file and be readable.
  - B doesn't exist: parent directory (or nearest existing ancestor - missing directories are created) has to be
    a writable directory on the same filesystem as A (hardlinks cannot cross filesystems).
  - B is already a hardlink to A (same inode): skipped ("Already linked").
  - B is a file (or symlink to a file) with the same content as A: replaced with hardlink to A.
  - B has different content, is a broken symlink, is a directory, is on other filesystem -> error.

Symlink (~> and ~~>) rules:
  - A has to exist and be a regular file (or a directory when path A ends with "/").
  - B doesn't exist: symlink is created (missing parent directories too). Symlinks can cross filesystems.
  - B is a symlink exactly as expected: skipped ("Already linked").
  - B is a symlink resolving to A but in other form (relative vs absolute): replaced.
  - B is a symlink pointing elsewhere -> error (operator has to decide, nothing is touched).
  - File pair, B is a regular file with the same content as A (e.g. hardlink to A): replaced with symlink.
  - File pair, B is a regular file with different content -> error.
  - Directory pair, B is a real directory (no way to compare it with A) or a file -> error.

Aggressive (--aggressive):
  The same two phases, the same checks of path A, of the place for path B and of the filesystem. Only these
  cases stop being errors - path B is replaced (atomically) with the link and the line is marked "OVERWRITTEN":
  - hardlink pair: B is a file with different content, a file which is not readable, a broken symlink,
    a symlink leading to something which is not a regular file.
  - symlink pair: B is a symlink pointing elsewhere, a regular file with different content (or one which can't be
    compared), a regular file in a directory pair.
  Still an error with --aggressive: anything wrong with path A, B being a real directory (never removed), parent of B
  not writable, A and B on different filesystems (hardlink), path B used by two different pairs.
  Typical use: copies went stale because file A was replaced (saved through a temporary file, git checkout)
  instead of being written in place - hardlink broke and file B stayed with the old content.

Delete (--delete):
  Removes path B of every pair: regular file (also hardlink to A - file A stays), or symlink (the symlink itself,
  never what it points to). Path A is not checked and never touched. Parent directories are left in place.
  Validation first (nothing is removed when it fails): B is a real directory (remove it manually), B is the
  same file as A (it would remove the source), parent of B is not writable -> error.
  B which doesn't exist is fine ("Nothing to delete"). Run without --delete afterwards to link everything again.

Optional pair (->?, ~>?, ~~>?):
  For path A which exists only on some machines (e.g. config of an application which is not installed in CI).
  - A exists: exactly like the arrow without "?" - the same checks, the same errors.
  - A doesn't exist: the pair is skipped ("Skipped"), it is not an error. Path B is not checked and not touched,
    whatever is there (also with --aggressive).
  - With --gitignore path B of a skipped pair is still added, so gitignore is the same on every machine.
  - --unlink and --delete work like for the arrow without "?" (they never require path A).

Other safety nets:
  - The same path B used by two pairs with different path A or different arrow -> error.

Gitignore (--gitignore <path>):
  Every path B (relative to the directory of gitignore) is added to that file (if not already present).
  If the gitignore contains the block delimiters:
    # hardlink.ts vvv
    # hardlink.ts ^^^
  new entries are inserted inside this block. If either delimiter is missing, entries are appended to the end.
  Entry without "/" inside gets leading "/" (otherwise gitignore would match it on every level).
  Characters special for gitignore are escaped (\\ * ? [ leading # and !, trailing spaces).
  Symlink to a directory is added without trailing "/" (git sees symlink as a file).
  Path B outside of the directory of gitignore is an error.
`;
  console.log(helpText.trim());
  process.exit(1);
}

/**
 * Expand tilde to home directory
 */
export function expandHome(filePath: string): string {
  if (filePath === "~") {
    return os.homedir();
  }
  if (filePath.startsWith("~/") || filePath.startsWith("~\\")) {
    return path.join(os.homedir(), filePath.slice(2));
  }
  return filePath;
}

/**
 * Parse a raw path token which can be:
 * - markdown link: [label](target/path)
 * - quoted path: "target/path" or 'target/path'
 * - plain text path: target/path
 */
export function extractPathString(token: string): string {
  let cleaned = token.trim();
  const mdMatch = cleaned.match(/^\[.*?\]\((.*)\)$/);
  if (mdMatch) {
    cleaned = mdMatch[1].trim();
  }
  if ((cleaned.startsWith('"') && cleaned.endsWith('"')) || (cleaned.startsWith("'") && cleaned.endsWith("'"))) {
    cleaned = cleaned.slice(1, -1);
  }
  return cleaned;
}

/**
 * Parse CLI arguments into options
 *
 * Unknown options and extra positional arguments are errors: silently ignoring a typo
 * like --unlnk would run link mode instead of unlink mode.
 */
export function parseArgs(args: string[]): CliOptions {
  const options: CliOptions = {};
  // true when value of --pwd was taken from the next argument (not from --pwd=<path>)
  let pwdFromNextArg = false;

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--help" || arg === "-h") {
      options.help = true;
    } else if (arg === "--pwd") {
      const nextArg = args[i + 1];
      if (nextArg && !nextArg.startsWith("-")) {
        options.pwdOverride = nextArg;
        pwdFromNextArg = true;
        i++;
      } else {
        options.useCwd = true;
      }
    } else if (arg.startsWith("--pwd=")) {
      const value = arg.slice("--pwd=".length);
      if (value === "") {
        fail("Error: --pwd= requires a path (use --pwd alone for current working directory).");
      }
      options.pwdOverride = value;
      pwdFromNextArg = false;
    } else if (arg === "--unlink") {
      options.unlink = true;
    } else if (arg === "--aggressive") {
      options.aggressive = true;
    } else if (arg === "--delete") {
      options.delete = true;
    } else if (arg === "--template") {
      // path is optional - next argument is taken as the path unless it is another option
      options.template = true;
      const nextArg = args[i + 1];
      if (nextArg && !nextArg.startsWith("-")) {
        options.templatePath = nextArg;
        i++;
      }
    } else if (arg.startsWith("--template=")) {
      const value = arg.slice("--template=".length);
      if (value === "") {
        fail(`Error: --template= requires a path (use --template alone for ./${DEFAULT_TEMPLATE_PATH}).`);
      }
      options.template = true;
      options.templatePath = value;
    } else if (arg === "--absolute-symlink-dir") {
      // flag from the times when kind of link was guessed - point operator to the new notation
      fail(
        `Error: Option "--absolute-symlink-dir" was removed - use "~~>" arrow in config file for absolute symlink ("~>" for relative one).`
      );
    } else if (arg === "--gitignore") {
      const nextArg = args[i + 1];
      if (nextArg && !nextArg.startsWith("-")) {
        options.gitignorePath = nextArg;
        i++;
      } else {
        fail("Error: --gitignore requires a file path argument.");
      }
    } else if (arg.startsWith("--gitignore=")) {
      const value = arg.slice("--gitignore=".length);
      if (value === "") {
        fail("Error: --gitignore requires a file path argument.");
      }
      options.gitignorePath = value;
    } else if (arg.startsWith("-")) {
      fail(`Error: Unknown option "${arg}" (use --help to list available options).`);
    } else if (options.configFile === undefined) {
      options.configFile = arg;
    } else {
      fail(`Error: Unexpected extra argument "${arg}" (config file already given: "${options.configFile}").`);
    }
  }

  // "hardlink.ts --pwd config.md": --pwd swallowed the only positional argument.
  // Without config file there is nothing to do, so it can only mean: bare --pwd (cwd) + config file.
  if (options.configFile === undefined && options.pwdOverride !== undefined && pwdFromNextArg) {
    options.configFile = options.pwdOverride;
    options.pwdOverride = undefined;
    options.useCwd = true;
  }

  return options;
}

/**
 * Determine the base resolution directory and reason
 */
export function resolveBaseDir(configFilePath: string, options: CliOptions): { baseDir: string; reason: string } {
  if (options.pwdOverride) {
    const resolved = path.resolve(process.cwd(), expandHome(options.pwdOverride));
    return {
      baseDir: resolved,
      reason: `--pwd parameter with explicit path "${options.pwdOverride}"`,
    };
  }
  if (options.useCwd) {
    return {
      baseDir: process.cwd(),
      reason: "--pwd flag using current working directory",
    };
  }
  const configDir = path.dirname(path.resolve(process.cwd(), expandHome(configFilePath)));
  return {
    baseDir: configDir,
    reason: `config.md location (${configDir})`,
  };
}

/**
 * Check if path is readable
 */
function isReadable(p: string): boolean {
  try {
    fs.accessSync(p, fs.constants.R_OK);
    return true;
  } catch {
    return false;
  }
}

/**
 * Check if path is writable
 */
function isWritable(p: string): boolean {
  try {
    fs.accessSync(p, fs.constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

/**
 * Check if new entries can be created/replaced in the directory (needs write and search permission)
 */
function isWritableDir(p: string): boolean {
  try {
    fs.accessSync(p, fs.constants.W_OK | fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

// true when both paths lead to the same place after resolving all symlinks
function sameRealPath(a: string, b: string): boolean {
  try {
    return fs.realpathSync(a) === fs.realpathSync(b);
  } catch {
    return false;
  }
}

// true when both stats describe the same inode on the same filesystem
function sameInode(a: fs.Stats, b: fs.Stats): boolean {
  return a.dev === b.dev && a.ino === b.ino;
}

/**
 * Find nearest existing ancestor of given path (the path itself if it exists).
 * Used to validate the place where file B will land when its parent directories still have to be created
 * (that ancestor has to be a writable directory and has to be on the same filesystem as file A).
 */
function findExistingAncestor(p: string): string {
  let curr = path.resolve(p);
  while (!fs.existsSync(curr) && curr !== path.dirname(curr)) {
    curr = path.dirname(curr);
  }
  return curr;
}

// lstat (does not follow symlinks) returning null when nothing exists under the path
function lstatOrNull(p: string): fs.Stats | null {
  try {
    return fs.lstatSync(p);
  } catch {
    return null;
  }
}

/**
 * Validate the place where missing path B will be created (shared by hardlink and symlink pairs).
 * statA given -> also check B lands on the same filesystem as A (needed for hardlinks).
 * statA null  -> skip filesystem check (symlinks can cross filesystems).
 * Returns error message or null when all good.
 */
function validateMissingBParent(resolvedB: string, statA: fs.Stats | null): string | null {
  const parentB = path.dirname(resolvedB);

  // - check if parent directory of file B exist
  //   ancestor === parentB when parent exists, otherwise it is the first existing path above it
  const ancestor = findExistingAncestor(parentB);
  const statAncestor = fs.statSync(ancestor);

  // - parent (or nearest existing ancestor) has to be a directory - if it is a file then neither mkdir nor link can succeed
  if (!statAncestor.isDirectory()) {
    return `Parent path "${ancestor}" is not a directory`;
  }

  if (ancestor === parentB) {
    // - check if parent directory of file B is writable (if I have rights to create new hardlink in this directory)
    if (!isWritableDir(parentB)) {
      return `Parent directory "${parentB}" is not writable`;
    }
  } else {
    // if directory doesn't exist then check if we have rights to create it
    if (!isWritableDir(ancestor)) {
      return `Cannot create parent directory for "${resolvedB}": Directory "${ancestor}" is not writable.`;
    }
  }

  // - hardlinks cannot cross filesystems - file B will land on the filesystem of its nearest existing ancestor
  if (statA !== null && statAncestor.dev !== statA.dev) {
    return `File A and file B are on different filesystems (hardlinks cannot cross filesystems): file B would land on "${ancestor}"`;
  }

  return null;
}

/**
 * Replace path B atomically: create new entry under temporary name next to B (via create callback)
 * and rename it over B. rename is atomic, so B is never missing even if something fails midway.
 */
function replaceAtomically(resolvedB: string, create: (tmpB: string) => void): void {
  const tmpB = `${resolvedB}.hardlink_tmp_${process.pid}`;
  fs.rmSync(tmpB, { force: true });
  create(tmpB);
  try {
    fs.renameSync(tmpB, resolvedB);
  } catch (err) {
    fs.rmSync(tmpB, { force: true });
    throw err;
  }
}

/**
 * Compare content of two files. Sizes first, so files of different size are never read.
 */
function sameContent(fileA: string, sizeA: number, fileB: string, sizeB: number): boolean {
  if (sizeA !== sizeB) {
    return false;
  }
  return fs.readFileSync(fileA).equals(fs.readFileSync(fileB));
}

// message shared by hardlink and symlink pairs: path B declared as directory ("/" at the end) while path A is not
const MIXED_PAIR_ERROR = `Path B ends with "/" (directory) but path A doesn't - add "/" to the end of path A to link directories`;

/**
 * Validation of symlink pair ("~>" or "~~>"), file or directory. Nothing is changed here, only checks.
 *   - path A ends with "/"  -> A has to be an existing directory
 *   - otherwise             -> A has to be an existing regular file
 * Path B has to be missing (symlink will be created), be a symlink resolving to A,
 * or (file pair only) be a regular file with the same content as A (it will be replaced with symlink).
 * Returns error message (already formatted with "File A"/"Directory A"/"Symlink B" header) or null when all good.
 *
 * aggressive (--aggressive): path B which is in the way (symlink pointing elsewhere, regular file with other content,
 * regular file in directory pair) is not an error - it will be replaced, the reason lands in pair.overwritten.
 * Real directory under path B is never replaced.
 */
function validateSymlinkPair(pair: ParsedPair, aggressive = false): string | null {
  const nameA = pair.isDir ? "Directory" : "File";
  const errA = (msg: string) => `${nameA} A [${pair.rawA}] error:\n   ${msg}`;
  const errB = (msg: string) => `Symlink B [${pair.rawB}] error:\n   ${msg}`;

  // - path B ends with "/" (directory) but path A doesn't - mixed pair, most likely "/" is missing at the end of path A
  if (!pair.isDir && pair.rawB.endsWith("/")) {
    return errB(MIXED_PAIR_ERROR);
  }

  // - thing under path A has to exist
  if (!fs.existsSync(pair.resolvedA)) {
    return errA(`${nameA} does not exist: "${pair.resolvedA}"`);
  }

  const statA = fs.statSync(pair.resolvedA);

  if (pair.isDir) {
    // - thing under path A has to be a directory (trailing "/" in config.md promises that)
    if (!statA.isDirectory()) {
      return errA(`Path is not a directory (path A ends with "/"): "${pair.resolvedA}"`);
    }
  } else {
    // - directory has to be declared explicitly with "/" at the end of path A
    if (statA.isDirectory()) {
      return errA(
        `Path is a directory but path A doesn't end with "/" - add "/" to the end of path A to link a directory: "${pair.resolvedA}"`
      );
    }
    // - thing under path A has to be a regular file (no trailing "/" in config.md promises that)
    if (!statA.isFile()) {
      return errA(`Path is not a regular file: "${pair.resolvedA}"`);
    }
  }

  const lstatB = lstatOrNull(pair.resolvedB);

  // - path B doesn't exist: symlink will be created, check its parent (no filesystem check - symlinks can cross filesystems)
  if (lstatB === null) {
    const parentError = validateMissingBParent(pair.resolvedB, null);
    if (parentError === null) {
      return null;
    }
    return errB(parentError);
  }

  const parentB = path.dirname(pair.resolvedB);

  if (lstatB.isSymbolicLink()) {
    const current = fs.readlinkSync(pair.resolvedB);

    // - symlink B points exactly where it should - all is good, skip
    if (current === pair.symlinkTarget) {
      return null;
    }

    // - symlink B resolves to A but in different form (relative vs absolute, e.g. after changing "~>" to "~~>")
    //   it will be replaced, so parent directory has to be writable
    //   (compared as written and after resolving all symlinks on the way)
    if (path.resolve(parentB, current) === pair.resolvedA || sameRealPath(pair.resolvedB, pair.resolvedA)) {
      if (isWritableDir(parentB)) {
        return null;
      }
      return errB(`Parent directory "${parentB}" is not writable (needed to replace symlink B)`);
    }

    // - symlink B points somewhere else - don't touch it, operator has to decide
    if (!aggressive) {
      return errB(`Symlink points to "${current}" but expected "${pair.symlinkTarget}" (path A: "${pair.resolvedA}")`);
    }
    //   --aggressive: operator decided - it will be replaced, so parent directory has to be writable
    if (!isWritableDir(parentB)) {
      return errB(`Parent directory "${parentB}" is not writable (needed to replace symlink B)`);
    }
    pair.overwritten = `Symlink B pointed to "${current}" instead of "${pair.symlinkTarget}"`;
    return null;
  }

  // - path B is a real directory - we have no way to compare it with path A
  if (lstatB.isDirectory()) {
    return errB(
      `Path is a real directory, not a symlink - no way to compare it with path A, remove it manually if it should become a symlink: "${pair.resolvedB}"`
    );
  }

  // - file pair and path B is a regular file (e.g. hardlink to A after changing "->" to "~>"):
  //   it will be replaced with symlink, but only when nothing is lost - content has to be the same as in file A
  //   --aggressive: content doesn't matter, file B is replaced anyway
  if (!pair.isDir && lstatB.isFile()) {
    let overwritten: string | undefined;
    if (!sameInode(statA, lstatB)) {
      if (!isReadable(pair.resolvedA)) {
        if (!aggressive) {
          return errA(`File is not readable (needed to compare it with file B): "${pair.resolvedA}"`);
        }
        overwritten = `Path B was a regular file and its content could not be compared with file A`;
      } else if (!isReadable(pair.resolvedB)) {
        if (!aggressive) {
          return errB(`File is not readable: "${pair.resolvedB}"`);
        }
        overwritten = `Path B was a regular file and its content could not be compared with file A`;
      } else if (!sameContent(pair.resolvedA, statA.size, pair.resolvedB, lstatB.size)) {
        if (!aggressive) {
          return errB(
            `Path is a regular file and its content does not match content of file A (it would be replaced with symlink): "${pair.resolvedB}"`
          );
        }
        overwritten = `Path B was a regular file and its content did not match content of file A`;
      }
    }
    if (!isWritableDir(parentB)) {
      return errB(`Parent directory "${parentB}" is not writable (needed to replace file B with symlink)`);
    }
    pair.overwritten = overwritten;
    return null;
  }

  // - --aggressive: regular file under path B of a directory pair - replaced with symlink
  if (aggressive && lstatB.isFile()) {
    if (!isWritableDir(parentB)) {
      return errB(`Parent directory "${parentB}" is not writable (needed to replace file B with symlink)`);
    }
    pair.overwritten = `Path B was a regular file, not a symlink`;
    return null;
  }

  // - anything else under path B (regular file in directory pair, socket, ...)
  return errB(`Path exists but is not a symlink: "${pair.resolvedB}"`);
}

/**
 * Execution of symlink pair. Validation phase guarantees path B is missing, is a symlink resolving to A
 * or (file pair) is a regular file with the same content as file A.
 *   - B missing                      -> create parent dirs and symlink
 *   - B exactly as expected          -> skip
 *   - B resolves to A in other form  -> replace atomically
 *   - B regular file                 -> replace atomically
 *   - B anything else replaceable    -> replace atomically (only with --aggressive, validation phase let it through)
 * Prints final proof: where B resolves to vs path A.
 * Returns true when something was changed on disk.
 */
function executeSymlinkPair(pair: ParsedPair, changedLabel: string): boolean {
  const lstatB = lstatOrNull(pair.resolvedB);
  // type matters only on Windows, on other systems it is ignored
  const type = pair.isDir ? "dir" : "file";
  let changed = true;

  if (lstatB === null) {
    // - make sure parent directory of symlink B exist, if not then create it
    fs.mkdirSync(path.dirname(pair.resolvedB), { recursive: true });
    // - create symlink B -> A
    fs.symlinkSync(pair.symlinkTarget, pair.resolvedB, type);
    console.log(`   ${changedLabel}: Created symlink B -> "${pair.symlinkTarget}"`);
  } else if (lstatB.isSymbolicLink()) {
    const current = fs.readlinkSync(pair.resolvedB);
    if (current === pair.symlinkTarget) {
      console.log(`   Already linked (symlink B -> "${current}")`);
      changed = false;
    } else {
      // - symlink resolves to A but has different form - replace it atomically
      replaceAtomically(pair.resolvedB, (tmpB) => fs.symlinkSync(pair.symlinkTarget, tmpB, type));
      console.log(`   ${changedLabel}: Replaced symlink B "${current}" -> "${pair.symlinkTarget}"`);
    }
  } else {
    // - regular file with the content of file A (validation phase checked that) - replace it atomically with symlink
    replaceAtomically(pair.resolvedB, (tmpB) => fs.symlinkSync(pair.symlinkTarget, tmpB, type));
    console.log(`   ${changedLabel}: Replaced file B with symlink B -> "${pair.symlinkTarget}"`);
  }

  console.log(`   (B resolves to: ${fs.realpathSync(pair.resolvedB)}, path A: ${fs.realpathSync(pair.resolvedA)})`);
  return changed;
}

/**
 * Validation of hardlink pair ("->"). Nothing is changed here, only checks.
 * Returns error message (already formatted with "File A"/"File B" header) or null when all good.
 *
 * aggressive (--aggressive): path B which is in the way (different content, not readable, broken symlink, symlink leading
 * to something which is not a regular file) is not an error - it will be replaced with hardlink to file A,
 * the reason lands in pair.overwritten. Everything else (path A, real directory under path B, parent directory,
 * filesystem) is checked exactly like without it.
 */
function validateFilePair(pair: ParsedPair, aggressive = false): string | null {
  const errA = (msg: string) => `File A [${pair.rawA}] error:\n   ${msg}`;
  const errB = (msg: string) => `File B [${pair.rawB}] error:\n   ${msg}`;

  // - path A ends with "/" (directory) - hardlink to a directory is not possible
  if (pair.isDir) {
    return `Directory A [${pair.rawA}] error:\n   Hardlink ("->") to a directory is not possible - use "~>" (relative symlink) or "~~>" (absolute symlink)`;
  }

  // - path B ends with "/" (directory) but path A doesn't - mixed pair, most likely "/" is missing at the end of path A
  if (pair.rawB.endsWith("/")) {
    return errB(MIXED_PAIR_ERROR);
  }

  // - we will check if something exist under path A (it has to exist, if nothing is there then error)
  if (!fs.existsSync(pair.resolvedA)) {
    return errA(`File does not exist: "${pair.resolvedA}"`);
  }

  // - check the thing under path A is a file
  const statA = fs.statSync(pair.resolvedA);
  if (statA.isDirectory()) {
    return errA(
      `Path is a directory - hardlink ("->") to a directory is not possible, use symlink: "dir/ ~> link" or "dir/ ~~> link" (path A of a directory has to end with "/"): "${pair.resolvedA}"`
    );
  }
  if (!statA.isFile()) {
    return errA(`Path is not a regular file: "${pair.resolvedA}"`);
  }

  // - check if file A is readable
  if (!isReadable(pair.resolvedA)) {
    return errA(`File is not readable: "${pair.resolvedA}"`);
  }

  // if all checks about file A are ok only then continue all checks for path B:
  // lstat on purpose (not existsSync/stat): broken symlink under path B "doesn't exist" for existsSync,
  // but link() would then fail with EEXIST in the middle of execution phase
  const lstatB = lstatOrNull(pair.resolvedB);

  if (lstatB === null) {
    // when file B doesn't exist:
    //   parent directory checks (exists / is directory / writable / can be created / same filesystem as A)
    //   live in validateMissingBParent() since symlink pairs use them too
    const parentError = validateMissingBParent(pair.resolvedB, statA);
    return parentError === null ? null : errB(parentError);
  }

  const isSymlinkB = lstatB.isSymbolicLink();

  // only with --aggressive: what was wrong with path B (it is replaced anyway), undefined when nothing
  let overwritten: string | undefined;

  // what path B leads to (the file itself, or target of the symlink), null for broken symlink with --aggressive
  let statB: fs.Stats | null = null;
  try {
    statB = fs.statSync(pair.resolvedB);
  } catch (err) {
    if (!isSymlinkB) {
      return errB(`Cannot access path: "${pair.resolvedB}": ${(err as Error).message}`);
    }
    if (!aggressive) {
      return errB(
        `Path is a broken symlink (points to "${fs.readlinkSync(pair.resolvedB)}"), remove it manually: "${
          pair.resolvedB
        }"`
      );
    }
    overwritten = `Path B was a broken symlink (pointed to "${fs.readlinkSync(pair.resolvedB)}")`;
  }

  if (statB !== null) {
    // - check if file B is a file
    //   --aggressive: symlink leading to a directory (or anything which is not a regular file) is replaced,
    //   real directory under path B never is
    if (!statB.isFile()) {
      if (!aggressive || !isSymlinkB) {
        return errB(`Path is not a regular file: "${pair.resolvedB}"`);
      }
      overwritten = `Path B was a symlink leading to something which is not a regular file (pointed to "${fs.readlinkSync(
        pair.resolvedB
      )}")`;
    } else {
      // - VERY IMPORTANT: check if file A and file B are hardlinks to the same inode if yes then skip further checking and move on to next line in config.md - all is good
      //   symlink B pointing to file A also leads to the inode of A, but it is not a hardlink - it will be replaced with one
      if (!isSymlinkB && sameInode(statA, statB)) {
        return null;
      }

      // - check if file B is readable
      if (!isReadable(pair.resolvedB)) {
        if (!aggressive) {
          return errB(`File is not readable: "${pair.resolvedB}"`);
        }
        overwritten = `File B was not readable (its content was not compared with file A)`;
      }
    }
  }

  // - check if file B is writable (if I have rights to remove it and create new hardlink in its place)
  //   removing/replacing file B is an operation on its parent directory, so it is the parent directory
  //   which has to be writable - write permission on file B itself doesn't matter
  const parentOfB = path.dirname(pair.resolvedB);
  if (!isWritableDir(parentOfB)) {
    return errB(`Parent directory "${parentOfB}" is not writable (needed to replace file B)`);
  }

  // - hardlinks cannot cross filesystems - check it upfront so file B is never touched when linking would fail anyway
  //   lstat: for symlink B it is the place where the symlink lives which matters, not where it points to
  if (statA.dev !== lstatB.dev) {
    return errB(
      `File A and file B are on different filesystems (hardlinks cannot cross filesystems): "${pair.resolvedA}" vs "${pair.resolvedB}"`
    );
  }

  // - check if file A and file B have the same content (if they don't then error)
  //   (skipped when --aggressive already found a reason to replace path B)
  if (
    overwritten === undefined &&
    statB !== null &&
    !sameContent(pair.resolvedA, statA.size, pair.resolvedB, statB.size)
  ) {
    if (!aggressive) {
      return errB(`Content of file B does not match content of file A`);
    }
    overwritten = `Content of file B did not match content of file A`;
  }

  pair.overwritten = overwritten;
  return null;
}

/**
 * Execution of hardlink pair. Validation phase guarantees path B is missing, is already a hardlink to file A,
 * or leads to a file with the same content as file A.
 * (with --aggressive: or is anything else validation phase let through - it is replaced the same way).
 * Prints final proof: inodes of file A and file B.
 * Returns true when something was changed on disk.
 */
function executeFilePair(pair: ParsedPair, changedLabel: string): boolean {
  const statA = fs.statSync(pair.resolvedA);
  const lstatB = lstatOrNull(pair.resolvedB);

  if (lstatB !== null) {
    // - check if file A and file B are hardlinks to the same inode if yes, then just skip this line form config.md and move on to next line in config.md
    if (!lstatB.isSymbolicLink() && sameInode(statA, lstatB)) {
      console.log(`   Already linked (inode A: ${statA.ino}, inode B: ${lstatB.ino})`);
      return false;
    }

    // - if file A and file B are not hardlinks to the same inode then we know from validation phase that contents of file A and file B are the same because we wouldn't reach this point if they were not the same. in that case remove file B and create hardlink from file A to file B
    /**
     * Replace atomically: hardlink A under temporary name next to B and rename it over B.
     * rename is atomic, so B is never missing even if something fails midway
     * (unlink B + link A -> B would leave B removed when link fails).
     */
    replaceAtomically(pair.resolvedB, (tmpB) => fs.linkSync(pair.resolvedA, tmpB));
    const newStatB = fs.lstatSync(pair.resolvedB);
    const what = lstatB.isSymbolicLink() ? "symlink B" : "file B";
    console.log(
      `   ${changedLabel}: Replaced ${what} with hardlink to file A (inode A: ${statA.ino}, inode B: ${newStatB.ino})`
    );
    return true;
  }

  // if file B doesn't exist:
  // - make sure parent directory of file B exist, if not then create it
  fs.mkdirSync(path.dirname(pair.resolvedB), { recursive: true });
  // - create hardlink from file A to file B
  fs.linkSync(pair.resolvedA, pair.resolvedB);
  const newStatB = fs.lstatSync(pair.resolvedB);
  console.log(
    `   ${changedLabel}: Created hardlink from file A to file B (inode A: ${statA.ino}, inode B: ${newStatB.ino})`
  );
  return true;
}

/**
 * Delete mode (--delete): remove path B of every pair - regular file (also hardlink to A) or symlink
 * (the symlink itself, never what it points to). Nothing is linked, path A is not checked and never touched.
 * Two phases like link mode: validation of all pairs (all errors at once, nothing removed), then execution.
 *   - B doesn't exist            -> fine, "Nothing to delete"
 *   - B is a real directory      -> error (never removed, also not an empty one)
 *   - B is the same file as A    -> error (the same path, or other path leading to the same place)
 *   - parent of B not writable   -> error
 */
function deletePairs(pairs: ParsedPair[], deletedLabel: string): void {
  // # validation phase
  const errors: string[] = [];

  for (const pair of pairs) {
    const labelB = pair.kind === "hardlink" ? "File B" : "Symlink B";
    const errB = (msg: string) => `${labelB} [${pair.rawB}] error:\n   ${msg}`;

    const lstatB = lstatOrNull(pair.resolvedB);

    // - nothing under path B - nothing to delete
    if (lstatB === null) {
      continue;
    }

    // - path B is path A (as written, or - when B is not a symlink - after resolving all symlinks on the way):
    //   deleting it would delete the source
    if (
      pair.resolvedB === pair.resolvedA ||
      (!lstatB.isSymbolicLink() && sameRealPath(pair.resolvedA, pair.resolvedB))
    ) {
      errors.push(errB(`Path B is the same file as path A - deleting it would delete the source: "${pair.resolvedB}"`));
      continue;
    }

    // - real directory is never removed
    if (lstatB.isDirectory()) {
      errors.push(
        errB(
          `Path is a real directory - --delete removes only files and symlinks, remove it manually: "${pair.resolvedB}"`
        )
      );
      continue;
    }

    // - removing path B is an operation on its parent directory
    const parentB = path.dirname(pair.resolvedB);
    if (!isWritableDir(parentB)) {
      errors.push(errB(`Parent directory "${parentB}" is not writable (needed to delete path B)`));
    }
  }

  if (errors.length > 0) {
    // every error followed by empty line
    fail(errors.join("\n\n") + "\n");
  }

  // # execution phase
  for (const pair of pairs) {
    console.log(`\n${pair.rawLine}`);

    const lstatB = lstatOrNull(pair.resolvedB);

    // (also the second of two identical pairs lands here)
    if (lstatB === null) {
      console.log(`   Nothing to delete (path B does not exist)`);
      continue;
    }

    try {
      // unlink removes the symlink itself, never what it points to (and fails on a directory)
      fs.unlinkSync(pair.resolvedB);
    } catch (err) {
      fail(
        `Error: failed on line "${pair.rawLine.trim()}": ${
          (err as Error).message
        }\n   Lines above were already processed, this line and lines below were not.`
      );
    }
    console.log(`   ${deletedLabel}: Removed ${lstatB.isSymbolicLink() ? "symlink B" : "file B"}`);
  }
}

/**
 * Unlink mode: turn file B of every hardlinked pair back into independent copy of file A.
 * Very lenient - anything unusual (missing file, directory, symlink, not hardlinked, symlink pair) is skipped
 * and only what was unlinked is reported.
 * File B is replaced atomically (copy under temporary name + rename), it is never missing.
 * Returns number of pairs which should have been unlinked but failed.
 */
function unlinkPairs(pairs: ParsedPair[], unlinkedLabel: string): number {
  let failures = 0;

  for (const pair of pairs) {
    // symlink pairs ("~>" and "~~>") and directories are not handled by --unlink - skip them
    if (pair.kind !== "hardlink" || pair.isDir) {
      continue;
    }

    let statA: fs.Stats;
    try {
      statA = fs.statSync(pair.resolvedA);
    } catch {
      continue;
    }
    // lstat: file B has to be a real file, symlink leading to file A is not a hardlink
    const lstatB = lstatOrNull(pair.resolvedB);

    // Check if both file A and file B exist and both are regular files
    if (lstatB === null || !statA.isFile() || !lstatB.isFile()) {
      continue;
    }

    // Check if they are hardlinks to the same inode
    if (!sameInode(statA, lstatB)) {
      continue;
    }

    const tempPath = `${pair.resolvedB}.unlink_tmp_${process.pid}_${Math.random().toString(36).slice(2)}`;
    try {
      fs.copyFileSync(pair.resolvedA, tempPath);
      // rename replaces file B atomically - no unlink first, so file B is never missing
      fs.renameSync(tempPath, pair.resolvedB);
      const newStatB = fs.statSync(pair.resolvedB);
      console.log(`\n${pair.rawLine}`);
      console.log(
        `   ${unlinkedLabel}: Disconnected hardlink, preserved independent file B (inode A: ${statA.ino}, inode B: ${newStatB.ino})`
      );
    } catch (err) {
      fs.rmSync(tempPath, { force: true });
      failures++;
      console.error(`Error unlinking "${pair.resolvedB}": ${(err as Error).message}`);
    }
  }

  return failures;
}

/**
 * Turn path B into entry for given gitignore file (path relative to the directory of that gitignore).
 *   - returns null when path B is not inside of the directory of gitignore - gitignore has no way to reach it
 *   - entry without "/" gets leading "/": "b.txt" would ignore b.txt on every level, "/b.txt" only this one
 *     (entry with "/" in the middle is already anchored to the directory of gitignore)
 *   - characters special for gitignore are escaped: \ * ? [ leading # and !, trailing spaces
 */
export function toGitignoreEntry(gitignoreDir: string, resolvedB: string): string | null {
  // normalize Windows backslashes if any to forward slashes for gitignore consistency
  const rel = path.relative(gitignoreDir, resolvedB).split(path.sep).join("/");

  if (rel === "" || rel === ".." || rel.startsWith("../") || path.isAbsolute(rel)) {
    return null;
  }

  let entry = rel.replace(/[\\*?[]/g, "\\$&").replace(/ +$/, (spaces) => "\\ ".repeat(spaces.length));

  if (!entry.includes("/")) {
    entry = `/${entry}`;
  } else if (entry.startsWith("#") || entry.startsWith("!")) {
    entry = `\\${entry}`;
  }

  return entry;
}

/**
 * Delimiters of the block where pairs are allowed (the same comments prettier uses to leave markdown untouched).
 * Compared exactly (after trimming the line): form with other whitespaces inside of the comment
 * might not be recognised by prettier, so accepting it here would give false safety.
 */
const BLOCK_START = "<!-- prettier-ignore-start -->";
const BLOCK_END = "<!-- prettier-ignore-end -->";

/**
 * Parse config file lines into pairs of paths
 *
 * Line format: <path A> <arrow> <path B>, arrow decides about kind of link:
 *   ->   hardlink
 *   ~>   relative symlink (target relative to the directory of B)
 *   ~~>  absolute symlink
 * "?" right after the arrow ("->?", "~>?", "~~>?"): optional pair, see ParsedPair.optional.
 * Only syntax is handled here - what is allowed for which arrow is checked in validation phase.
 *
 * Pairs are accepted only inside of <!-- prettier-ignore-start --> ... <!-- prettier-ignore-end --> blocks
 * (any number of blocks). Without it prettier escapes characters like * and _ in paths and silently changes them.
 * Throws HardlinkError listing all anomalies with line numbers:
 *   - pair outside of a block (before, between or after blocks)
 *   - block never closed
 *   - end of block without start
 *   - start of block inside of already opened block
 */
export function parseConfigFile(content: string, baseDir: string): ParsedPair[] {
  const lines = content.split(/\r?\n/);
  const pairs: ParsedPair[] = [];
  const blockErrors: string[] = [];
  // line number (1 based) where currently opened block started, 0 when we are outside of any block
  let blockOpenedAt = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const lineNumber = i + 1;
    const trimmed = line.trim();
    if (trimmed === "") {
      continue;
    }
    if (trimmed === BLOCK_START) {
      if (blockOpenedAt === 0) {
        blockOpenedAt = lineNumber;
      } else {
        blockErrors.push(
          `line ${lineNumber}: ${BLOCK_START} inside of the block opened in line ${blockOpenedAt} (missing ${BLOCK_END}?)`
        );
      }
      continue;
    }
    if (trimmed === BLOCK_END) {
      if (blockOpenedAt === 0) {
        blockErrors.push(`line ${lineNumber}: ${BLOCK_END} without ${BLOCK_START} above it`);
      } else {
        blockOpenedAt = 0;
      }
      continue;
    }
    // Match: left \s+(->|~>|~~>)(\?)?\s+ right
    const match = trimmed.match(/^(.*?)\s+(->|~>|~~>)(\?)?\s+(.*)$/);
    if (match) {
      if (blockOpenedAt === 0) {
        blockErrors.push(`line ${lineNumber}: pair outside of the block: ${trimmed}`);
        continue;
      }

      const rawA = extractPathString(match[1]);
      const optional = match[3] === "?";
      const arrow = `${match[2]}${optional ? "?" : ""}`;
      const rawB = extractPathString(match[4]);

      const expandedA = expandHome(rawA);
      const expandedB = expandHome(rawB);

      const resolvedA = path.resolve(baseDir, expandedA);
      const resolvedB = path.resolve(baseDir, expandedB);

      const kind = ARROWS[match[2]];

      // path A ending with "/" declares a directory (path.resolve above already stripped that "/")
      const isDir = rawA.endsWith("/");

      // symlink content: absolute path to A ("~~>"), or path to A relative to the directory of B ("~>")
      let symlinkTarget = "";
      if (kind === "symlink-absolute") {
        symlinkTarget = resolvedA;
      } else if (kind === "symlink-relative") {
        symlinkTarget = path.relative(path.dirname(resolvedB), resolvedA) || ".";
      }

      pairs.push({
        rawLine: line,
        rawA,
        rawB,
        resolvedA,
        resolvedB,
        arrow,
        optional,
        kind,
        isDir,
        symlinkTarget,
      });
    }
  }

  if (blockOpenedAt !== 0) {
    blockErrors.push(`line ${blockOpenedAt}: block opened here is never closed (missing ${BLOCK_END})`);
  }

  if (blockErrors.length > 0) {
    fail(
      `Error: config file: pairs have to be inside of ${BLOCK_START} ... ${BLOCK_END} block (otherwise prettier escapes characters like * and _ in paths):\n   ${blockErrors.join(
        "\n   "
      )}`
    );
  }

  return pairs;
}

/**
 * Update gitignore file to include target paths
 */
export function updateGitignore(
  gitignoreFilePath: string,
  relativePathsToAdd: string[]
): { changed: boolean; added: string[] } {
  let content = "";
  if (fs.existsSync(gitignoreFilePath)) {
    content = fs.readFileSync(gitignoreFilePath, "utf-8");
  }

  const startMarker = "# hardlink.ts vvv";
  const endMarker = "# hardlink.ts ^^^";

  const lines = content.split(/\r?\n/);
  const startIndex = lines.findIndex((l) => l.trim() === startMarker);
  const endIndex = lines.findIndex((l) => l.trim() === endMarker);

  const hasDelimiters = startIndex !== -1 && endIndex !== -1 && startIndex < endIndex;
  const added: string[] = [];

  // the same entry requested twice (duplicated line in config.md) is added once
  relativePathsToAdd = [...new Set(relativePathsToAdd)];

  if (hasDelimiters) {
    const insideLines = lines.slice(startIndex + 1, endIndex).map((l) => l.trim());
    const toInsert: string[] = [];
    for (const relPath of relativePathsToAdd) {
      if (!insideLines.includes(relPath.trim())) {
        toInsert.push(relPath);
        added.push(relPath);
      }
    }
    if (toInsert.length > 0) {
      lines.splice(endIndex, 0, ...toInsert);
      fs.writeFileSync(gitignoreFilePath, lines.join("\n"), "utf-8");
      return { changed: true, added };
    }
    return { changed: false, added: [] };
  } else {
    // Append to end
    const existingLines = lines.map((l) => l.trim());
    const toAppend: string[] = [];
    for (const relPath of relativePathsToAdd) {
      if (!existingLines.includes(relPath.trim())) {
        toAppend.push(relPath);
        added.push(relPath);
      }
    }
    if (toAppend.length > 0) {
      let newContent = content;
      if (newContent.length > 0 && !newContent.endsWith("\n")) {
        newContent += "\n";
      }
      newContent += toAppend.join("\n") + "\n";
      fs.writeFileSync(gitignoreFilePath, newContent, "utf-8");
      return { changed: true, added };
    }
    return { changed: false, added: [] };
  }
}

/**
 * Main runner function
 */
export async function run(args: string[]): Promise<void> {
  const options = parseArgs(args);

  // # template mode - only creates example config, so anything else next to it is most likely a mistake
  if (options.template && !options.help) {
    if (
      options.configFile !== undefined ||
      options.unlink ||
      options.aggressive ||
      options.delete ||
      options.gitignorePath !== undefined ||
      options.pwdOverride !== undefined ||
      options.useCwd
    ) {
      fail(
        "Error: --template cannot be used together with config file nor with other options (usage: --template [path])."
      );
    }
    const created = createTemplate(options.templatePath);
    console.log(`Created example config: "${created}"`);
    return;
  }

  if (options.help || !options.configFile) {
    showHelp();
  }

  if (options.unlink && options.gitignorePath) {
    fail("Error: --unlink flag cannot be used together with --gitignore flag.");
  }

  if (options.delete && (options.unlink || options.aggressive || options.gitignorePath)) {
    fail("Error: --delete flag cannot be used together with --unlink, --aggressive nor --gitignore flag.");
  }

  if (options.aggressive && options.unlink) {
    fail("Error: --aggressive flag cannot be used together with --unlink flag.");
  }

  const rawConfigPath = options.configFile;
  const configPath = path.resolve(process.cwd(), expandHome(rawConfigPath));

  // Determine resolution base directory
  const { baseDir, reason } = resolveBaseDir(rawConfigPath, options);
  console.log(`Resolved paths relative to: ${baseDir} (reason: ${reason})`);

  // Check if --gitignore exists immediately after determining base directory
  let resolvedGitignore: string | undefined;
  if (options.gitignorePath) {
    resolvedGitignore = path.resolve(process.cwd(), expandHome(options.gitignorePath));
    if (!fs.existsSync(resolvedGitignore)) {
      fail(`Error: Gitignore file "${options.gitignorePath}" does not exist: "${resolvedGitignore}"`);
    }
    const gitignoreStat = fs.statSync(resolvedGitignore);
    if (!gitignoreStat.isFile()) {
      fail(`Error: Gitignore path "${options.gitignorePath}" is not a file: "${resolvedGitignore}"`);
    }
    if (!isWritable(resolvedGitignore)) {
      fail(`Error: Gitignore file "${resolvedGitignore}" is not writable.`);
    }
  }

  // Check if config.md exists, is file, and is readable
  if (!fs.existsSync(configPath)) {
    fail(`Error: Config file "${rawConfigPath}" does not exist.`);
  }

  let configStat: fs.Stats;
  try {
    configStat = fs.statSync(configPath);
  } catch (err) {
    fail(`Error: Cannot access config file "${rawConfigPath}": ${(err as Error).message}`);
  }

  if (!configStat.isFile()) {
    fail(`Error: Config path "${rawConfigPath}" is not a file.`);
  }

  if (!isReadable(configPath)) {
    fail(`Error: Config file "${rawConfigPath}" is not readable.`);
  }

  const content = fs.readFileSync(configPath, "utf-8");
  const pairs = parseConfigFile(content, baseDir);

  const isTTY = process.stdout.isTTY;
  const green = isTTY ? "\x1b[32m" : "";
  const reset = isTTY ? "\x1b[0m" : "";

  // # unlink mode
  if (options.unlink) {
    const failures = unlinkPairs(pairs, `${green}UNLINKED${reset}`);
    if (failures > 0) {
      fail(`Error: failed to unlink ${failures} pair(s) - see errors above.`);
    }
    return;
  }

  // # delete mode
  if (options.delete) {
    deletePairs(pairs, `${green}DELETED${reset}`);
    return;
  }

  // # validation phase
  const errors: string[] = [];

  // entries for gitignore are computed here (not after execution phase),
  // so path B which gitignore can't reach is reported before anything is changed
  const gitignoreEntries: string[] = [];

  // resolved path B -> first pair using it
  const seenB = new Map<string, ParsedPair>();

  for (const pair of pairs) {
    const isHardlink = pair.kind === "hardlink";
    const labelB = isHardlink ? "File B" : "Symlink B";

    // - the same path B used by two pairs with different path A (or different arrow) - only one of them can win,
    //   and the second one would replace B without content check (B didn't exist yet during validation)
    const first = seenB.get(pair.resolvedB);
    if (first === undefined) {
      seenB.set(pair.resolvedB, pair);
    } else if (first.resolvedA !== pair.resolvedA || first.isDir !== pair.isDir || first.kind !== pair.kind) {
      errors.push(
        `${labelB} [${pair.rawB}] error:\n   Path B is used by more than one pair with different path A or different arrow: [${first.rawA} ${first.arrow}] and [${pair.rawA} ${pair.arrow}]: "${pair.resolvedB}"`
      );
      continue;
    }

    // hardlink pair ("->")           - checks in the order described in PLAN.md live in validateFilePair()
    // symlink pair ("~>" or "~~>")   - path B has to be (or become) a symlink to file/directory A
    //   --aggressive: path B which is in the way is not an error, the reason why it will be replaced lands in pair.overwritten
    if (pair.optional && !fs.existsSync(pair.resolvedA)) {
      // optional pair ("->?", "~>?", "~~>?") and nothing under path A: not an error, the pair is skipped.
      // Path B is not checked (and never touched), only its entry for gitignore is still added below
      pair.skipped = true;
    } else {
      const pairError = isHardlink
        ? validateFilePair(pair, options.aggressive)
        : validateSymlinkPair(pair, options.aggressive);
      if (pairError !== null) {
        errors.push(pairError);
        continue;
      }
    }

    // - with --gitignore: path B has to be inside of the directory of gitignore file
    if (resolvedGitignore) {
      // for symlinks to directories no trailing "/" on purpose, git sees symlink as a file and "link/" would not match it
      const entry = toGitignoreEntry(path.dirname(resolvedGitignore), pair.resolvedB);
      if (entry === null) {
        errors.push(
          `${labelB} [${pair.rawB}] error:\n   Path is outside of the directory of gitignore file "${resolvedGitignore}" - gitignore cannot ignore it: "${pair.resolvedB}"`
        );
        continue;
      }
      gitignoreEntries.push(entry);
    }
  }

  if (errors.length > 0) {
    // every error followed by empty line
    fail(errors.join("\n\n") + "\n");
  }

  // # execution phase
  for (const pair of pairs) {
    console.log(`\n${pair.rawLine}`);

    if (pair.skipped) {
      console.log(`   Skipped: optional pair ("${pair.arrow}"), path A does not exist: "${pair.resolvedA}"`);
      continue;
    }

    try {
      const changed =
        pair.kind === "hardlink"
          ? executeFilePair(pair, `${green}CHANGED${reset}`)
          : // symlink pair - symlink B -> A
            executeSymlinkPair(pair, `${green}CHANGED${reset}`);
      // --aggressive: say what was wrong with path B which was just replaced
      // (not for the second of two identical pairs - the first one already replaced it)
      if (changed && pair.overwritten !== undefined) {
        console.log(`   ${green}OVERWRITTEN${reset}: ${pair.overwritten}`);
      }
    } catch (err) {
      // something changed on disk between validation and execution (or validation missed something)
      fail(
        `Error: failed on line "${pair.rawLine.trim()}": ${
          (err as Error).message
        }\n   Lines above were already processed, this line and lines below were not.`
      );
    }
  }

  // Gitignore update phase
  if (resolvedGitignore) {
    console.log(`\nGitignore check: "${resolvedGitignore}"`);
    const { changed, added } = updateGitignore(resolvedGitignore, gitignoreEntries);
    if (changed) {
      console.log(`   ${green}CHANGED${reset}: Added to gitignore:`);
      for (const entry of added) {
        console.log(`      + ${entry}`);
      }
    } else {
      console.log(`   No changes: all target paths already present in gitignore`);
    }
  }
}

/**
 * true when this file is the script executed by node (not imported by other module).
 * fileURLToPath (not URL.pathname - that one stays percent-encoded and never matches path with spaces),
 * realpath to also match when script is launched through a symlink.
 */
function isMain(): boolean {
  if (!process.argv[1]) {
    return false;
  }
  const self = fileURLToPath(import.meta.url);
  try {
    return fs.realpathSync(process.argv[1]) === fs.realpathSync(self);
  } catch {
    return path.resolve(process.argv[1]) === self;
  }
}

if (isMain()) {
  run(process.argv.slice(2)).catch((err) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
