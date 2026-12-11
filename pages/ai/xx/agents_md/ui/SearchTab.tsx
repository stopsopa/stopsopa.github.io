/**
 * Tab "Snippets": search in the library of snippets + CRUD (see ../express/ENDPOINTS.md).
 *
 * 1. query: description, body (fuzzy), tags (click to select), dir (segments of the path).
 *    dir: segments of directories picked from suggestions (DirSelect.tsx), one tag per segment.
 *    Every change runs POST /agents_md/snippet/search (debounced). Empty query lists all snippets.
 * 2. priority: order of the four criteria, changed with arrows - the first one matters the most.
 *    Next to it the formula of the score for the current query and order (formula() below)
 *    (how the score is built: ../matcher/MATCHER.md "Score")
 * 3. table of results with score of every criterion, the best first
 * 4. CRUD: "New snippet", "edit" / "clone" / "delete" in every row (SnippetEditor.tsx - modal,
 *    DELETE /agents_md/snippet). "clone" = new snippet filled with the data of that row.
 *    After every change the search is executed again.
 * 5. hover over a cell of the column "snippet": full body of that snippet in a tooltip on the right of the cell
 *    ("popover-react-tooltip" skill, files in /lib/popover, loaded in agents_md.entry.tsx).
 *    The search doesn't return bodies: fetched with GET /agents_md/snippet on the first hover, then kept
 *    until the next search. Size of the tooltip: SearchTab.css (.agents_md_snippet_tip).
 *
 * Every response of the search carries the list of all tags - passed up with onTags(), so after CRUD the list
 * is up to date too.
 *
 * The query (description, body, dir, selected tags, priority) lives in the url, not in React state: urlState.ts
 * ("queryparams-react" skill). Reload / shared link open the same search, tab "Tags" sets tags the same way.
 *
 * Two sub tabs (<Tabs> of pages/tabs/Tabs.tsx) above the table = two ways of picking snippets of the table,
 * the opened one is in the url too (&s=filters | &s=list):
 *   "filters"       - points 1 and 2 above + "New snippet"
 *   "list of paths" - textarea ("textarea-resize" skill) with paths of snippets separated with "," (or new lines):
 *                     only these snippets are in the table, in that order, no scores (&l=css/a.md,node/b.md).
 *                     All snippets are fetched (search with empty query) and filtered here.
 *                     Link to it: snippetsListUrl() of urlState.ts (used by the box of MdFileSnippets.tsx).
 */
import React, { useEffect, useId, useRef, useState } from "react";

import { api, type Field, type SearchResponse, type Snippet } from "./api.ts";

import DirSelect from "./DirSelect.tsx";

import SnippetEditor, { type EditorMode } from "./SnippetEditor.tsx";

import { useSearchParams, listPaths } from "./urlState.ts";

import { Tabs, Tab } from "../../../../tabs/Tabs.tsx";

import "../../../../tabs/vanilla-tabs.css";

// "textarea-resize" skill: height of <textarea data-textareaautoresize> follows its content
import "../../../../../lib/textareaResize/textareaResize.ts";

import "./SearchTab.css";

type Props = {
  // all known tags, to choose from
  allTags: string[];
  onTags: (tags: string[]) => void;
};

// "node_js typescript", "node_js/typescript", "node_js, typescript" - all the same
const segments = (dir: string) => dir.split(/[\s,/]+/).filter((segment) => segment !== "");

/**
 * How the binary builds the score for the given order (../matcher/MATCHER.md "Score"), as text:
 * only criteria which have something to search for count, weight halves with every position.
 *
 *   formula(["tags", "description", "dir", "body"], ["description", "tags", "dir"])
 *     -> "score = (4 × tags + 2 × description + 1 × dir) / 7"
 *   formula(order, ["tags"]) -> "score = tags"
 *   formula(order, [])       -> null (nothing to search for: all snippets are listed, no score)
 */
function formula(priority: readonly Field[], given: readonly Field[]): string | null {
  const active = priority.filter((field) => given.includes(field));

  if (active.length === 0) {
    return null;
  }

  if (active.length === 1) {
    return `score = ${active[0]}`;
  }

  const weights = active.map((_, index) => 2 ** (active.length - 1 - index));

  const sum = weights.reduce((a, b) => a + b, 0);

  return `score = (${active.map((field, index) => `${weights[index]} × ${field}`).join(" + ")}) / ${sum}`;
}

