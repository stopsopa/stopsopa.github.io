/**
 * Name of a project of agents_md: git url of a repository normalised to a form which can be a file name
 * (project is stored as ${AGENTS_MD_MATCHER_DIR}/projects/${name}.json, see ../express/ENDPOINTS.md "Projects").
 *
 * Pure functions, no node / browser api: used by express (../express/project/) and by the ui (../ui/ProjectsTab.tsx).
 *
 *   normaliseGitUrl("git@github.com:stopsopa/select-component.git")     -> "github.com:stopsopa__select-component.git"
 *   normaliseGitUrl("https://github.com/stopsopa/select-component.git") -> "github.com:stopsopa__select-component.git"
 *   normaliseGitUrl("https://github.com/stopsopa/select-component")     -> "github.com:stopsopa__select-component.git"
 *   normaliseGitUrl("github.com:stopsopa__select-component.git")        -> throws (not a git url)
 *
 *   denormaliseGitUrl("github.com:stopsopa__select-component.git")          -> "git@github.com:stopsopa/select-component.git"
 *   denormaliseGitUrl("github.com:stopsopa__select-component.git", "ssh")   -> the same
 *   denormaliseGitUrl("github.com:stopsopa__select-component.git", "https") -> "https://github.com/stopsopa/select-component.git"
 *
 *   isProjectName("github.com:stopsopa__select-component.git") -> true
 *   isProjectName("../etc/passwd")                             -> false
 *
 * Steps of normaliseGitUrl():
 *   1. "git@" or "http(s)://" is removed from the beginning
 *   2. host and path are separated with ":" (already the case in the ssh form)
 *   3. "/" at the end is removed, ".git" is added when missing (so both forms of one repository give one name)
 *   4. every "/" of the path is replaced with "__"
 *
 * normaliseGitUrl() has a copy in bash: agents_md_project_name() of ../cli/lib.sh (scripts of "ai agents_md").
 * KEEP BOTH IN SYNC.
 *
 * To keep the way back unambiguous a segment of the path can't contain "__" and can't start / end with "_"
 * (normaliseGitUrl() throws).
 */

export type GitUrlForm = "ssh" | "https";

const HOST = /^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?$/;

const SEGMENT = /^[A-Za-z0-9._-]+$/;

const NAME = /^[A-Za-z0-9.-]+:[A-Za-z0-9._-]+\.git$/;

export function normaliseGitUrl(url: string): string {
  const trimmed = String(url ?? "").trim();

  // ssh: git@host:path, https: http(s)://host/path
  const match = trimmed.match(/^git@([^:/]+):(.+)$/) ?? trimmed.match(/^https?:\/\/([^:/]+)\/(.+)$/);

  if (match === null) {
    throw new Error(
      `>${trimmed}< is not a git url, expected git@github.com:owner/repo.git or https://github.com/owner/repo.git`
    );
  }

  const host = match[1];

  if (!HOST.test(host)) {
    throw new Error(`git url >${trimmed}<: not allowed characters in the host >${host}<`);
  }

  let path = match[2].replace(/\/+$/, "");

  if (!path.endsWith(".git")) {
    path += ".git";
  }

  const segments = path.split("/");

  for (const segment of segments) {
    if (!SEGMENT.test(segment) || segment === "." || segment === "..") {
      throw new Error(`git url >${trimmed}<: not allowed segment >${segment}< (allowed characters: A-Z a-z 0-9 . _ -)`);
    }

    if (segment.includes("__") || segment.startsWith("_") || segment.endsWith("_")) {
      throw new Error(`git url >${trimmed}<: segment >${segment}< can't contain "__" and can't start / end with "_"`);
    }
  }

  return `${host}:${segments.join("__")}`;
}

// is it something normaliseGitUrl() returns - safe to be used as a file name (no "/", never "." or "..")
export function isProjectName(name: unknown): name is string {
  return typeof name === "string" && NAME.test(name);
}

export function denormaliseGitUrl(name: string, form: GitUrlForm = "ssh"): string {
  if (!isProjectName(name)) {
    throw new Error(`>${name}< is not a name of a project, expected form: github.com:owner__repo.git`);
  }

  const cut = name.indexOf(":");

  const host = name.slice(0, cut);

  const path = name
    .slice(cut + 1)
    .split("__")
    .join("/");

  if (form === "https") {
    return `https://${host}/${path}`;
  }

  return `git@${host}:${path}`;
}
