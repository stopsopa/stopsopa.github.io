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
 *     onAdd={(snippet) => { ... }}         // path of the snippet, relative to AGENTS_MD_STORAGE/snippets
 *   />
 *
 * First column: "X" of a snippet not in sync with md files of projects which list it (SnippetSync.tsx, ?sync=1).
 *
 * Hover over a cell of the column "snippet": full body of that snippet in a tooltip on the right of the cell - the
 * same as in the tab "Snippets" (SearchTab.tsx, "popover-react-tooltip" skill, style .agents_md_snippet_tip of
 * SearchTab.css). Bodies are fetched once (GET /agents_md/snippet) and kept until the next search.
 *
 * The filters live in useState here (not in the url like in the tab "Snippets") - they are forgotten on reload.
 * The search (POST /agents_md/snippet/search, debounced) runs only while the popup is opened.
 * Modal: <Modal> of the "popover-react-modal-dialog" skill (lib/popover/PopoverModal.tsx), as big as the screen.
 */
import React, { useEffect, useId, useRef, useState } from "react";

import { Modal } from "../../../../../lib/popover/PopoverModal.tsx";

import { api, type SearchItem, type SearchResponse, type Snippet } from "./api.ts";

import { Fuzzy, SnippetPath } from "./Highlight.tsx";

import SnippetSyncFlag from "./SnippetSync.tsx";

import ScoreTip from "./ScoreTip.tsx";

import SnippetFilters, { EMPTY_QUERY, searchBody, segments, type Query } from "./SnippetFilters.tsx";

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

  // id of the one tooltip shared by all cells of the column "snippet"
  const tipId = `${useId()}-tip`;

  // tooltip of the column "score": breakdown of the score of the hovered row (ScoreTip.tsx)
  const scoreTipId = `${tipId}-score`;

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
    if (open) {
      const timer = setTimeout(async () => {
        const request = ++lastRequest.current;

        bodies.current.clear();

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
                    <td
                      {...{ popovertarget: tipId, "data-popover-hover": "" }}
                      aria-describedby={tipId}
                      onMouseEnter={() => showBody(item.snippet)}
                      data-testid={`agents-md-picker-snippet-${item.snippet}`}
                    >
                      {/* what matched is marked the same way as in the tab "Snippets" (Highlight.tsx) */}
                      <SnippetPath path={item.snippet} segments={segments(query.dir)} query={query.path} />
                    </td>
                    <td data-testid={`agents-md-picker-score-${item.snippet}`}>
                      {/* the number itself is the anchor: the tooltip opens right under it */}
                      <span
                        className="agents_md_score_anchor"
                        {...{ popovertarget: scoreTipId, "data-popover-hover": "" }}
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
                      <Fuzzy text={item.description ?? ""} query={query.description} kind="description" />
                    </td>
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

        {/* one tooltip for all cells of the column "score": how the score of the hovered row was built */}
        <ScoreTip id={scoreTipId} item={scoreItem} priority={priority} testid="agents-md-picker-score-tip" />

        {/* one tooltip for all cells of the column "snippet": placed next to the hovered one (as SearchTab.tsx) */}
        <div
          id={tipId}
          data-popover
          // loading: not visible until the body is here - otherwise placed for "loading..." and moved when it came
          className={`right agents_md_snippet_tip${tip?.text == null ? " loading" : ""}`}
          data-testid="agents-md-picker-snippet-tip"
          {...{ popover: "hint" }}
        >
          {/* words of the body matching the filter "Body (fuzzy)" are marked */}
          <pre>{tip?.text == null ? "loading..." : <Fuzzy text={tip.text} query={query.body} kind="body" />}</pre>
        </div>
      </div>
    </Modal>
  );
}
