/**
 * Tab "Snippets": search in the library of snippets + CRUD (see ../express/ENDPOINTS.md).
 *
 * Points 1 and 2 (the controls + formula) are SnippetFilters.tsx, reused by the popup "add snippet" (SnippetPicker.tsx).
 *
 * 1. query: path, description, body (fuzzy), tags (click to select), dir (segments of the path).
 *    dir: segments of directories picked from suggestions (DirSelect.tsx), one tag per segment.
 *    Every change runs POST /agents_md/snippet/search (debounced). Empty query lists all snippets.
 * 2. priority: order of the four criteria, changed with arrows - the first one matters the most.
 *    Next to it the formula of the score for the current query and order (formula() below)
 *    (how the score is built: ../matcher/MATCHER.md "Score")
 * 3. table of results with score of every criterion, the best first. The filters never limit the table:
 *    always all snippets, matching ones (any score above 0) on the top and green, the rest below them.
 *    What gave the score is marked (Highlight.tsx), every criterion with its own look (sample next to its input):
 *    path (fuzzy) and selected dir segments in the column "snippet", words of the description, selected tags,
 *    and words of the body in the tooltip of point 5
 * 4. CRUD: "New snippet", "edit" / "clone" / "delete" in every row (SnippetEditor.tsx - modal,
 *    "edit" is a link: the edited snippet is in the url (&e=path), so it can be opened in a new browser tab,
 *    shared and reloaded with the form opened. Closing the form removes the param.
 *    DELETE /agents_md/snippet). "clone" = new snippet filled with the data of that row.
 *    "delete" opens the modal SnippetDelete.tsx: projects which use the snippet, "Refresh", "Delete" (the snippet
 *    is also removed from md files and lists of those projects).
 *    "add to projects" opens the modal SnippetAddToProjects.tsx: md files of projects to pick (checkboxes, search of
 *    the tab "Projects"), the body of the snippet is appended to them and the snippet put on their lists.
 *    "detach from projects" opens the same modal in the mode "detach": only md files of projects which list the
 *    snippet, its body is cut out of the picked ones and the snippet taken off their lists (the snippet stays).
 *    These buttons have icons only (Icons.tsx), what each does is in its tooltip and "aria-label".
 *    After every change the search is executed again.
 * 5. hover over a cell of the column "snippet": full body of that snippet in a tooltip on the right of the cell
 *    ("popover-react-tooltip" skill, files in /lib/popover, loaded in agents_md.entry.tsx).
 *    The search doesn't return bodies: fetched with GET /agents_md/snippet on the first hover, then kept
 *    until the next search. Size of the tooltip: SearchTab.css (.agents_md_snippet_tip).
 *
 * 6. first column: "X" (SnippetSync.tsx) for a snippet which is not exactly the same in every md file of every
 *    project which lists it (search asked with ?sync=1), links to that md file in the tab "Project"
 *
 * Every response of the search carries the list of all tags - passed up with onTags(), so after CRUD the list
 * is up to date too.
 *
 * The query (description, body, dir, selected tags, priority) lives in the url, not in React state: urlState.ts
 * ("queryparams-react" skill). Reload / shared link open the same search, tab "Tags" sets tags the same way.
 *
 * At the very top of the tab, one row: "New snippet", "Refresh" (the same search again: the table and its flags
 * "not in sync" as they are right now) and the checkbox "Not in sync".
 *
 * Two sub tabs (<Tabs> of pages/tabs/Tabs.tsx) above the table = two ways of picking snippets of the table,
 * the opened one is in the url too (&s=filters | &s=list):
 *   "filters"       - points 1 and 2 above
 *   "list of paths" - textarea ("textarea-resize" skill) with paths of snippets separated with "," (or new lines):
 *                     only these snippets are in the table, in that order, no scores (&l=css/a.md,node/b.md).
 *                     All snippets are fetched (search with empty query) and filtered here.
 *                     Link to it: snippetsListUrl() of urlState.ts (used by the box of MdFileSnippets.tsx).
 */
import React, { useEffect, useId, useRef, useState } from "react";

import { api, type SearchItem, type SearchResponse, type Snippet } from "./api.ts";

import SnippetFilters, { searchBody, segments } from "./SnippetFilters.tsx";

import { Fuzzy, SnippetPath, TagList } from "./Highlight.tsx";

import SnippetSyncFlag from "./SnippetSync.tsx";

