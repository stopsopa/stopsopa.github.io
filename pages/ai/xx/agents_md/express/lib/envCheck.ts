/**
 * Check of the env vars of agents_md, done once when the server starts: ../index.ts calls it when that module
 * is loaded (imported by ../../../../../../server.ts) and throws with the problems.
 * EVERY env var with the prefix AGENTS_MD_ has to exist and has to make sense, otherwise the server doesn't start
 * (../../CHANGE_SNIPPET_CONTENT.md "Env vars"). The matcher binary (../../matcher/src/main.rs) and the shell
 * scripts (../../matcher/request.sh, ../../cli/matcher.sh) check the same list on their own.
 *
 * Why on start and not when a request comes: a missing variable used to fail only single requests (500),
 * found late and one by one. Here all problems are listed together before anything is served.
 *
 *   const problems = agentsMdEnvProblems("/abs/root/of/the/repository");
 *   // [] - all good
 *   // ["env var AGENTS_MD_STORAGE is not set (data directory of agents_md ...)", ...]
 *
 * | env var                          | has to be                                                               |
 * | -------------------------------- | ----------------------------------------------------------------------- |
 * | AGENTS_MD_WORKDIR                | absolute path of an existing directory                                  |
 * | AGENTS_MD_STORAGE            | existing directory (relative: from AGENTS_MD_WORKDIR) with:             |
 * |                                  |   config.json - existing, valid json                                    |
 * |                                  |   snippets/   - existing directory                                      |
 * |                                  |   projects/   - directory, created when missing                         |
 * |                                  |   reports/    - directory, created when missing                         |
 * | AGENTS_MD_MATCHER_SOCKET         | path of the unix socket (relative: from the root of the repository)     |
 * | AGENTS_MD_MATCHER_LOCK           | path of the lock file, the same                                         |
 * | AGENTS_MD_MATCHER_LOG            | path of the log file, the same                                          |
 * | AGENTS_MD_MATCHER_KEEP_ALIVE_SEC | number > 0                                                              |
 */
import fs from "node:fs";
import path from "node:path";

// trimmed value of an env var, undefined when not set or empty
function env(name: string): string | undefined {
  const value = (process.env[name] ?? "").trim();

  return value === "" ? undefined : value;
}

function isDir(dir: string): boolean {
  return fs.existsSync(dir) && fs.statSync(dir).isDirectory();
}

/**
 * All problems of the AGENTS_MD_* env vars, empty array when there is none.
 * `root`: root of the repository - working directory of matcher, base of relative AGENTS_MD_MATCHER_SOCKET / LOCK / LOG
 * (not checked here, kept for the callers).
 */
export function agentsMdEnvProblems(root: string): string[] {
  const problems: string[] = [];

  // value of a required variable, a problem when it is not set
  function required(name: string, what: string): string | undefined {
    const value = env(name);

    if (value === undefined) {
      problems.push(`env var ${name} is not set (${what})`);
    }

    return value;
  }

  let workdir = required("AGENTS_MD_WORKDIR", "absolute path, base of relative paths");

  if (workdir !== undefined) {
    if (!path.isAbsolute(workdir)) {
      problems.push(`env var AGENTS_MD_WORKDIR=>${workdir}< has to be an absolute path`);

      workdir = undefined;
    } else if (!isDir(workdir)) {
      problems.push(`env var AGENTS_MD_WORKDIR=>${workdir}< is not a directory`);

      workdir = undefined;
    }
  }

  // AGENTS_MD_STORAGE relative to AGENTS_MD_WORKDIR, undefined when it can't be resolved / doesn't exist
  let matcherDir: string | undefined;

  const matcherDirValue = required(
    "AGENTS_MD_STORAGE",
    "data directory of agents_md with config.json, snippets/, projects/, reports/"
  );

  // relative value can't be resolved without AGENTS_MD_WORKDIR - that problem is already on the list
  if (matcherDirValue !== undefined && (path.isAbsolute(matcherDirValue) || workdir !== undefined)) {
    const dir = path.resolve(workdir ?? "/", matcherDirValue);

    if (isDir(dir)) {
      matcherDir = dir;
    } else {
      problems.push(
        `env var AGENTS_MD_STORAGE=>${matcherDirValue}< (resolved: >${dir}<) doesn't exist or is not a directory`
      );
    }
  }

  // directory inside of AGENTS_MD_STORAGE. create: made when missing, otherwise it has to exist
  function directory(name: string, create: boolean) {
    if (matcherDir === undefined) {
      return;
    }

    const dir = path.join(matcherDir, name);

    if (create) {
      try {
        fs.mkdirSync(dir, { recursive: true });
      } catch (e) {}
    }

    if (!isDir(dir)) {
      problems.push(
        `AGENTS_MD_STORAGE/${name} (resolved: >${dir}<) ${
          create ? "is not a directory and can't be created" : "doesn't exist or is not a directory"
        }`
      );
    }
  }

  directory("snippets", false);
  directory("projects", true);
  directory("reports", true);

  required("AGENTS_MD_MATCHER_SOCKET", "path of the unix socket of the matcher process");
  required("AGENTS_MD_MATCHER_LOCK", "path of the lock file of the matcher process");
  required("AGENTS_MD_MATCHER_LOG", "path of the log file of the matcher process");

  if (matcherDir !== undefined) {
    const file = path.join(matcherDir, "config.json");

    try {
      JSON.parse(fs.readFileSync(file, "utf8"));
    } catch (e) {
      problems.push(
        `AGENTS_MD_STORAGE/config.json (resolved: >${file}<) can't be read or is not a valid json: ${
          (e as Error).message
        }`
      );
    }
  }

  const keepAlive = required("AGENTS_MD_MATCHER_KEEP_ALIVE_SEC", "number > 0, seconds");

  if (keepAlive !== undefined && !(Number(keepAlive) > 0)) {
    problems.push(`env var AGENTS_MD_MATCHER_KEEP_ALIVE_SEC=>${keepAlive}< should be a number > 0`);
  }

  return problems;
}
