/**
 * Tab "Projects": list of projects + create / edit / delete (see ../express/ENDPOINTS.md "Projects").
 *
 * A project = git repository (its url normalised to the name of the project, ../lib/projectName.ts),
 * directory where it is checked out (relative to AGENTS_MD_WORKDIR or absolute) and list of its md files
 * (relative to that directory: AGENTS.md, docs/MY_FILE.md). Stored by the server as one json file per project.
 *
 * Create and edit: one modal (/lib/popover/PopoverModal.tsx, "popover-react-modal-dialog" skill) -
 * ProjectEditor.tsx, shared with the tab "Project" (ProjectTab.tsx).
 *   create - git url is typed (ssh or https form), the name it gives is shown live below the field
 *   clone  - create, with the form filled with the data of the cloned project (button "Clone" of a row)
 *   edit   - the name can't be changed, only the directory and md files
 *   create from the url - ?t=projects&new_project_git=...&project_dir=...&md_files=AGENTS.md,CLAUDE.md opens the
 *            create form filled with these values (link built by ../cli/new_project.sh), see the effect below
 * Create and clone: collision of the name / directory with an existing project blocks saving (ProjectEditor.tsx).
 * "snippets" of every md file are not edited here (yet): sent back as they were received.
 *
 * Flag in the first column (GET /project/list?sync=1, cmd "projects" of matcher): is every md file of the project in
 * sync with its "snippets" list - all listed snippets are matching the md file and no other snippet is matching it.
 *   in sync - nothing rendered, not in sync - black and white "X" svg (tooltip: what to correct),
 *   "?" - matcher didn't say (sync_error)
 * The flag (X, ?) is a link to the tab "Project" with the first md file which is not in sync opened.
 *
 * Fuzzy search above the table (ProjectFilters.tsx, state in the url: useProjectsSearchParams): name, directory,
 * md files, snippets, multi select of snippets of the library (exact, url: &pl=) + priority and the formula of the score. Every change runs POST /agents_md/project/search
 * (debounced; cmd "projects_search" of matcher - it searches its list of projects kept in memory, so it is fast).
 * The search only orders the table, it never limits it: always all projects, the ones with any score above 0 on
 * the top and green, with the score of every criterion in its column. What gave the score is marked (Highlight.tsx)
 * in the name, the directory and the md files. Data of the rows (and the sync flag) still come from
 * GET /project/list?sync=1 - the search gives only the order and the scores, merged by name.
 *
 * Checkbox "Not in sync" (agents-md-projects-not-in-sync, &pi=1 in the url): only projects with "in_sync": false
 * stay in the table (filtered in the browser from the loaded list, works together with the search).
 *
 * Checkbox "not have" (agents-md-projects-search-not-have, &ph=1 in the url), on the left of "Snippets (select)":
 * only projects where at least one of the selected snippets is not listed by any md file stay in the table. Also
 * filtered in the browser; the selected snippets are not sent to the search then.
 *
 *   <ProjectsTab />
 */
import React, { useEffect, useId, useRef, useState } from "react";

import { api, type ProjectSearchItem, type ProjectSearchResponse, type SearchResponse } from "./api.ts";

import { normaliseGitUrl } from "../lib/projectName.ts";

import ProjectEditor, { type InitialProject } from "./ProjectEditor.tsx";

import ProjectFilters, { givenFields } from "./ProjectFilters.tsx";

import { Fuzzy } from "./Highlight.tsx";

import ScoreTip from "./ScoreTip.tsx";

import FileLine from "./FileLine.tsx";

import SyncX from "./SyncX.tsx";

// dark tooltip of the flags (.agents_md_snippet_sync_hint), the same as the one of the flag of a snippet
import "./SnippetSync.css";

import { useNewProjectParams, useProjectsSearchParams, useTabParams } from "./urlState.ts";

import "./ProjectsTab.css";

export type MdFile = {
  md_file: string;
  snippets: string[];
};

// response of GET / POST / PUT /agents_md/project
export type Project = {
  name: string;
  ssh: string;
  https: string;
  project_dir: string;
  project_dir_abs: string;
  md_files: MdFile[];
  // command which opens a file of the project in an IDE (../express/lib/openCommand.ts): the one of the json
  // file of the project, or the default of ../config.json when it has none (open_command_default: true)
  open_command: string;
  open_command_default: boolean;
};

