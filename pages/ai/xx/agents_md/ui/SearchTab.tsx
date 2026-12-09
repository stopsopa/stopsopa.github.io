/**
 * Tab "Snippets": search in the library of snippets + CRUD (see ../express/ENDPOINTS.md).
 *
 * 1. query: description, body (fuzzy), tags (click to select), dir (segments of the path).
 *    Every change runs POST /agents_md/snippet/search (debounced). Empty query lists all snippets.
 * 2. priority: order of the four criteria, changed with arrows - the first one matters the most
 *    (how the score is built: ../matcher/MATCHER.md "Score")
 * 3. table of results with score of every criterion, the best first
 * 4. CRUD: "New snippet", "edit" / "delete" in every row (SnippetEditor.tsx - modal, DELETE /agents_md/snippet).
 *    After every change the search is executed again.
 *
 * Every response of the search carries the list of all tags - passed up with onTags(), so after CRUD the list
 * is up to date too. Selected tags live in the parent (tags / onTagsChange): tab "Tags" can set them.
 */
import React, { useEffect, useId, useRef, useState } from "react";

import { api, type Field, type SearchResponse } from "./api.ts";

import SnippetEditor from "./SnippetEditor.tsx";

import "./SearchTab.css";

type Props = {
  // all known tags, to choose from
  allTags: string[];
  onTags: (tags: string[]) => void;
  // tags selected in the query
  tags: string[];
  onTagsChange: (tags: string[]) => void;
};

// default order of the binary
const DEFAULT_PRIORITY: Field[] = ["description", "tags", "dir", "body"];

// what is edited: undefined = editor closed, null = new snippet, string = existing snippet
type Editing = undefined | null | string;

export default function SearchTab({ allTags, onTags, tags, onTagsChange }: Props) {
  const [description, setDescription] = useState("");
  const [body, setBody] = useState("");
  const [dir, setDir] = useState("");
  const [priority, setPriority] = useState<Field[]>(DEFAULT_PRIORITY);
  const [data, setData] = useState<SearchResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<Editing>(undefined);
  // increased to run the same search again (after CRUD)
  const [reload, setReload] = useState(0);

  // number of the last request: responses of older ones (still typing) are ignored
  const lastRequest = useRef(0);

  // prefix of ids of the inputs (label "for")
  const id = useId();

  useEffect(() => {
    const timer = setTimeout(async () => {
      const request = ++lastRequest.current;

      try {
        const json = await api<SearchResponse>("POST", "/snippet/search", {
          description,
          body,
          tags,
          // "node_js typescript", "node_js/typescript", "node_js, typescript" - all the same
          dir: dir.split(/[\s,/]+/).filter((segment) => segment !== ""),
          priority,
        });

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
  }, [description, body, dir, tags, priority, reload]);

  function toggleTag(tag: string) {
    onTagsChange(tags.includes(tag) ? tags.filter((t) => t !== tag) : [...tags, tag]);
  }

  // moves criterion at index one position up (delta -1) or down (delta 1)
  function move(index: number, delta: number) {
    const next = [...priority];

    [next[index], next[index + delta]] = [next[index + delta], next[index]];

    setPriority(next);
  }

  async function remove(file: string) {
    if (!window.confirm(`Delete snippet ${file}?`)) {
      return;
    }

    try {
      await api("DELETE", `/snippet?file=${encodeURIComponent(file)}`);

      if (editing === file) {
        setEditing(undefined);
      }

      setReload(reload + 1);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <div className="agents_md_search">
      <div className="query">
        {/* gcp-css: control first, label directly after it, placeholder must not be empty */}
        <div className="input-wrapper">
          <input
            type="text"
            id={`${id}-description`}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="e.g. type stripping"
            data-testid="agents-md-search-description"
          />
          <label htmlFor={`${id}-description`}>Description (fuzzy)</label>
        </div>

        <div className="input-wrapper">
          <input
            type="text"
            id={`${id}-body`}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="e.g. tsconfig strict"
            data-testid="agents-md-search-body"
          />
          <label htmlFor={`${id}-body`}>Body (fuzzy)</label>
        </div>

        <div className="input-wrapper">
          <input
            type="text"
            id={`${id}-dir`}
            value={dir}
            onChange={(e) => setDir(e.target.value)}
            placeholder="e.g. node_js typescript"
            data-testid="agents-md-search-dir"
          />
          <label htmlFor={`${id}-dir`}>Dir (segments of the path)</label>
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
        <span className="hint">first = the most important</span>
      </div>

      <div className="row">
        <button type="button" onClick={() => setEditing(null)} data-testid="agents-md-search-new">
          New snippet
        </button>
      </div>

      {/* modal: always mounted (closed = hidden by the browser), see SnippetEditor.tsx */}
      <SnippetEditor
        open={editing !== undefined}
        file={editing ?? null}
        allTags={allTags}
        onSaved={() => {
          setEditing(undefined);
          setReload(reload + 1);
        }}
        onCancel={() => setEditing(undefined)}
      />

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
            {data.list.map((item) => (
              <tr key={item.snippet} className={editing === item.snippet ? "selected" : ""}>
                <td>{item.snippet}</td>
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
                    onClick={() => setEditing(item.snippet)}
                    data-testid={`agents-md-search-edit-${item.snippet}`}
                  >
                    edit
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
            {data.list.length === 0 && (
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