import ScoreTip from "./ScoreTip.tsx";

import SnippetEditor, { type EditorMode } from "./SnippetEditor.tsx";

import SnippetDelete from "./SnippetDelete.tsx";

import SnippetAddToProjects from "./SnippetAddToProjects.tsx";

import FileLine from "./FileLine.tsx";

import { AddToProjectsIcon, CloneIcon, DetachIcon, EditIcon, TrashIcon } from "./Icons.tsx";

import { useSearchParams, listPaths, DEFAULT_PRIORITY, type ProjectsOrder } from "./urlState.ts";

import { Tabs, Tab } from "../../../../tabs/Tabs.tsx";

import "../../../../tabs/vanilla-tabs.css";

// "textarea-resize" skill: height of <textarea data-textareaautoresize> follows its content
import "../../../../../skills_search_other_too/textarea-resize/textareaResize.ts";

import "./SearchTab.css";

type Props = {
  // all known tags, to choose from
  allTags: string[];
  onTags: (tags: string[]) => void;
};

// what the editor is doing: undefined = closed. file: edited snippet / snippet to copy from / null for a new one
type Editing = undefined | { mode: EditorMode; file: string | null };

/**
 * Url of this page as it is now + the form "edit" of the given snippet opened (&e=path): href of "edit" of a row.
 *
 *   editUrl("style/react.md")   // "/pages/.../index.html?t=snippets&g=react&e=style%2Freact.md"
 */
function editUrl(snippet: string): string {
  const url = new URL(location.href);

  url.searchParams.set("e", snippet);

  return `${url.pathname}${url.search}`;
}