// sync of one md file, from cmd "projects" of matcher (../matcher/MATCHER.md "Projects")
export type MdFileSync = {
  md_file: string;
  md_file_abs: string;
  exists: boolean;
  // null: not known - the repository of the project is not cloned on this machine
  in_sync: boolean | null;
  // listed in "snippets" but not matching the md file
  missing: string[];
  // matching the md file but not listed in "snippets"
  extra: string[];
  // listed + matching, but overlapping another listed + matching one (MATCHER.md "Overlapping snippets")
  conflicts: string[];
  // listed + matching, but the text in the md file is not exactly the body of the snippet (similarity below 100)
  stale: { snippet: string; similarity: number }[];
  error: string | null;
};

// element of GET /project/list?sync=1
export type ProjectWithSync = Project & {
  // null: not known - matcher didn't answer, or the project is not cloned here (cloned: false)
  in_sync: boolean | null;
  // false: the directory of the project doesn't exist - the repository is not cloned on this machine.
  // Not a problem of sync: nothing can be compared and nothing can be fixed here. Marked grey, not with the "X"
  cloned: boolean | null;
  sync: MdFileSync[] | null;
};

/**
 * Grey mark of a project (or an md file) whose repository is not cloned on this machine: a dashed square with
 * a dash - "nothing here", on purpose not the black "X" of SyncX.tsx: it is not a problem of sync.
 */
