/**
 * Filters of the search in the library of snippets: description, body, dir, tags, priority + formula of the score.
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
import React, { useId } from "react";

import type { Field } from "./api.ts";

import DirSelect from "./DirSelect.tsx";

import { DEFAULT_PRIORITY } from "./urlState.ts";

export type Query = {
  description: string;
  body: string;
  // as typed: "node_js typescript"
  dir: string;
  // readonly: values coming from the url (useSearchParams) are readonly arrays
  tags: readonly string[];
  priority: readonly Field[];
};

// nothing to search for: all snippets are listed
export const EMPTY_QUERY: Query = { description: "", body: "", dir: "", tags: [], priority: DEFAULT_PRIORITY };

type Props = {
  value: Query;
  onChange: <K extends keyof Query>(key: K, value: Query[K]) => void;
  // all known tags, to choose from
  allTags: string[];
  // prefix of data-testid of every control
  testid?: string;
};

// "node_js typescript", "node_js/typescript", "node_js, typescript" - all the same
export const segments = (dir: string) => dir.split(/[\s,/]+/).filter((segment) => segment !== "");

// body of POST /agents_md/snippet/search for the given filters
export function searchBody({ description, body, dir, tags, priority }: Query) {
  return { description, body, tags, dir: segments(dir), priority };
}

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

export default function SnippetFilters({ value, onChange, allTags, testid = "agents-md-search" }: Props) {
  const { description, body, dir, tags, priority } = value;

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

  if (tags.length > 0) {
    given.push("tags");
  }

  if (segments(dir).length > 0) {
    given.push("dir");
  }

  const scoreFormula = formula(priority, given);

  function toggleTag(tag: string) {
    onChange("tags", tags.includes(tag) ? tags.filter((t) => t !== tag) : [...tags, tag]);
  }

  // moves criterion at index one position up (delta -1) or down (delta 1)
  function move(index: number, delta: number) {
    const next = [...priority];

    [next[index], next[index + delta]] = [next[index + delta], next[index]];

    onChange("priority", next);
  }

  return (
    <>
      <div className="query">
        {/* gcp-css: control first, label directly after it, placeholder must not be empty */}
        {/* .field: the input + button clearing it, on its right */}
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
          <button
            type="button"
            className="secondary"
            onClick={() => onChange("description", "")}
            disabled={description === ""}
            title="clear"
            data-testid={`${testid}-description-clear`}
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
          <button
            type="button"
            className="secondary"
            onClick={() => onChange("body", "")}
            disabled={body === ""}
            title="clear"
            data-testid={`${testid}-body-clear`}
          >
            ✕
          </button>
        </div>

        {/* suggestions of directories from the server, own clear button: DirSelect.tsx */}
        <div className="field">
          <DirSelect value={dir} onChange={(value) => onChange("dir", value)} />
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
              data-testid={`${testid}-tag-${tag}`}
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
                data-testid={`${testid}-priority-up-${field}`}
              >
                ←
              </button>
              <button
                type="button"
                className="secondary"
                onClick={() => move(index, 1)}
                disabled={index === priority.length - 1}
                title="less important"
                data-testid={`${testid}-priority-down-${field}`}
              >
                →
              </button>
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