// what the editor is doing: undefined = closed. file: edited snippet / snippet to copy from / null for a new one
type Editing = undefined | { mode: EditorMode; file: string | null };

export default function SearchTab({ allTags, onTags }: Props) {
  // the query: values straight from the url, setParam writes them there
  const { params, setParam } = useSearchParams();

  const { description, body, dir, tags, priority, mode, list } = params;

  // sub tab "list of paths": the table shows only snippets listed in the textarea
  const listMode = mode === "list";

  const paths = listPaths(list);

  const [data, setData] = useState<SearchResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<Editing>(undefined);
  // increased to run the same search again (after CRUD)
  const [reload, setReload] = useState(0);

  // number of the last request: responses of older ones (still typing) are ignored
  const lastRequest = useRef(0);

  // prefix of ids of the inputs (label "for")
  const id = useId();

  // id of the one tooltip shared by all cells of the column "snippet"
  const tipId = `${id}-tip`;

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
    const timer = setTimeout(async () => {
      const request = ++lastRequest.current;

      bodies.current.clear();

      try {
        // list mode: empty query = all snippets, picked by path below (rows)
        const json = await api<SearchResponse>(
          "POST",
          "/snippet/search",
          listMode
            ? {}
            : {
                description,
                body,
                tags,
                dir: segments(dir),
                priority,
              }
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
      }
    }, 250);

    return () => clearTimeout(timer);
  }, [description, body, dir, tags, priority, reload, listMode]);

  // rows of the table. List mode: only snippets from the textarea, in its order
  const rows = listMode
    ? paths.flatMap((path) => data?.list.find((item) => item.snippet === path) ?? [])
    : (data?.list ?? []);

  // paths from the textarea which are not in the library
  const missing = listMode && data ? paths.filter((path) => !data.list.some((item) => item.snippet === path)) : [];

  // criteria which have something to search for - only these take part in the score
  const given: Field[] = [];

  if (/[\p{L}\p{N}_]/u.test(description)) {
    given.push("description");
  }

  if (/[\p{L}\p{N}_]/u.test(body)) {
    given.push("body");
  }

  if (tags.length > 0) {
    given.push("tags");
  }

  if (segments(dir).length > 0) {
    given.push("dir");
  }

  const scoreFormula = formula(priority, given);

  function toggleTag(tag: string) {
    setParam("tags", tags.includes(tag) ? tags.filter((t) => t !== tag) : [...tags, tag]);
  }

  // moves criterion at index one position up (delta -1) or down (delta 1)
  function move(index: number, delta: number) {
    const next = [...priority];

    [next[index], next[index + delta]] = [next[index + delta], next[index]];

    setParam("priority", next);
  }

  async function remove(file: string) {
    if (!window.confirm(`Delete snippet ${file}?`)) {
      return;
    }

    try {
      await api("DELETE", `/snippet?file=${encodeURIComponent(file)}`);

      if (editing?.file === file) {
        setEditing(undefined);
      }

      setReload(reload + 1);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <div className="agents_md_search">
      {/* two ways of picking snippets of the table below, the opened one is in the url (&s=) */}
      <Tabs index={listMode ? 1 : 0} onChange={(index) => setParam("mode", index === 1 ? "list" : "filters")}>
      <Tab label="filters" data-testid="agents-md-search-tab-filters">
      <div className="query">
        {/* gcp-css: control first, label directly after it, placeholder must not be empty */}
        {/* .field: the input + button clearing it, on its right */}
        <div className="field">
          <div className="input-wrapper">
            <input
              type="text"
              id={`${id}-description`}
              value={description}
              onChange={(e) => setParam("description", e.target.value)}
              placeholder="e.g. type stripping"
              data-testid="agents-md-search-description"
            />
            <label htmlFor={`${id}-description`}>Description (fuzzy)</label>
          </div>
          <button
            type="button"
            className="secondary"
            onClick={() => setParam("description", "")}
            disabled={description === ""}
            title="clear"
            data-testid="agents-md-search-description-clear"
          >
            ✕
          </button>
        </div>

        <div className="field">
          <div className="input-wrapper">
            <input
              type="text"
              id={`${id}-body`}
              value={body}
              onChange={(e) => setParam("body", e.target.value)}
              placeholder="e.g. tsconfig strict"
              data-testid="agents-md-search-body"
            />
            <label htmlFor={`${id}-body`}>Body (fuzzy)</label>
          </div>
          <button
            type="button"
            className="secondary"
            onClick={() => setParam("body", "")}
            disabled={body === ""}
            title="clear"
            data-testid="agents-md-search-body-clear"
          >
            ✕
          </button>
        </div>

        {/* suggestions of directories from the server, own clear button: DirSelect.tsx */}
        <div className="field">
          <DirSelect value={dir} onChange={(value) => setParam("dir", value)} />
        </div>
      </div>

      <div className="row">
        <span className="label">tags</span>
        <div className="agents_md_chips no-gcp-css">
          {allTags.map((tag) => (
            <button
              key={tag}
              type="button"
              className={tags.includes(tag) ? "active" : ""}
              onClick={() => toggleTag(tag)}
              data-testid={`agents-md-search-tag-${tag}`}
            >
              {tag}
            </button>
          ))}
          {allTags.length === 0 && <span className="empty">no tags in the library yet</span>}
        </div>
      </div>

      <div className="row">
        <span className="label">priority</span>
        <ol className="priority">
          {priority.map((field, index) => (
            <li key={field}>
              {field}
              <button
                type="button"
                className="secondary"
                onClick={() => move(index, -1)}
                disabled={index === 0}
                title="more important"
                data-testid={`agents-md-search-priority-up-${field}`}
              >
                ←
              </button>
              <button
                type="button"
                className="secondary"
                onClick={() => move(index, 1)}
                disabled={index === priority.length - 1}
                title="less important"
                data-testid={`agents-md-search-priority-down-${field}`}
              >
                →
              </button>
            </li>
          ))}
        </ol>
        {/* formula of the score for the current query and order, changes with every reorder */}
        <code className="formula" data-testid="agents-md-search-formula">
          {scoreFormula ?? "nothing to search for: all snippets listed, no score"}
        </code>
      </div>

      <div className="row">
        <button
          type="button"
          onClick={() => setEditing({ mode: "new", file: null })}
          data-testid="agents-md-search-new"
        >
          New snippet
        </button>
      </div>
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
        <pre>{tip?.text ?? "loading..."}</pre>
      </div>

      {error && (
        <pre className="agents_md_error" data-testid="agents-md-search-error">
          {error}
        </pre>
      )}

      {data && (
        <table className="agents_md_table" data-testid="agents-md-search-table">
          <thead>
            <tr>
              <th>snippet</th>
              <th>score</th>
              {priority.map((field) => (
                <th key={field}>{field}</th>
              ))}
              <th>description</th>
              <th>tags</th>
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
                <td
                  popoverTarget={tipId}
                  data-popover-hover
                  aria-describedby={tipId}
                  onMouseEnter={() => showBody(item.snippet)}
                  data-testid={`agents-md-search-snippet-${item.snippet}`}
                >
                  {item.snippet}
                </td>
                <td>{item.score ?? "-"}</td>
                {priority.map((field) => (
                  <td key={field}>{item.scores[field] ?? "-"}</td>
                ))}
                <td>{item.description ?? ""}</td>
                <td>{item.tags.join(", ")}</td>
                <td>{item.created ?? ""}</td>
                <td className="actions">
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => setEditing({ mode: "edit", file: item.snippet })}
                    data-testid={`agents-md-search-edit-${item.snippet}`}
                  >
                    edit
                  </button>
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => setEditing({ mode: "clone", file: item.snippet })}
                    title="new snippet filled with the data of this one"
                    data-testid={`agents-md-search-clone-${item.snippet}`}
                  >
                    clone
                  </button>
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => remove(item.snippet)}
                    data-testid={`agents-md-search-delete-${item.snippet}`}
                  >
                    delete
                  </button>
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr className="not_found">
                <td colSpan={priority.length + 6}>nothing found</td>
              </tr>
            )}
          </tbody>
        </table>
      )}
    </div>
  );
}