export function NotCloned() {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" aria-label="repository not cloned here" style={{ display: "block" }}>
      <rect x="0.5" y="0.5" width="15" height="15" fill="white" stroke="#9aa0a6" strokeDasharray="2 2" />
      <path d="M4 8 L12 8" stroke="#9aa0a6" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

/**
 * Url of this page as it is now + the form "Edit" of the given project opened (&pe=name): href of "Edit" of a row.
 *
 *   editUrl("github.com:a__b.git")   // "/pages/.../index.html?t=projects&pe=github.com%3Aa__b.git"
 */
function editUrl(project: string): string {
  const url = new URL(location.href);

  url.searchParams.set("pe", project);

  return `${url.pathname}${url.search}`;
}

// tooltip of the flag: what is not in sync, per md file
function syncTitle(project: ProjectWithSync): string {
  // the whole project is not here: nothing about its md files and snippets
  if (project.cloned === false) {
    return [
      "repository is not cloned on this machine - directory of the project doesn't exist:",
      project.project_dir_abs,
      "",
      project.ssh,
      project.https,
    ].join("\n");
  }

  if (project.sync === null) {
    return "sync unknown - matcher didn't answer";
  }

  if (project.in_sync) {
    return "all md files in sync with their snippets";
  }

  return project.sync
    .filter((row) => !row.in_sync)
    .map((row) => {
      const lines = [`${row.md_file}:`];

      if (row.error) {
        lines.push(`  ${row.error}`);
      }

      if (row.missing.length > 0) {
        lines.push(`  listed, not in the file: ${row.missing.join(", ")}`);
      }

      if (row.extra.length > 0) {
        lines.push(`  in the file, not listed: ${row.extra.join(", ")}`);
      }

      if (row.conflicts?.length > 0) {
        lines.push(`  listed, but overlapping each other (choose one): ${row.conflicts.join(", ")}`);
      }

      if (row.stale?.length > 0) {
        lines.push(
          `  in the file, but not the same as the snippet: ${row.stale.map((s) => `${s.snippet} (${s.similarity}%)`).join(", ")}`
        );
      }

      return lines.join("\n");
    })
    .join("\n");
}

export default function ProjectsTab() {
  // link on the name of a project: opens the tab "Project" with this project (?t=project&project=...)
  const { setParams } = useTabParams();

  const [list, setList] = useState<ProjectWithSync[]>([]);

  // invalid json files of projects, reported by the server
  const [errors, setErrors] = useState<string[]>([]);

  const [loading, setLoading] = useState(false);

  const [error, setError] = useState<string | null>(null);

  // matcher couldn't say which projects are in sync (the list is shown anyway, flags "?")
  const [syncError, setSyncError] = useState<string | null>(null);

  /**
   * Modal with the form of a project (ProjectEditor.tsx). Two sources:
   *   "Edit" of a row       - the url (&pe=name of the project, `edited` below): "Edit" is a link, so it can be
   *                           opened in a new browser tab and the page comes with the form of that project opened;
   *                           reload keeps it
   *   new project / "Clone" - state `other`: undefined = none, null = new project, project = the one to copy
   * `editing` (computed below, where the url and the list are known) is what the modal gets: `other` when a new /
   * cloned one is opened, otherwise the project named in the url (once the list is loaded).
   */
  const [other, setOther] = useState<Project | null | undefined>(undefined);

  // closes the modal (undefined) / opens the form of a new project (null). Both: no project is edited anymore
  function setEditing(value: null | undefined) {
    setOther(value);

    if (query.edit !== "") {
      setQuery("edit", "");
    }
  }

  // true: the project in "editing" is not edited but copied - create mode, form filled with its data
  const [clone, setClone] = useState(false);

  // values the form of a new project starts with (from the url, see the effect below). undefined: empty form
  const [initial, setInitial] = useState<InitialProject | undefined>(undefined);

  // opens the modal: project = null - new, project - edit it, project + copy - new one filled with it
  function open(project: Project | null, copy = false) {
    setClone(copy);

    setInitial(undefined);

    // edit: the project goes to the url, the modal follows it
    if (project !== null && !copy) {
      setOther(undefined);

      setQuery("edit", project.name);

      return;
    }

    // new / clone: state. The url doesn't point to an edited project anymore
    setOther(project);

    if (query.edit !== "") {
      setQuery("edit", "");
    }
  }

  /**
   * Form "New project" filled from the url (link built by ../cli/new_project.sh, "ai agents_md -- new_project"):
   *   ?t=projects&new_project_git=git@github.com:owner/repo.git&project_dir=dir/of/repo&md_files=AGENTS.md,CLAUDE.md
   * Tab opened with "new_project_git": the form is opened with these values (nothing is saved until "Create
   * project"), and the params are removed from the url - reload / back to this tab doesn't open the form again.
   * That repository is already a project: no form, the tab "Project" with it is opened.
   */
  const { params: fromUrl, setParams: setFromUrl } = useNewProjectParams();

  useEffect(() => {
    if (fromUrl.git === "") {
      return;
    }

    const initial = { url: fromUrl.git, project_dir: fromUrl.project_dir, md_files: [...fromUrl.md_files] };

    // used once: reload / back to this tab doesn't do it again
    setFromUrl({ git: null, project_dir: null, md_files: null });

    // not a new project, the form "New project" filled with it
    function openForm() {
      setClone(false);

      setInitial(initial);

      setEditing(null);
    }

    /**
     * The repository of the link is already a project (the link is old, or it was made by something which didn't
     * check): there is nothing to create - its page is opened instead of a form which could only say
     * "project already exists". Asked from the server, the list of this tab may not be loaded yet.
     */
    let name: string;

    try {
      name = normaliseGitUrl(initial.url);
    } catch (e) {
      // not a git url: the form shows what is wrong with it
      openForm();

      return;
    }

    api("GET", `/project?name=${encodeURIComponent(name)}`).then(
      () => setParams({ tab: "project", project: name }),
      // 404 (or the server didn't answer): a new project
      openForm
    );
  }, [fromUrl.git]);

  // exclude_missing (checkbox, declared below with the other values of the url) is the one of the render this
  // function belongs to: it is only called from effects and handlers, so always with the current value
  async function load() {
    setLoading(true);
    setError(null);

    try {
      // exclude_missing: filtered by matcher - projects not cloned on this machine are not in the answer
      const json = await api<{ list: ProjectWithSync[]; errors: string[]; sync_error: string | null }>(
        "GET",
        `/project/list?sync=1${exclude_missing ? "&exclude_missing=1" : ""}`
      );

      setList(json.list);
      setErrors(json.errors);
      setSyncError(json.sync_error);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  // filters of the fuzzy search: values straight from the url, setParam writes them there
  const { params: query, setParam: setQuery } = useProjectsSearchParams();

  const { name, project_dir, md_files, snippets, snippets_list, not_have, priority, not_in_sync, exclude_missing } =
    query;

  // paths of all snippets of the library, options of the multi select of the filters (ProjectFilters.tsx).
  // Search of snippets without criteria lists all of them (matcher keeps them in memory)
  const [allSnippets, setAllSnippets] = useState<string[]>([]);

  useEffect(() => {
    api<SearchResponse>("POST", "/snippet/search", {})
      .then((json) => setAllSnippets(json.list.map((item) => item.snippet).sort()))
      .catch((e) => setSearchError(`list of snippets: ${(e as Error).message}`));
  }, []);

  // what the modal shows, see the comment of `other`: new / clone from the state, otherwise the project of the url
  const editing: Project | null | undefined =
    other !== undefined ? other : query.edit !== "" ? list.find((project) => project.name === query.edit) : undefined;

  // the list is loaded on start and again whenever "Exclude missing projects" changes (the server filters it)
  useEffect(() => {
    load();
  }, [exclude_missing]);

  // id of the checkbox "Exclude missing projects" (label "for")
  const excludeMissingId = useId();

  // id of the checkbox "Not in sync" (label "for")
  const notInSyncId = useId();

  // prefix of ids of the tooltips of the flags in the first column (one tooltip per project)
  const syncTipId = useId();

  // tooltip of the column "score": breakdown of the score of the hovered row (ScoreTip.tsx)
  const scoreTipId = `${syncTipId}-score`;

  const [scoreItem, setScoreItem] = useState<ProjectSearchItem | null>(null);

  // answer of the search: order of the projects + their scores. null: not asked yet (the table is sorted by name)
  const [ranking, setRanking] = useState<ProjectSearchItem[] | null>(null);

  const [searchError, setSearchError] = useState<string | null>(null);

  // number of the last request: responses of older ones (still typing) are ignored
  const lastRequest = useRef(0);

  /**
   * Search on every change of the filters (debounced) and of the list (create / edit / delete / "Refresh":
   * the same search again). Nothing to search for: no request, the table is sorted by name as the list is.
   */
  useEffect(() => {
    if (givenFields(query, not_have).length === 0) {
      lastRequest.current++;

      setRanking(null);
      setSearchError(null);

      return;
    }

    const timer = setTimeout(async () => {
      const request = ++lastRequest.current;

      try {
        const json = await api<ProjectSearchResponse>("POST", "/project/search", {
          name,
          project_dir,
          md_files,
          snippets,
          // "not have": they filter the rows below, projects which list them must not go up
          snippets_list: not_have ? [] : snippets_list,
          priority,
        });

        if (request === lastRequest.current) {
          setRanking(json.list);
          setSearchError(null);
        }
      } catch (e) {
        if (request === lastRequest.current) {
          setSearchError((e as Error).message);
        }
      }
    }, 250);

    return () => clearTimeout(timer);
  }, [name, project_dir, md_files, snippets, snippets_list.join(","), not_have, priority, list]);

  // true: at least one of the selected snippets is not listed by any md file of the project
  function lacksSelected(project: Project): boolean {
    return snippets_list.some((snippet) => !project.md_files.some((row) => row.snippets.includes(snippet)));
  }

  /**
   * Rows of the table: projects of the list in the order of the search, each with its scores.
   * Projects the search didn't return (not asked yet, project created a moment ago) stay at the end, without scores.
   */
  const rows: { project: ProjectWithSync; found?: ProjectSearchItem }[] = [
    ...(ranking ?? []).flatMap((found) => {
      const project = list.find((project) => project.name === found.name);

      return project ? [{ project, found }] : [];
    }),
    ...list.filter((project) => !ranking?.some((found) => found.name === project.name)).map((project) => ({ project })),
    // checkbox "Not in sync": only projects matcher reported as "in_sync": false (unknown - null - is not shown either)
  ]
    .filter(({ project }) => !not_in_sync || project.in_sync === false)
    // checkbox "not have". No snippet selected: nothing to filter by, all projects stay
    .filter(({ project }) => !not_have || snippets_list.length === 0 || lacksSelected(project));

  // one popconfirm for "Delete" of all rows ("popover-react-popconfirm" skill): the project it asks about
  const [removing, setRemoving] = useState<Project | null>(null);

  const confirmId = useId();

  const confirm = useRef<HTMLDivElement | null>(null);

  // "Delete" of a row: the popconfirm is opened next to that button, nothing is deleted yet
  function askRemove(project: Project, button: HTMLElement) {
    setRemoving(project);

    (confirm.current as any)?.showPopover({ source: button });
  }

  // "Yes" of the popconfirm
  async function remove(project: Project) {
    setError(null);

    try {
      await api("DELETE", `/project?name=${encodeURIComponent(project.name)}`);

      await load();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <div className="agents_md_projects">
      {/* buttons on the left, number of projects on the very right of the same row (ProjectsTab.css) */}
      <p className="agents_md_projects_bar">
        <button type="button" onClick={() => open(null)} data-testid="agents-md-projects-create">
          New Project
        </button>{" "}
        <button
          type="button"
          className="secondary"
          onClick={load}
          disabled={loading}
          data-testid="agents-md-projects-refresh"
        >
          {loading ? "Loading..." : "Refresh"}
        </button>
        {/*
          "Exclude missing projects": projects whose repository is not cloned on this machine (grey in the table)
          are not listed. Filtered on the server, by matcher (cmd "projects" with "exclude_missing") - the list is
          loaded again on every change. State in the url: &px=1.
          gcp-css checkbox: flat .checkbox-wrapper, input first, label directly after it
        */}
        <span className="checkbox-wrapper" style={{ "--gcp-css-field-gap": "0px" } as React.CSSProperties}>
          <input
            type="checkbox"
            id={excludeMissingId}
            checked={exclude_missing}
            onChange={(e) => setQuery("exclude_missing", e.target.checked)}
            data-testid="agents-md-projects-exclude-missing"
          />
          <label htmlFor={excludeMissingId}>Exclude missing projects</label>
        </span>
        {/* shown in the table / all: differ when the checkbox "Not in sync" or "not have" hides some */}
        <span className="agents_md_projects_count" data-testid="agents-md-projects-count">
          Projects: {rows.length === list.length ? list.length : `${rows.length} of ${list.length}`}
        </span>
      </p>

      {/* fuzzy search: name, directory, md files, snippets, priority + formula. It orders the table below */}
      <ProjectFilters
        value={query}
        onChange={(key, value) => setQuery(key, value)}
        allSnippets={allSnippets}
        notHave={not_have}
        onNotHave={(value) => setQuery("not_have", value)}
        /*
          Checkbox "Not in sync", on the left of "priority" in the same line.
          ticked: only projects with "in_sync": false stay in the table (state in the url: &pi=1).
          gcp-css checkbox: flat .checkbox-wrapper, input first, label directly after it.
          --gcp-css-field-gap 0: no space below the wrapper, it shares the line with the priority
        */
        rowStart={
          <div className="checkbox-wrapper" style={{ "--gcp-css-field-gap": "0px" } as React.CSSProperties}>
            <input
              type="checkbox"
              id={notInSyncId}
              checked={not_in_sync}
              onChange={(e) => setQuery("not_in_sync", e.target.checked)}
              data-testid="agents-md-projects-not-in-sync"
            />
            <label htmlFor={notInSyncId}>Not in sync</label>
          </div>
        }
      />

      {error && (
        <pre className="agents_md_error" data-testid="agents-md-projects-error">
          {error}
        </pre>
      )}

      {searchError && (
        <pre className="agents_md_error" data-testid="agents-md-projects-search-error">
          search of projects: {searchError}
        </pre>
      )}

      {syncError && (
        <pre className="agents_md_error" data-testid="agents-md-projects-sync-error">
          sync of md files unknown: {syncError}
        </pre>
      )}

      {errors.length > 0 && (
        <pre className="agents_md_error" data-testid="agents-md-projects-errors">
          {errors.join("\n")}
        </pre>
      )}

      {/* agents_md_table_pretty + classes of cells below: look of the table, agents_md.entry.css */}
      <table className="agents_md_table agents_md_table_pretty" data-testid="agents-md-projects-list">
        <thead>
          <tr>
            <th aria-label="md files in sync with their snippets"></th>
            <th>project</th>
            {/* scores of the search: the total one, then one per criterion in the order of the priority */}
            <th>score</th>
            {priority.map((field) => (
              <th key={field}>{field}</th>
            ))}
            <th>directory</th>
            <th>md files</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ project, found }) => (
            <tr
              key={project.name}
              // found (green, as in the tab "Snippets"): total score or score of any criterion above 0
              className={
                [found?.score, ...priority.map((field) => found?.scores[field])].some((score) => Number(score) > 0)
                  ? "found"
                  : ""
              }
              data-testid={`agents-md-projects-row-${project.name}`}
            >
              <td className="sync">
                {/* first md file which is not in sync, opened in the tab "Project" */}
                {(() => {
                  const md = project.sync?.find((row) => !row.in_sync)?.md_file ?? "";

                  // missing: repository not cloned here - grey mark, it is not a problem of sync
                  const state =
                    project.cloned === false
                      ? "missing"
                      : project.in_sync === null
                        ? "unknown"
                        : project.in_sync
                          ? "ok"
                          : "bad";

                  // in sync: nothing to signal
                  if (state === "ok") {
                    return null;
                  }

                  // id of the tooltip of this flag ("popover-react-tooltip" skill, no "title")
                  const tipId = `${syncTipId}-${project.name}`;

                  return (
                    <>
                    <a
                      href={`?t=project&project=${encodeURIComponent(project.name)}${
                        md ? `&md=${encodeURIComponent(md)}` : ""
                      }`}
                      className={`agents_md_sync_flag ${state}`}
                      aria-describedby={tipId}
                      {...{ popovertarget: tipId, popovertargetaction: "show", "data-popover-hover": "" }}
                      onClick={(e) => {
                        if (!e.metaKey && !e.ctrlKey) {
                          e.preventDefault();

                          setParams({ tab: "project", project: project.name, md_file: md });
                        }
                      }}
                      data-testid={`agents-md-projects-sync-${project.name}`}
                      data-sync={state}
                      data-no-link-popup=""
                    >
                      {state === "bad" ? <SyncX /> : state === "missing" ? <NotCloned /> : "?"}
                    </a>
                    {/* dark tooltip: what is not in sync / that the repository is not here. One line per fact */}
                    <span
                      id={tipId}
                      data-popover
                      className="right agents_md_snippet_sync_hint"
                      data-testid={`agents-md-projects-sync-tip-${project.name}`}
                      {...{ popover: "hint" }}
                    >
                      {syncTitle(project)}
                    </span>
                    </>
                  );
                })()}
              </td>
              <td>
                {/* link to the tab "Project" of this project (?t=project&project=...) */}
                <a
                  href={`?t=project&project=${encodeURIComponent(project.name)}`}
                  // grey: the repository of the project is not cloned on this machine (ProjectsTab.css)
                  className={project.cloned === false ? "agents_md_projects_not_cloned" : undefined}
                  onClick={(e) => {
                    // plain click: only our params change, the rest of the url stays. CMD / CTRL + click: new browser tab
                    if (!e.metaKey && !e.ctrlKey) {
                      e.preventDefault();

                      setParams({ tab: "project", project: project.name });
                    }
                  }}
                  data-testid={`agents-md-projects-link-${project.name}`}
                  data-no-link-popup=""
                >
                  {/* words matching the filter "Project (fuzzy)" are marked, the same below for the other filters */}
                  <Fuzzy text={project.name} query={name} kind="name" />
                </a>
                {/*
                  on the right of the name: the directory of the project as buttons only (<FileLine input={false}>,
                  ../CONTEXT.md "Presenting files") - copy its absolute path, open the project in the IDE (its
                  directory with its first md file in front; no md files: only copy)
                */}
                <span className="agents_md_projects_dir_buttons">
                  <FileLine
                    value={project.project_dir_abs}
                    label={`directory of ${project.name}`}
                    testid={`agents-md-projects-dir-${project.name}`}
                    open={
                      project.md_files.length > 0
                        ? { name: project.name, md_file: project.md_files[0].md_file }
                        : undefined
                    }
                    input={false}
                  />
                </span>
              </td>
              {/* hover: breakdown of the score (only rows the search returned) */}
              <td data-testid={`agents-md-projects-score-${project.name}`}>
                {/* the number itself is the anchor: the tooltip opens right under it, not under the tall cell */}
                <span
                  className="agents_md_score_anchor"
                  {...(found
                    ? { popovertarget: scoreTipId, "data-popover-hover": "", "aria-describedby": scoreTipId }
                    : {})}
                  onMouseEnter={() => found && setScoreItem(found)}
                >
                  {found?.score ?? "-"}
                </span>
              </td>
              {priority.map((field) => (
                <td key={field}>{found?.scores[field] ?? "-"}</td>
              ))}
              <td className="agents_md_path">
                <Fuzzy text={project.project_dir} query={project_dir} kind="project_dir" />
              </td>
              <td className="agents_md_items">
                {project.md_files.map((row) => (
                  <div key={row.md_file}>
                    <Fuzzy text={row.md_file} query={md_files} kind="md_files" />
                  </div>
                ))}
              </td>
              <td className="actions agents_md_actions">
                {/*
                  a link, not a button: the form "Edit" of a project is a state of the url (&pe=name).
                  Plain click: only the param changes - the same page, the modal opens. CMD / CTRL + click,
                  middle click, "open in new tab": the browser opens that url, the page comes with the modal of
                  this project opened. Drawn as a link of gcp-css (ProjectsTab.css)
                */}
                <a
                  href={editUrl(project.name)}
                  className="agents_md_projects_edit"
                  onClick={(e) => {
                    if (!e.metaKey && !e.ctrlKey && !e.shiftKey) {
                      e.preventDefault();

                      open(project);
                    }
                  }}
                  data-testid={`agents-md-projects-edit-${project.name}`}
                  data-no-link-popup=""
                >
                  Edit
                </a>{" "}
                <button
                  type="button"
                  className="secondary"
                  onClick={() => open(project, true)}
                  data-testid={`agents-md-projects-clone-${project.name}`}
                >
                  Clone
                </button>{" "}
                <button
                  type="button"
                  className="secondary"
                  onClick={(e) => askRemove(project, e.currentTarget)}
                  data-testid={`agents-md-projects-delete-${project.name}`}
                >
                  Delete
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {/* one tooltip for all cells of the column "score": how the score of the hovered row was built */}
      <ScoreTip id={scoreTipId} item={scoreItem} priority={priority} testid="agents-md-projects-score-tip" />

      {/*
        One popconfirm for "Delete" of all rows ("popover-react-popconfirm" skill, popover.css is imported in
        agents_md.entry.tsx): opened next to the pressed button (showPopover({ source })), the project is in
        "removing". Click outside / Esc / "No" = no.
        Attributes lowercase in an object: react 18 types don't know them.
      */}
      <div
        ref={confirm}
        id={confirmId}
        data-popover
        className="left agents_md_projects_popconfirm"
        data-testid="agents-md-projects-delete-confirm"
        {...{ popover: "auto" }}
      >
        <p>
          Delete project <b>{removing?.name}</b>?
        </p>
        <p>Only its json file is removed, the repository is not touched.</p>
        <button
          type="button"
          className="secondary"
          autoFocus
          data-testid="agents-md-projects-delete-no"
          {...{ popovertarget: confirmId, popovertargetaction: "hide" }}
        >
          No
        </button>
        <button
          type="button"
          onClick={() => {
            confirm.current?.hidePopover();

            if (removing !== null) {
              remove(removing);
            }
          }}
          data-testid="agents-md-projects-delete-yes"
        >
          Yes, delete
        </button>
      </div>

      {/* create / clone / edit of a project */}
      <ProjectEditor
        editing={editing}
        initial={initial}
        clone={clone}
        onClose={() => setEditing(undefined)}
        onSaved={() => {
          setEditing(undefined);

          load();
        }}
      />
    </div>
  );
}