export default function SearchTab({ allTags, onTags }: Props) {
  // the query: values straight from the url, setParam writes them there
  const { params, setParam, setParams } = useSearchParams();

  const { description, body, path, dir, tags, priority, mode, list, not_in_sync, projects_order } = params;

  // path of the snippet opened in the form "edit" - from the url (&e=...), "" = not opened
  const edited = params.edit;

  // sub tab "list of paths": the table shows only snippets listed in the textarea
  const listMode = mode === "list";

  const paths = listPaths(list);

  const [data, setData] = useState<SearchResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  /**
   * The form of a snippet (modal). Two sources:
   *   "edit"            - the url (&e=path, `edited` above): "edit" of a row is a link, so it can be opened in a new
   *                       browser tab and the page comes with the form of that snippet opened; reload keeps it
   *   "new" / "clone"   - state `other` below: nothing to link to, a form which is being filled
   * `editing` is what the modal shows: "new" / "clone" when one of them is opened, otherwise the one of the url.
   * setEditing(value) keeps both in order (undefined closes everything).
   */
  const [other, setOther] = useState<Editing>(undefined);

  const editing: Editing = other ?? (edited !== "" ? { mode: "edit", file: edited } : undefined);

  function setEditing(value: Editing) {
    if (value?.mode === "edit" && value.file !== null) {
      setOther(undefined);

      setParam("edit", value.file);

      return;
    }

    setOther(value);

    // "new" / "clone" opened, or everything closed: no snippet is edited anymore
    if (edited !== "") {
      setParam("edit", "");
    }
  }
  // increased to run the same search again (after CRUD, button "Refresh")
  const [reload, setReload] = useState(0);

  // the search is on its way: the button "Refresh" says so
  const [loading, setLoading] = useState(false);

  // number of the last request: responses of older ones (still typing) are ignored
  const lastRequest = useRef(0);

  // prefix of ids of the inputs (label "for")
  const id = useId();

  // id of the one tooltip shared by all cells of the column "snippet"
  const tipId = `${id}-tip`;

  // tooltip of the column "score": breakdown of the score of the hovered row (ScoreTip.tsx)
  const scoreTipId = `${id}-score-tip`;

  const [scoreItem, setScoreItem] = useState<SearchItem | null>(null);

  // bodies fetched for the tooltip: file -> body. Emptied with every search (CRUD might have changed them)
  const bodies = useRef(new Map<string, string>());

  // what the tooltip shows: text null = still loading
  const [tip, setTip] = useState<{ file: string; text: string | null } | null>(null);

  /**
   * Pointer entered a cell of the column "snippet": put the body of that snippet into the tooltip.
   * Showing / hiding / placing is not done here: popover.js does it (popoverTarget + data-popover-hover).
   */
  async function showBody(file: string) {
    const cached = bodies.current.get(file);

    setTip({ file, text: cached ?? null });

    if (cached !== undefined) {
      return;
    }

    let text: string;

    try {
      const snippet = await api<Snippet>("GET", `/snippet?file=${encodeURIComponent(file)}`);

      text = snippet.body;

      bodies.current.set(file, text);
    } catch (e) {
      text = `error: ${(e as Error).message}`;
    }

    // ignored when the pointer is already over another cell
    setTip((current) => (current?.file === file ? { file, text } : current));
  }

  useEffect(() => {
    setLoading(true);

    const timer = setTimeout(async () => {
      const request = ++lastRequest.current;

      bodies.current.clear();

      try {
        // list mode: empty query = all snippets, picked by path below (rows)
        const json = await api<SearchResponse>(
          "POST",
          "/snippet/search?sync=1",
          listMode ? {} : searchBody({ description, body, path, dir, tags, priority })
        );

        if (request === lastRequest.current) {
          setData(json);
          setError(null);

          onTags(json.tags);
        }
      } catch (e) {
        if (request === lastRequest.current) {
          setError((e as Error).message);
        }
      } finally {
        // only the newest request ends the "loading": an older one is followed by another
        if (request === lastRequest.current) {
          setLoading(false);
        }
      }
    }, 250);

    return () => clearTimeout(timer);
  }, [description, body, path, dir, tags, priority, reload, listMode]);

  // rows of the table. List mode: only snippets from the textarea, in its order
  // checkbox "Not in sync" (both sub tabs): only snippets reported as "in_sync": false (?sync=1 of the search)
  const found = (
    listMode ? paths.flatMap((path) => data?.list.find((item) => item.snippet === path) ?? []) : data?.list ?? []
  ).filter((item) => !not_in_sync || item.in_sync === false);

  /**
   * Header of the column "projects" pressed: sorted by the number of projects which use the snippet - that
   * overrides the order of the search (by score). The same number: the order of the search stays (stable sort).
   */
  const rows =
    projects_order === ""
      ? found
      : [...found].sort((a, b) => {
          const diff = (a.projects ?? 0) - (b.projects ?? 0);

          return projects_order === "asc" ? diff : -diff;
        });

  // press of the header "projects": the most used first -> the least used first -> order of the search again
  const NEXT_ORDER: Record<ProjectsOrder, ProjectsOrder> = { "": "desc", desc: "asc", asc: "" };

  // "Reset": is anything set - a filter, the order of priority, the checkbox, the sorting, the list of paths
  const dirty =
    description !== "" ||
    body !== "" ||
    path !== "" ||
    dir !== "" ||
    list !== "" ||
    tags.length > 0 ||
    not_in_sync ||
    projects_order !== "" ||
    priority.join() !== DEFAULT_PRIORITY.join();

  // everything above back to its default in one change of the url. The opened sub tab stays
  function reset() {
    setParams({
      description: "",
      body: "",
      path: "",
      dir: "",
      list: "",
      tags: [],
      not_in_sync: false,
      projects_order: "",
      priority: DEFAULT_PRIORITY,
    });
  }

  /**
   * What to mark in the table and in the tooltip with the body (Highlight.tsx): values of the filters.
   * List mode: the filters are not used for the table, so nothing is marked.
   */
  const hitDescription = listMode ? "" : description;

  const hitBody = listMode ? "" : body;

  const hitPath = listMode ? "" : path;

  const hitDir = listMode ? [] : segments(dir);

  const hitTags = listMode ? [] : tags;

  // paths from the textarea which are not in the library
  const missing = listMode && data ? paths.filter((path) => !data.list.some((item) => item.snippet === path)) : [];

  // "add to projects" of a row: the snippet of the modal SnippetAddToProjects.tsx, null: closed
  const [adding, setAdding] = useState<string | null>(null);

  // "detach from projects" of a row: the snippet of the same modal in the mode "detach", null: closed
  const [detaching, setDetaching] = useState<string | null>(null);

  // buttons of a row have icons only: one dark tooltip above the hovered one says what it does
  // ("popover-react-tooltip" skill, no "title"), filled on hover
  const actionTipId = useId();

  const [actionTip, setActionTip] = useState("");

  const actionHint = (text: string) => ({
    popoverTarget: actionTipId,
    "data-popover-hover": "",
    "aria-describedby": actionTipId,
    onMouseEnter: () => setActionTip(text),
    onFocus: () => setActionTip(text),
  });

  // "delete" of a row: the snippet the modal SnippetDelete.tsx asks about (it is also the confirmation), null: closed
  const [removing, setRemoving] = useState<string | null>(null);

  // the snippet was deleted by that modal
  function removed(file: string) {
    if (editing?.file === file) {
      setEditing(undefined);
    }

    setReload(reload + 1);
  }

  return (
    <div className="agents_md_search">
      {/* top of the tab, above the sub tabs: "New snippet", "Refresh", checkbox "Not in sync" - one row */}
      <div className="row top_bar">
        <button
          type="button"
          onClick={() => setEditing({ mode: "new", file: null })}
          data-testid="agents-md-search-new"
        >
          New snippet
        </button>{" "}
        {/*
          the same search again: the table (scores, the flags "not in sync" of the first column) as it is right now,
          after something changed outside of this tab - md files of projects edited, a repository cloned ...
        */}
        <button
          type="button"
          className="secondary"
          onClick={() => setReload(reload + 1)}
          disabled={loading}
          data-testid="agents-md-search-refresh"
        >
          {loading ? "Loading..." : "Refresh"}
        </button>{" "}
        {/*
          all filters (both sub tabs), order of priority, "Not in sync" and the sorting by the column "projects"
          back to defaults. Not active when nothing is set
        */}
        <button
          type="button"
          className="secondary"
          onClick={reset}
          disabled={!dirty}
          data-testid="agents-md-search-reset"
        >
          Reset
        </button>
        {/*
          Checkbox "Not in sync", in the same row, right next to the buttons (works for both sub tabs below).
          ticked: only snippets with "in_sync": false stay in the table - the ones which are not exactly the same
          in an md file of a project which lists them (state in the url: &ns=1).
          gcp-css checkbox: flat .checkbox-wrapper, input first, label directly after it.
          --gcp-css-field-gap 0: no space below the wrapper, it shares the line with the buttons
        */}
        <div className="checkbox-wrapper" style={{ "--gcp-css-field-gap": "0px" } as React.CSSProperties}>
          <input
            type="checkbox"
            id={`${id}-not-in-sync`}
            checked={not_in_sync}
            onChange={(e) => setParam("not_in_sync", e.target.checked)}
            data-testid="agents-md-search-not-in-sync"
          />
          <label htmlFor={`${id}-not-in-sync`}>Not in sync</label>
        </div>
      </div>

      {/* two ways of picking snippets of the table below, the opened one is in the url (&s=) */}
      <Tabs index={listMode ? 1 : 0} onChange={(index) => setParam("mode", index === 1 ? "list" : "filters")}>
        <Tab label="filters" data-testid="agents-md-search-tab-filters">
          {/* description, body, dir, tags, priority + formula: shared with the popup "add snippet" (SnippetPicker.tsx) */}
          <SnippetFilters
            value={{ description, body, path, dir, tags, priority }}
            onChange={(key, value) => setParam(key, value)}
            allTags={allTags}
          />
        </Tab>
        <Tab label="list of paths" data-testid="agents-md-search-tab-list">
          {/* gcp-css: control first, label directly after it, placeholder must not be empty */}
          <div className="input-wrapper">
            <textarea
              id={`${id}-list`}
              // height follows the content ("textarea-resize" skill), rows = minimal height
              data-textareaautoresize="agents-md-search-list"
              rows={2}
              value={list}
              onChange={(e) => setParam("list", e.target.value)}
              placeholder="e.g. css/nesting.md, node_js/strip.md"
              data-testid="agents-md-search-list"
            />
            <label htmlFor={`${id}-list`}>Paths of snippets, separated with "," or new lines</label>
          </div>
          {missing.length > 0 && (
            <pre className="agents_md_error" data-testid="agents-md-search-list-missing">
              not in the library: {missing.join(", ")}
            </pre>
          )}
        </Tab>
      </Tabs>

      {/* modal: always mounted (closed = hidden by the browser), see SnippetEditor.tsx */}
      <SnippetEditor
        open={editing !== undefined}
        mode={editing?.mode ?? "new"}
        file={editing?.file ?? null}
        allTags={allTags}
        onSaved={() => {
          setEditing(undefined);
          setReload(reload + 1);
        }}
        onCancel={() => setEditing(undefined)}
      />

      {/* one tooltip for all cells of the column "score": how the score of the hovered row was built */}
      <ScoreTip id={scoreTipId} item={scoreItem} priority={priority} testid="agents-md-search-score-tip" />

      {/* one tooltip for all cells of the column "snippet": placed next to the hovered one */}
      <div
        id={tipId}
        popover="hint"
        data-popover
        // loading: not visible until the body is here - shown with "loading..." first it was placed for
        // that one line and then moved when the body came and changed its size
        className={`right agents_md_snippet_tip${tip?.text == null ? " loading" : ""}`}
        data-testid="agents-md-search-snippet-tip"
      >
        {/* words of the body matching the filter "Body (fuzzy)" are marked */}
        <pre>{tip?.text == null ? "loading..." : <Fuzzy text={tip.text} query={hitBody} kind="body" />}</pre>
      </div>

      {/*
        "delete" of a row: modal with the projects which use the snippet, "Refresh" and "Delete" - the delete also
        removes the snippet from md files and lists of those projects (SnippetDelete.tsx)
      */}
      <SnippetDelete file={removing} onClose={() => setRemoving(null)} onDeleted={removed} />

      {/*
        "add to projects" of a row: md files of projects to pick (search of the tab "Projects"), the body of the
        snippet is appended to them and the snippet listed there, report in a second modal (SnippetAddToProjects.tsx)
      */}
      <SnippetAddToProjects snippet={adding} onClose={() => setAdding(null)} onAdded={() => setReload(reload + 1)} />

      {/*
        "detach from projects" of a row: the same modal in the mode "detach" - only md files of projects which list
        the snippet, its body is cut out of the picked ones and the snippet taken off their lists. The snippet stays
      */}
      <SnippetAddToProjects
        mode="detach"
        snippet={detaching}
        onClose={() => setDetaching(null)}
        onAdded={() => setReload(reload + 1)}
      />

      {/* tooltip of the buttons of a row (icons only): what the hovered one does */}
      <span
        id={actionTipId}
        data-popover
        className="top agents_md_snippet_sync_hint"
        data-testid="agents-md-search-action-tip"
        {...{ popover: "hint" }}
      >
        {actionTip}
      </span>

      {error && (
        <pre className="agents_md_error" data-testid="agents-md-search-error">
          {error}
        </pre>
      )}

      {/* agents_md_table_pretty + agents_md_path / agents_md_actions of cells: look of the table, agents_md.entry.css */}
      {data && (
        <table className="agents_md_table agents_md_table_pretty" data-testid="agents-md-search-table">
          <thead>
            <tr>
              {/* snippet not the same in md files of projects which list it (SnippetSync.tsx) */}
              <th></th>
              <th>snippet</th>
              {/* sorted by the column "projects": the score doesn't order the table - crossed out */}
              <th className={projects_order === "" ? "" : "agents_md_search_overridden"}>score</th>
              {priority.map((field) => (
                <th key={field}>{field}</th>
              ))}
              <th>description</th>
              <th>tags</th>
              {/*
                a press sorts the table by this column: descending -> ascending -> off (order of the search).
                While on: the header is marked with an arrow and "score" is crossed out (state in the url: &po=)
              */}
              <th
                className={`agents_md_search_sortable ${projects_order === "" ? "" : "active"}`}
                aria-sort={projects_order === "" ? "none" : projects_order === "asc" ? "ascending" : "descending"}
              >
                <button
                  type="button"
                  className="no-gcp-css"
                  onClick={() => setParam("projects_order", NEXT_ORDER[projects_order])}
                  aria-label={`sort by number of projects${
                    projects_order === "" ? "" : ` (now ${projects_order}ending)`
                  }`}
                  data-testid="agents-md-search-sort-projects"
                  data-order={projects_order}
                >
                  projects {projects_order === "asc" ? "▲" : projects_order === "desc" ? "▼" : "↕"}
                </button>
              </th>
              <th>created</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((item) => (
              <tr
                key={item.snippet}
                // found (green, as in the matcher tab): total score or score of any criterion above 0
                className={[
                  [item.score, ...priority.map((field) => item.scores[field])].some((score) => Number(score) > 0)
                    ? "found"
                    : "",
                  editing?.file === item.snippet ? "selected" : "",
                ].join(" ")}
              >
                <td>
                  <SnippetSyncFlag item={item} testid={`agents-md-search-sync-${item.snippet}`} />
                </td>
                <td
                  popoverTarget={tipId}
                  data-popover-hover
                  aria-describedby={tipId}
                  onMouseEnter={() => showBody(item.snippet)}
                  data-testid={`agents-md-search-snippet-${item.snippet}`}
                >
                  <SnippetPath path={item.snippet} segments={hitDir} query={hitPath} />
                  {/*
                    on the right of the path: buttons only (<FileLine input={false}>, ../CONTEXT.md "Presenting
                    files") - copy the path of the snippet, open it in the IDE (AGENTS_MD_STORAGE as the directory)
                  */}
                  <span className="agents_md_search_snippet_buttons">
                    <FileLine
                      value={item.snippet}
                      label={`snippet ${item.snippet}`}
                      testid={`agents-md-search-snippet-file-${item.snippet}`}
                      open={{ snippet: item.snippet }}
                      input={false}
                    />
                  </span>
                </td>
                <td data-testid={`agents-md-search-score-${item.snippet}`}>
                  {/* the number itself is the anchor: the tooltip opens right under it, not under the tall cell */}
                  <span
                    className="agents_md_score_anchor"
                    popoverTarget={scoreTipId}
                    data-popover-hover
                    aria-describedby={scoreTipId}
                    onMouseEnter={() => setScoreItem(item)}
                  >
                    {item.score ?? "-"}
                  </span>
                </td>
                {priority.map((field) => (
                  <td key={field}>{item.scores[field] ?? "-"}</td>
                ))}
                <td>
                  <Fuzzy text={item.description ?? ""} query={hitDescription} kind="description" />
                </td>
                <td>
                  <TagList tags={item.tags} selected={hitTags} />
                </td>
                {/* in how many projects the snippet is used ("projects" of the search, counted by matcher) */}
                <td className="agents_md_search_projects" data-testid={`agents-md-search-projects-${item.snippet}`}>
                  {item.projects ?? "-"}
                </td>
                <td className="agents_md_path agents_md_nowrap">{item.created ?? ""}</td>
                <td className="actions agents_md_actions">
                  {/*
                    a link, not a button: the form "edit" of a snippet is a state of the url (&e=path).
                    Plain click: only the param changes - the same page, the modal opens. CMD / CTRL + click,
                    middle click, "open in new tab" of the context menu: the browser opens that url, the page
                    comes with the modal of this snippet opened
                  */}
                  <a
                    href={editUrl(item.snippet)}
                    className="agents_md_search_edit agents_md_search_icon"
                    onClick={(e) => {
                      if (!e.metaKey && !e.ctrlKey && !e.shiftKey) {
                        e.preventDefault();

                        setEditing({ mode: "edit", file: item.snippet });
                      }
                    }}
                    aria-label="edit"
                    data-testid={`agents-md-search-edit-${item.snippet}`}
                    data-no-link-popup=""
                    {...actionHint("edit")}
                  >
                    <EditIcon />
                  </a>
                  <button
                    type="button"
                    className="secondary agents_md_search_icon"
                    onClick={() => setEditing({ mode: "clone", file: item.snippet })}
                    aria-label="clone"
                    data-testid={`agents-md-search-clone-${item.snippet}`}
                    {...actionHint("clone")}
                  >
                    <CloneIcon />
                  </button>
                  <button
                    type="button"
                    className="secondary agents_md_search_icon"
                    onClick={() => setAdding(item.snippet)}
                    aria-label="add to projects"
                    data-testid={`agents-md-search-add-to-projects-${item.snippet}`}
                    {...actionHint("add to projects")}
                  >
                    <AddToProjectsIcon />
                  </button>
                  <button
                    type="button"
                    className="secondary agents_md_search_icon"
                    onClick={() => setDetaching(item.snippet)}
                    aria-label="detach from projects"
                    data-testid={`agents-md-search-detach-from-projects-${item.snippet}`}
                    {...actionHint("detach from projects (the snippet stays in the library)")}
                  >
                    <DetachIcon />
                  </button>
                  <button
                    type="button"
                    className="secondary agents_md_search_icon"
                    onClick={() => setRemoving(item.snippet)}
                    aria-label="delete"
                    data-testid={`agents-md-search-delete-${item.snippet}`}
                    {...actionHint("delete")}
                  >
                    <TrashIcon />
                  </button>
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr className="not_found">
                <td colSpan={priority.length + 8}>nothing found</td>
              </tr>
            )}
          </tbody>
        </table>
      )}
    </div>
  );
}
