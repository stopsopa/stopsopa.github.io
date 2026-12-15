/**
 * Filters of the search in the library of snippets: path, body, description, tags, dir, priority + formula of the score.
 * Only the controls - the state and the request (POST /agents_md/snippet/search) belong to the parent, so the
 * same filters work with the url as the state (SearchTab.tsx, sub tab "filters") and with plain useState
 * (SnippetPicker.tsx - popup "add snippet" of MdFileSnippets.tsx).
 *
 *   // state in the url
 *   const { params, setParam } = useSearchParams();
 *   <SnippetFilters value={params} onChange={setParam} allTags={allTags} />
 *
 *   // state in the component, own prefix of data-testid (default "agents-md-search")
 *   const [query, setQuery] = useState<Query>(EMPTY_QUERY);
 *   <SnippetFilters
 *     value={query}
 *     onChange={(key, value) => setQuery((query) => ({ ...query, [key]: value }))}
 *     allTags={allTags}
 *     testid="agents-md-picker"
 *   />
 *
 *   // body of the request for the current filters
 *   await api<SearchResponse>("POST", "/snippet/search", searchBody(query));
 *
 * Layout: classes of SearchTab.css (.query, .row, .priority) - they are nested under .agents_md_search, so the
 * parent has to be inside an element with that class.
 */
import React, { useId, useState } from "react";

import type { Field } from "./api.ts";

import DirSelect from "./DirSelect.tsx";

import { HitSample } from "./Highlight.tsx";

import TagsField from "./TagsField.tsx";

import { DEFAULT_PRIORITY } from "./urlState.ts";

export type Query = {
  description: string;
  body: string;
  // fuzzy against the whole path of the snippet (directories + file name): "style/web coding"
  path: string;
  // as typed: "node_js typescript"
  dir: string;
  // readonly: values coming from the url (useSearchParams) are readonly arrays
  tags: readonly string[];
  priority: readonly Field[];
};

// nothing to search for: all snippets are listed
export const EMPTY_QUERY: Query = {
  description: "",
  body: "",
  path: "",
  dir: "",
  tags: [],
  priority: DEFAULT_PRIORITY,
};

type Props = {
  value: Query;
  onChange: <K extends keyof Query>(key: K, value: Query[K]) => void;
  // all known tags, to choose from
  allTags: string[];
  // prefix of data-testid of every control
  testid?: string;
  // rendered at the beginning of the line with the priority, on the left of it (checkbox "Not in sync" of SearchTab.tsx)
  rowStart?: React.ReactNode;
};

// "node_js typescript", "node_js/typescript", "node_js, typescript" - all the same
export const segments = (dir: string) => dir.split(/[\s,/]+/).filter((segment) => segment !== "");

// body of POST /agents_md/snippet/search for the given filters
export function searchBody({ description, body, path, dir, tags, priority }: Query) {
  return { description, body, path, tags, dir: segments(dir), priority };
}

/**
 * How the binary builds the score for the given order (../matcher/MATCHER.md "Score"), as text:
 * only criteria which have something to search for count, weight halves with every position.
 *
 *   formula(["tags", "description", "dir", "body"], ["description", "tags", "dir"])
 *     -> "score = (4 × tags + 2 × description + 1 × dir) / 7"
 *   formula(order, ["tags"]) -> "score = tags"
 *   formula(order, [])       -> null (nothing to search for: all snippets are listed, no score)
 *
 * Works for any names of criteria: also used by the filters of projects (ProjectFilters.tsx).
 */
