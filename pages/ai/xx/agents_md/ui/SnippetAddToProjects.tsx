/**
 * Modal ("popover-react-modal-dialog" skill) which adds one snippet to many md files of projects at once.
 * Opened by "add to projects" of a row of the tab "Snippets" (SearchTab.tsx).
 *
 *   <SnippetAddToProjects
 *     snippet={adding}                   // path of the snippet, null: closed
 *     onClose={() => setAdding(null)}
 *     onAdded={() => reload()}           // something was written (the report may still be opened)
 *   />
 *
 * Steps:
 *   header: the title + [copy] [open in IDE] of the snippet right after it (FileLine.tsx), AGENTS_MD_STORAGE as the
 *      project (POST /agents_md/project/open {"snippet"})
 *   1. table of projects (one row per project, one column per distinct name of md file - AGENTS.md, CLAUDE.md ...:
 *      checkbox + name) with the fuzzy search of the
 *      tab "Projects" above it (ProjectFilters.tsx - the same controls, own state, not in the url): the search
 *      only orders the table, the best first (POST /agents_md/project/search). md files which already list the
 *      snippet are marked "listed" and can't be selected.
 *      Header of every md file column (no label, only the buttons): tiny buttons without labels stuck side by side (pale, the current state
 *      in the primary color), one per state all its checkboxes can go to at once. What a button does: dark
 *      tooltip on hover ("popover-react-tooltip" skill, no "title"):
 *        [all] [none]                    - nothing was picked by hand, or all / none of them were
 *        [picked] [inverse] [all] [none] - some (not all) were picked by hand: "picked" is that set,
 *                                          "inverse" its opposite. Stays like that (also on "all" / "none"
 *                                          set by a button) until a checkbox of that column is changed
 *                                          by hand: then "picked" follows it, and when all or none are
 *                                          checked by hand it is back to two buttons.
 *   2. "Add to N md files" (under the table) - POST /agents_md/snippet/add_to_projects (cmd "add_snippet" of matcher):
 *      body of the snippet appended at the end of every selected md file (not when it is already there), the
 *      snippet put on "snippets" of that md file in the json file of the project.
 *   3. the answer in another modal: one row per md file - project, md file + what happened, [copy] [open in IDE]
 *      at the line where the body is (FileLine.tsx). "Close" closes both.
 */
import React, { useEffect, useId, useState } from "react";

import { Modal } from "../../../../../lib/popover/PopoverModal.tsx";

import { api, type ProjectSearchItem, type ProjectSearchResponse, type SearchResponse } from "./api.ts";

import ProjectFilters, { type ProjectQuery } from "./ProjectFilters.tsx";

import { Fuzzy } from "./Highlight.tsx";

import FileLine from "./FileLine.tsx";

import { DEFAULT_PROJECT_PRIORITY } from "./urlState.ts";

import "./SnippetAddToProjects.css";

type Props = {
  // path of the snippet to add, null: the modal is closed
  snippet: string | null;
  onClose: () => void;
  // called after the request: md files / json files of projects may have changed
  onAdded: () => void;
};

// one row of the answer of POST /agents_md/snippet/add_to_projects (../matcher/MATCHER.md "add_snippet")
export type AddedMdFile = {
  project: string;
  md_file: string;
  project_dir_abs: string;
  md_file_abs: string;
  result: "added" | "already" | "missing" | "error";
  // lines of the body in the md file (1-based, inclusive), null: "missing" / "error"
  start: number | null;
  end: number | null;
  // the snippet was put on "snippets" of the md file by this request
  listed: boolean;
  error: string | null;
};

export type AddToProjectsResponse = {
  snippet: string;
  threshold: number;
  md_files: AddedMdFile[];
};

const EMPTY_QUERY: ProjectQuery = {
  name: "",
  project_dir: "",
  md_files: "",
  snippets: "",
  snippets_list: [],
  priority: DEFAULT_PROJECT_PRIORITY,
};

