/**
 * Calls of the /agents_md/... endpoints of the local dev server (see ../express/ENDPOINTS.md) and types of
 * their responses, shared by all tabs of the UI.
 *
 *   const { list, tags } = await api<SearchResponse>("POST", "/snippet/search", { tags: ["css"] });
 *   const snippet = await api<Snippet>("GET", `/snippet?file=${encodeURIComponent("css/nesting.md")}`);
 *
 * Not 2xx response -> throws Error with "error" of the response as the message,
 * + "status" (http status) and "json" (whole response) on it:
 *
 *   try { ... } catch (e) { const { status, json } = e as ApiError; }
 *
 * Every response of an endpoint which talks to matcher has "left_sec" (seconds to the idle stop of the matcher
 * process, ../express/ENDPOINTS.md). api() passes it to whoever listens - MatcherStatus.tsx counts down from it:
 *
 *   const off = onLeftSec((left_sec) => console.log(`matcher stops in ${left_sec} sec`));
 *   off(); // stop listening
 */

type LeftSecListener = (left_sec: number) => void;

const leftSecListeners = new Set<LeftSecListener>();

export function onLeftSec(listener: LeftSecListener): () => void {
  leftSecListeners.add(listener);

  return () => {
    leftSecListeners.delete(listener);
  };
}

// criteria of the search, also elements of "priority"
export type Field = "description" | "body" | "tags" | "dir" | "path";

// one md file of a project which lists the snippet in its "snippets" (cmd "snippets" of matcher)
export type SnippetSyncRow = {
  project: string;
  md_file: string;
  md_file_abs: string;
  exists: boolean;
  // false: the directory of the project doesn't exist (repository not cloned on this machine). Such a row says
  // nothing about the snippet: in_sync is null and it doesn't make the snippet "not in sync"
  cloned?: boolean;
  similarity: number;
  // similarity 100: text in the md file is exactly the body of the snippet. null: not known (cloned: false)
  in_sync: boolean | null;
  error: string | null;
};

/**
 * Added to every element of a list of snippets asked with ?sync=1 (/snippet/search, /matcher -
 * ../express/ENDPOINTS.md "?sync=1"), drawn by SnippetSync.tsx.
 */
export type SnippetSync = {
  // true: the same in every md file which lists it (or listed nowhere), false: differs somewhere, null: unknown
  in_sync?: boolean | null;
  md_files?: SnippetSyncRow[] | null;
};

// one row of POST /agents_md/snippet/search
export type SearchItem = SnippetSync & {
  snippet: string;
  score: number | null;
  scores: Record<Field, number | null>;
  // in how many projects the snippet is used (listed in "snippets" of any md file of the project)
  projects?: number;
  description: string | null;
  created: string | null;
  tags: string[];
};

export type SearchResponse = {
  list: SearchItem[];
  // all tags of all snippets
  tags: string[];
};

// criteria of the search of projects (POST /agents_md/project/search), also elements of its "priority"
export type ProjectField = "name" | "project_dir" | "md_files" | "snippets";

// one row of POST /agents_md/project/search (cmd "projects_search" of matcher)
export type ProjectSearchItem = {
  name: string;
  score: number | null;
  scores: Record<ProjectField, number | null>;
  // null: invalid json file of the project (see error)
  project_dir: string | null;
  md_files: { md_file: string; snippets: string[] }[];
  error: string | null;
};

export type ProjectSearchResponse = {
  // all projects, the best first
  list: ProjectSearchItem[];
};

// response of GET / POST / PUT /agents_md/snippet
export type Snippet = {
  meta: {
    description: string | null;
    created: string | null;
    tags: string[];
    relative_path: string;
  };
  body: string;
};

// response of POST /agents_md/matcher/compare: how much a text changed, scored by the algorithm of matcher
export type CompareResponse = {
  // 0-100, the lower of the two below: 100 only when nothing changed
  similarity: number;
  // the new text as a snippet looked for in the old one
  new_in_old: number;
  // the old text looked for in the new one
  old_in_new: number;
};

// one md file of a project which lists the saved snippet: what the save does / did with it ("propagate")
export type PropagateMdFile = {
  project: string;
  project_dir_abs: string;
  md_file: string;
  md_file_abs: string;
  exists: boolean;
  writable: boolean;
  // replaced (dry run: would be replaced), already: has the new body. The rest: not touched
  result: "replaced" | "already" | "not_found" | "not_in_sync" | "error";
  similarity: number | null;
  // lines of the md file, 1-based, inclusive
  start: number | null;
  end: number | null;
  // unified diff of the replaced block
  diff: string | null;
  // why the project is not in sync (result "not_in_sync")
  missing: string[];
  extra: string[];
  conflicts: string[];
  // not updated: update.sh of the report still has work to do for it
  in_update_sh: boolean;
  // the check which stopped the update (the ones before it passed, the ones after it were not made), null: none
  failed: "registered" | "directory" | "git" | "exists" | "writable" | "in_sync" | "found" | "write" | null;
  // remote "origin" of the directory of the project, as git gives it. null: not asked / not a git repository
  git_remote: string | null;
  error: string | null;
};

/**
 * Response of PUT /agents_md/snippet with "propagate" (../express/ENDPOINTS.md):
 *   "dryrun" - nothing was written, md_files say what would happen (no "meta" / "body" in the response)
 *   true     - the snippet was saved (response has it, as usual) and md files were updated
 */
export type PropagateResponse = Partial<Snippet> & {
  dryrun: boolean;
  // absolute path of update.sh of the report, null: dry run / nothing to update
  report: string | null;
  // dry run only: is the body different than the saved one
  body_changed?: boolean;
  // dry run only: the snippet is going to be moved, projects whose "snippets" get the new path
  rename?: { from: string; to: string; projects: string[] } | null;
  md_files: PropagateMdFile[];
  // general problems (report / journal can't be written)
  errors: string[];
  threshold?: number | null;
  // scripts/coordinate.sh executed by the server before this step (../express/lib/coordinate.ts): waiting reports
  // of older changes run first. code: exit code (null: not executed / killed), error: why it was not executed
  coordinate?: { script: string; args: string[]; code: number | null; output: string; error: string | null };
  // true: answer of the delete of a snippet (DeleteResponse) - "replaced" means "removed from the md file",
  // "already": the body is not in the md file
  remove?: boolean;
};

/**
 * Response of DELETE /agents_md/snippet with "propagate" (../express/ENDPOINTS.md):
 *   "dryrun" - nothing was written. projects: the ones which list the snippet (with project_dir_abs, md_files)
 *   true     - the snippet was deleted. projects: the ones whose json file was rewritten (error: write failed)
 */
export type DeleteResponse = PropagateResponse & {
  deleted?: string;
  projects: { name: string; project_dir_abs?: string; md_files?: string[]; error?: string | null }[];
};

// error thrown by api() for a not 2xx response
export type ApiError = Error & { status?: number; json?: any };

export async function api<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(`/agents_md${url}`, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  const json = await res.json();

  // also in responses with an error: the process was asked, so its countdown started again
  if (typeof json?.left_sec === "number") {
    leftSecListeners.forEach((listener) => listener(json.left_sec));
  }

  if (res.ok) {
    return json;
  }

  // status and the whole response: for callers which need more than the message (409 of PUT /project/md_file)
  throw Object.assign(new Error(json.error || `HTTP ${res.status}`), { status: res.status, json });
}
