/**
 * Popup "add snippet" of the box "Matching snippets" (MdFileSnippets.tsx): search in the library of snippets with
 * the same filters as the tab "Snippets" (SnippetFilters.tsx) and a table of results like there, but the last
 * column has only the button "add" - the picked snippet is passed to the parent, the popup stays opened
 * (more snippets can be added one after another).
 *
 *   <SnippetPicker
 *     open={open}
 *     onClose={() => setOpen(false)}
 *     listed={["css/nesting.md"]}          // already on the list: button disabled, label "added"
 *     onAdd={(snippet) => { ... }}         // path of the snippet, relative to AGENTS_MD_MATCHER_DIR/snippets
 *   />
 *
 * First column: "X" of a snippet not in sync with md files of projects which list it (SnippetSync.tsx, ?sync=1).
 *
 * The filters live in useState here (not in the url like in the tab "Snippets") - they are forgotten on reload.
 * The search (POST /agents_md/snippet/search, debounced) runs only while the popup is opened.
 * Modal: <Modal> of the "popover-react-modal-dialog" skill (lib/popover/PopoverModal.tsx), as big as the screen.
 */
import React, { useEffect, useRef, useState } from "react";

import { Modal } from "../../../../../lib/popover/PopoverModal.tsx";

import { api, type SearchResponse } from "./api.ts";

import SnippetSyncFlag from "./SnippetSync.tsx";

import SnippetFilters, { EMPTY_QUERY, searchBody, type Query } from "./SnippetFilters.tsx";

// layout of the filters and of the table: classes nested under .agents_md_search
import "./SearchTab.css";

type Props = {
  open: boolean;
  onClose: () => void;
  // snippets already on the list of the parent
  listed: string[];
  onAdd: (snippet: string) => void;
};

export default function SnippetPicker({ open, onClose, listed, onAdd }: Props) {
  const [query, setQuery] = useState<Query>(EMPTY_QUERY);

  const [data, setData] = useState<SearchResponse | null>(null);

  const [error, setError] = useState<string | null>(null);

  // number of the last request: responses of older ones (still typing) are ignored
  const lastRequest = useRef(0);

  useEffect(() => {
    if (open) {
      const timer = setTimeout(async () => {
        const request = ++lastRequest.current;

        try {
          const json = await api<SearchResponse>("POST", "/snippet/search?sync=1", searchBody(query));

          if (request === lastRequest.current) {
            setData(json);
            setError(null);
          }
        } catch (e) {
          if (request === lastRequest.current) {
            setError((e as Error).message);
          }
        }
      }, 250);

      return () => clearTimeout(timer);
    }
  }, [open, query]);

  const { priority } = query;

  return (
    <Modal
      open={open}
      onClose={onClose}
      header="Add snippet"
      width="96vw"
      animation="fade"
      // "class", not className: react 18 sets className of a custom element as attribute "classname"
      {...{ class: "gcp-css" }}
      data-testid="agents-md-picker"
      footer={
        <button type="button" className="secondary" onClick={onClose} data-testid="agents-md-picker-close">
          Close
        </button>
      }
    >
      <div className="agents_md_search agents_md_picker">
        <SnippetFilters
          value={query}
          onChange={(key, value) => setQuery((query) => ({ ...query, [key]: value }))}
          // every response of the search carries all tags of the library
          allTags={data?.tags ?? []}
          testid="agents-md-picker"
        />

        {error && (
          <pre className="agents_md_error" data-testid="agents-md-picker-error">
            {error}
          </pre>
        )}

        {data && (
          <table className="agents_md_table" data-testid="agents-md-picker-table">
            <thead>
              <tr>
                {/* snippet not the same in md files of projects which list it (SnippetSync.tsx) */}
                <th></th>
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
              {data.list.map((item) => {
                const added = listed.includes(item.snippet);

                return (
                  <tr
                    key={item.snippet}
                    // found (green, as in the tab "Snippets"): total score or score of any criterion above 0
                    // listed: already on the list "Matching snippets" - grey, bold (SearchTab.css)
                    className={[
                      [item.score, ...priority.map((field) => item.scores[field])].some((score) => Number(score) > 0)
                        ? "found"
                        : "",
                      added ? "listed" : "",
                    ].join(" ")}
                    data-listed={added}
                  >
                    <td>
                      <SnippetSyncFlag item={item} testid={`agents-md-picker-sync-${item.snippet}`} />
                    </td>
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
                        disabled={added}
                        onClick={() => onAdd(item.snippet)}
                        data-testid={`agents-md-picker-add-${item.snippet}`}
                      >
                        {added ? "added" : "add"}
                      </button>
                    </td>
                  </tr>
                );
              })}
              {data.list.length === 0 && (
                <tr className="not_found">
                  <td colSpan={priority.length + 7}>nothing found</td>
                </tr>
              )}
            </tbody>
          </table>
        )}
      </div>
    </Modal>
  );
}