// key of a selected md file: project + md file
const key = (project: string, md_file: string) => `${project}\u0000${md_file}`;

// what happened with one md file, for a human
const RESULT: Record<AddedMdFile["result"], string> = {
  added: "added",
  already: "already there (only listed)",
  missing: "md file doesn't exist",
  error: "error",
};

export default function SnippetAddToProjects({ snippet, onClose, onAdded }: Props) {
  const open = snippet !== null;

  const [query, setQuery] = useState<ProjectQuery>(EMPTY_QUERY);

  // all projects, the best first (the search with an empty query lists all of them)
  const [projects, setProjects] = useState<ProjectSearchItem[]>([]);

  // paths of all snippets of the library: options of the multi select of the filters
  const [allSnippets, setAllSnippets] = useState<string[]>([]);

  const [selected, setSelected] = useState<Set<string>>(new Set());

  // name of md file -> keys picked by hand in its column while some, but not all of them were checked
  // ("picked" of the buttons in the header), no entry: two buttons only
  const [picked, setPicked] = useState<Record<string, string[]>>({});

  // prefix of ids of the tooltips of the buttons in the header
  const tipId = useId();

  const [sending, setSending] = useState(false);

  const [error, setError] = useState<string | null>(null);

  // answer of the add: shown in the second modal, null: not added yet
  const [done, setDone] = useState<AddToProjectsResponse | null>(null);

  // every opening: fresh state
  useEffect(() => {
    if (!open) {
      return;
    }

    setQuery(EMPTY_QUERY);
    setSelected(new Set());
    setPicked({});
    setSending(false);
    setError(null);
    setDone(null);

    api<SearchResponse>("POST", "/snippet/search", {})
      .then((json) => setAllSnippets(json.list.map((item) => item.snippet).sort()))
      .catch(() => setAllSnippets([]));
  }, [snippet]);

  // search on every change of the filters (debounced), responses of older requests are ignored
  useEffect(() => {
    if (!open) {
      return;
    }

    let ignore = false;

    const timer = setTimeout(async () => {
      try {
        const json = await api<ProjectSearchResponse>("POST", "/project/search", query);

        if (!ignore) {
          setProjects(json.list);
          setError(null);
        }
      } catch (e) {
        if (!ignore) {
          setError((e as Error).message);
        }
      }
    }, 250);

    return () => {
      ignore = true;

      clearTimeout(timer);
    };
  }, [
    open,
    query.name,
    query.project_dir,
    query.md_files,
    query.snippets,
    query.snippets_list.join(","),
    query.priority.join(","),
  ]);

  // one row per md file of every valid project, in the order of the search
  const rows = projects.flatMap((project) =>
    project.md_files.map((row) => ({
      project,
      md_file: row.md_file,
      // md file lists the snippet already: nothing to add
      listed: row.snippets.includes(snippet ?? ""),
    }))
  );

  // distinct names of md files of all projects: one column each
  const mdNames = [...new Set(rows.map((row) => row.md_file))].sort();

  // keys of all md files with that name which can be selected
  const selectable = (md_file: string) =>
    rows.filter((row) => row.md_file === md_file && !row.listed).map((row) => key(row.project.name, row.md_file));

  // checkbox changed by hand: "picked" of its column follows it, gone when all or none are checked
  function toggle(id: string, md_file: string) {
    const next = new Set(selected);

    if (next.has(id)) {
      next.delete(id);
    } else {
      next.add(id);
    }

    setSelected(next);

    const keys = selectable(md_file);

    const on = keys.filter((k) => next.has(k));

    const { [md_file]: _, ...rest } = picked;

    if (on.length > 0 && on.length < keys.length) {
      setPicked({ ...rest, [md_file]: on });
    } else {
      setPicked(rest);
    }
  }

  // button of the header: exactly `ids` checked in the column of that md file, "picked" stays
  function setColumn(md_file: string, ids: string[]) {
    const next = new Set(selected);

    selectable(md_file).forEach((k) => next.delete(k));

    ids.forEach((k) => next.add(k));

    setSelected(next);
  }

  // states the column of that md file can go to: 2 (all, none) or 4 (+ picked, inverse)
  function states(md_file: string) {
    const keys = selectable(md_file);

    const mine = (picked[md_file] ?? []).filter((k) => keys.includes(k));

    const list = [
      { id: "all", label: `check all ${keys.length}`, ids: keys },
      { id: "none", label: "uncheck all", ids: [] as string[] },
    ];

    if (mine.length > 0 && mine.length < keys.length) {
      const inverse = keys.filter((k) => !mine.includes(k));

      list.unshift(
        { id: "picked", label: `check only the ${mine.length} picked by hand`, ids: mine },
        { id: "inverse", label: `check the opposite of picked by hand (${inverse.length})`, ids: inverse }
      );
    }

    const on = keys.filter((k) => selected.has(k));

    return list.map((state) => ({
      ...state,
      active: state.ids.length === on.length && state.ids.every((k) => selected.has(k)),
    }));
  }

  async function add() {
    setSending(true);
    setError(null);

    try {
      const targets = rows
        .filter((row) => selected.has(key(row.project.name, row.md_file)))
        .map((row) => ({ project: row.project.name, md_file: row.md_file }));

      setDone(await api<AddToProjectsResponse>("POST", "/snippet/add_to_projects", { snippet, targets }));

      onAdded();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSending(false);
    }
  }

  return (
    <>
      <Modal
        open={open && done === null}
        onClose={onClose}
        header={
          <>
            Add snippet to projects: {snippet ?? ""}
            {/*
              right after the title (not pushed to the "x"): [copy] [open in IDE] of the snippet (<FileLine
              input={false}>, ../CONTEXT.md "Presenting files"), AGENTS_MD_STORAGE as the project
            */}
            {snippet !== null && (
              <span className="agents_md_add_to_projects_open">
                <FileLine
                  value={snippet}
                  label={`snippet ${snippet}`}
                  testid="agents-md-add-to-projects-open"
                  open={{ snippet }}
                  input={false}
                />
              </span>
            )}
          </>
        }
        width="1100px"
        lightDismiss={false}
        animation="fade"
        {...{ class: "gcp-css" }}
        data-testid="agents-md-add-to-projects"
        footer={
          <>
            <button
              type="button"
              className="secondary"
              onClick={onClose}
              data-testid="agents-md-add-to-projects-cancel"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={add}
              disabled={selected.size === 0 || sending}
              data-testid="agents-md-add-to-projects-add"
            >
              {sending ? "Adding..." : `Add to ${selected.size} md file(s)`}
            </button>
          </>
        }
      >
        <div className="agents_md_add_to_projects">
          <ProjectFilters
            value={query}
            onChange={(field, value) => setQuery((current) => ({ ...current, [field]: value }))}
            allSnippets={allSnippets}
            testid="agents-md-add-to-projects-search"
          />

          <table className="agents_md_table agents_md_table_pretty" data-testid="agents-md-add-to-projects-table">
            <thead>
              <tr>
                <th>project</th>
                {mdNames.map((md_file) => (
                  <th key={md_file} data-testid={`agents-md-add-to-projects-column-${md_file}`}>
                    {/* no label: the name of the md file is in every cell of the column and in the tooltips */}
                    {selectable(md_file).length > 0 && (
                      <span className="agents_md_add_to_projects_states no-gcp-css">
                        {states(md_file).map((state) => {
                          const id = `${tipId}-${md_file}-${state.id}`;

                          const testid = `agents-md-add-to-projects-column-${md_file}-${state.id}`;

                          const text = `${md_file}: ${state.label}${state.active ? " (current)" : ""}`;

                          return (
                            <React.Fragment key={state.id}>
                              <button
                                type="button"
                                className={state.active ? "active" : ""}
                                aria-pressed={state.active}
                                aria-label={text}
                                onClick={() => setColumn(md_file, state.ids)}
                                data-testid={testid}
                                {...{
                                  popovertarget: id,
                                  popovertargetaction: "show" as const,
                                  "data-popover-hover": "",
                                }}
                              />
                              <span
                                id={id}
                                data-popover
                                className="top agents_md_snippet_sync_hint"
                                data-testid={`${testid}-tip`}
                                {...{ popover: "hint" }}
                              >
                                {text}
                              </span>
                            </React.Fragment>
                          );
                        })}
                      </span>
                    )}
                  </th>
                ))}
                <th>score</th>
              </tr>
            </thead>
            <tbody>
              {/* one row per project, one cell per distinct name of md file: checkbox + name, empty when the project has no such md file */}
              {projects
                .filter((project) => project.md_files.length > 0)
                .map((project) => (
                  <tr key={project.name}>
                    <td>
                      <Fuzzy text={project.name} query={query.name} kind="name" />
                    </td>
                    {mdNames.map((name) => {
                      const found = project.md_files.find((row) => row.md_file === name);

                      if (!found) {
                        return <td key={name}></td>;
                      }

                      const { md_file, snippets } = found;

                      const id = key(project.name, md_file);

                      // md file lists the snippet already: nothing to add
                      const listed = snippets.includes(snippet ?? "");

                      const testid = `agents-md-add-to-projects-row-${project.name}-${md_file}`;

                      return (
                        <td key={name}>
                          <label
                            className={[
                              "agents_md_add_to_projects_md",
                              listed ? "listed" : "",
                              selected.has(id) ? "selected" : "",
                            ].join(" ")}
                          >
                            <input
                              type="checkbox"
                              checked={selected.has(id)}
                              disabled={listed}
                              onChange={() => toggle(id, md_file)}
                              aria-label={`add to ${md_file} of ${project.name}`}
                              data-testid={`${testid}-check`}
                            />
                            <Fuzzy text={md_file} query={query.md_files} kind="md_files" />
                            {listed && <span className="agents_md_add_to_projects_listed">listed</span>}
                          </label>
                        </td>
                      );
                    })}
                    <td>{project.score ?? "-"}</td>
                  </tr>
                ))}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={mdNames.length + 2}>no md files of projects</td>
                </tr>
              )}
            </tbody>
          </table>

          {error && (
            <pre className="agents_md_error" data-testid="agents-md-add-to-projects-error">
              {error}
            </pre>
          )}
        </div>
      </Modal>

      {/* step 3: what happened with every selected md file */}
      <Modal
        open={open && done !== null}
        onClose={onClose}
        header={`Snippet added: ${snippet ?? ""}`}
        width="1100px"
        lightDismiss={false}
        animation="fade"
        {...{ class: "gcp-css" }}
        data-testid="agents-md-add-to-projects-report"
        footer={
          <button type="button" onClick={onClose} data-testid="agents-md-add-to-projects-report-close">
            Close
          </button>
        }
      >
        <table className="agents_md_table agents_md_table_pretty agents_md_add_to_projects_report">
          <thead>
            <tr>
              <th>project</th>
              <th>md file</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {done?.md_files.map((row) => {
              const testid = `agents-md-add-to-projects-report-${row.project}-${row.md_file}`;

              return (
                <tr key={key(row.project, row.md_file)} className={row.result} data-testid={testid}>
                  <td>{row.project}</td>
                  <td>
                    {row.md_file}
                    {row.start !== null && <span className="lines">:{row.start}</span>}
                    <span className="result" data-testid={`${testid}-result`}>
                      {RESULT[row.result]}
                    </span>
                    {row.error && <span className="error">{row.error}</span>}
                  </td>
                  <td>
                    {row.md_file_abs !== "" && (
                      <FileLine
                        value={row.md_file_abs}
                        label={`${row.md_file} of ${row.project}`}
                        testid={`${testid}-file`}
                        open={{ name: row.project, md_file: row.md_file, line: row.start ?? 1 }}
                        input={false}
                      />
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Modal>
    </>
  );
}
