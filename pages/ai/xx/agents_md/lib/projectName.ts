/**
 * Name of a project of agents_md: git url of a repository normalised to a form which can be a file name
 * (project is stored as ${AGENTS_MD_STORAGE}/projects/${name}.json, see ../express/ENDPOINTS.md "Projects").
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
 *   4. in every segment of the path each "_" which is NOT a single "_" between two other characters is replaced
 *      with "~" ("~" can't be in a git url segment): after that no segment contains "__" or starts / ends with "_"
 *        __claude -> ~~claude,   a__b -> a~~b,   a_ -> a~,   my_repo -> my_repo (unchanged)
 *   5. segments are joined with "__" (instead of "/")
 *
 *   normaliseGitUrl("git@github.com:stopsopa/__claude.git")              -> "github.com:stopsopa__~~claude.git"
 *
 * Way back (denormaliseGitUrl()): split by "__" -> "/", then "~" -> "_". Unambiguous thanks to step 4.
 * Urls without such "_" (the common case) give exactly the same name as before step 4 existed.
 *
 * normaliseGitUrl() has a copy in bash: agents_md_project_name() of ../cli/lib.sh (scripts of "ai agents_md").
 * The way back has copies too: ../cli/matcher.sh (GIT_PATH) and repository_id() of ../matcher/src/propagate.rs.
 * KEEP ALL IN SYNC.
 */

export type GitUrlForm = "ssh" | "https";

const HOST = /^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?$/;

const SEGMENT = /^[A-Za-z0-9._-]+$/;

const NAME = /^[A-Za-z0-9.-]+:[A-Za-z0-9._~-]+\.git$/;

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
  }

  return `${host}:${segments.map(encodeSegment).join("__")}`;
}

// every "_" except a single one between two other characters -> "~" (step 4 above)
function encodeSegment(segment: string): string {
  return segment.replace(/_+/g, (run, offset: number) => {
    if (run.length === 1 && offset > 0 && offset + 1 < segment.length) {
      return run;
    }

    return "~".repeat(run.length);
  });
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
    .join("/")
    .replace(/~/g, "_");

  if (form === "https") {
    return `https://${host}/${path}`;
  }

  return `git@${host}:${path}`;
}