export function formula<T extends string>(priority: readonly T[], given: readonly T[]): string | null {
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

export default function SnippetFilters({ value, onChange, allTags, testid = "agents-md-search", rowStart }: Props) {
  const { description, body, path, dir, tags, priority } = value;

  // prefix of ids of the inputs (label "for")
  const id = useId();

  // criteria which have something to search for - only these take part in the score
  const given: Field[] = [];

  if (/[\p{L}\p{N}_]/u.test(description)) {
    given.push("description");
  }

  if (/[\p{L}\p{N}_]/u.test(body)) {
    given.push("body");
  }

  if (/[\p{L}\p{N}_]/u.test(path)) {
    given.push("path");
  }

  if (tags.length > 0) {
    given.push("tags");
  }

  if (segments(dir).length > 0) {
    given.push("dir");
  }

  const scoreFormula = formula(priority, given);

  // drag and drop of criteria: the one being dragged and the one under the pointer
  const [dragged, setDragged] = useState<Field | null>(null);

  const [over, setOver] = useState<Field | null>(null);

  /**
   * The dragged criterion takes the place of the target, the ones between them move by one:
   *
   *   [description, tags, dir, body], "body" dropped on "tags"        -> [description, body, tags, dir]
   *   [description, tags, dir, body], "description" dropped on "dir"  -> [tags, dir, description, body]
   */
  function drop(target: Field) {
    if (dragged === null || dragged === target) {
      return;
    }

    const next = priority.filter((field) => field !== dragged);

    next.splice(priority.indexOf(target), 0, dragged);

    onChange("priority", next);
  }

  return (
    <>
      <div className="query">
        {/* gcp-css: control first, label directly after it, placeholder must not be empty */}
        {/* .field: the input + button clearing it, on its right */}
        {/* order of the inputs: path, body, description (the order of "priority" below is separate) */}
        <div className="field">
          <div className="input-wrapper">
            <input
              type="text"
              id={`${id}-path`}
              value={path}
              onChange={(e) => onChange("path", e.target.value)}
              placeholder="e.g. style/web coding"
              data-testid={`${testid}-path`}
            />
            <label htmlFor={`${id}-path`}>Path (fuzzy)</label>
          </div>
          {/* look of the matches of this filter in the table (Highlight.tsx) */}
          <HitSample kind="path" testid={`${testid}-path-sample`} />
          <button
            type="button"
            className="secondary"
            onClick={() => onChange("path", "")}
            disabled={path === ""}
            aria-label="clear"
            data-testid={`${testid}-path-clear`}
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
              onChange={(e) => onChange("body", e.target.value)}
              placeholder="e.g. tsconfig strict"
              data-testid={`${testid}-body`}
            />
            <label htmlFor={`${id}-body`}>Body (fuzzy)</label>
          </div>
          {/* look of the matches of this filter in the table (Highlight.tsx) */}
          <HitSample kind="body" testid={`${testid}-body-sample`} />
          <button
            type="button"
            className="secondary"
            onClick={() => onChange("body", "")}
            disabled={body === ""}
            aria-label="clear"
            data-testid={`${testid}-body-clear`}
          >
            ✕
          </button>
        </div>

        <div className="field">
          <div className="input-wrapper">
            <input
              type="text"
              id={`${id}-description`}
              value={description}
              onChange={(e) => onChange("description", e.target.value)}
              placeholder="e.g. type stripping"
              data-testid={`${testid}-description`}
            />
            <label htmlFor={`${id}-description`}>Description (fuzzy)</label>
          </div>
          {/* look of the matches of this filter in the table (Highlight.tsx) */}
          <HitSample kind="description" testid={`${testid}-description-sample`} />
          <button
            type="button"
            className="secondary"
            onClick={() => onChange("description", "")}
            disabled={description === ""}
            aria-label="clear"
            data-testid={`${testid}-description-clear`}
          >
            ✕
          </button>
        </div>

      </div>

      {/* own row (second .query) below the three inputs above: tags 2/3 of the width, dir 1/3 (SearchTab.css) */}
      <div className="query">
        {/* multi select of existing tags only (no creating here), own clear button: TagsField.tsx */}
        <div className="field field_tags">
          <TagsField
            value={tags}
            onChange={(value) => onChange("tags", value)}
            allTags={allTags}
            allowCreate={false}
            label="Tags"
            testid={`${testid}-tags`}
          />
        </div>

        {/* suggestions of directories from the server, own clear button: DirSelect.tsx */}
        <div className="field field_dir">
          <HitSample kind="dir" testid={`${testid}-dir-sample`} />
          <DirSelect value={dir} onChange={(value) => onChange("dir", value)} />
        </div>
      </div>

      <div className="row">
        {rowStart}
        <span className="label">priority</span>
        <ol className="priority">
          {priority.map((field) => (
            <li
              key={field}
              // drag and drop (left / right): dropped on another criterion takes its place.
              // Only the handle (.handle below) is draggable, the whole element is where it can be dropped
              className={[dragged === field ? "dragging" : "", over === field && dragged !== field ? "over" : ""].join(
                " "
              )}
              onDragOver={(e) => {
                // only our criteria can be dropped here (preventDefault = dropping allowed)
                if (dragged !== null) {
                  e.preventDefault();

                  setOver(field);
                }
              }}
              onDrop={(e) => {
                e.preventDefault();

                drop(field);
              }}
              data-testid={`${testid}-priority-${field}`}
            >
              {/* the only draggable part: the criterion can be moved only by it */}
              <span
                className="handle"
                draggable
                aria-label="drag to change the priority"
                onDragStart={(e) => {
                  e.dataTransfer.effectAllowed = "move";

                  // firefox doesn't start dragging without any data
                  e.dataTransfer.setData("text/plain", field);

                  // picture following the pointer: the whole criterion, not only the handle
                  e.dataTransfer.setDragImage(e.currentTarget.parentElement as HTMLElement, 10, 10);

                  setDragged(field);
                }}
                onDragEnd={() => {
                  setDragged(null);

                  setOver(null);
                }}
                data-testid={`${testid}-priority-handle-${field}`}
              >
                ⠿
              </span>
              {field}
            </li>
          ))}
        </ol>
        {/* formula of the score for the current query and order, changes with every reorder */}
        <code className="formula" data-testid={`${testid}-formula`}>
          {scoreFormula ?? "nothing to search for: all snippets listed, no score"}
        </code>
      </div>
    </>
  );
}
