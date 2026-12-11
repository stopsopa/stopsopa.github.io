/**
 * Floating box (right side of the screen, can be dragged by the handle in its header) shown next to the editor of
 * an md file (MdFileEditor.tsx): list of snippets of the library which MATCH the content of the editor.
 * Purpose: go through the snippets found in the md file one by one and bring the md file and the snippet in sync.
 *
 *   <MdFileSnippets
 *     md_file="AGENTS.md"                         // only a label in the diff
 *     reload={file}                              // new value = new file loaded: match again, marks are forgotten
 *     getContent={() => editor.current?.value}    // content of the editor now
 *     onApply={(content) => { ... }}              // new content of the whole md file, to put in the editor
 *   />
 *
 * How it works:
 *   1. match: POST /agents_md/matcher { content } - content of the editor (not the file on the disk), so the line
 *      numbers are always the ones of what the user sees. Run on load, after every applied diff, with "Refresh",
 *      and before opening a diff when the editor was edited in the meantime.
 *   2. matching = matcher found a position and similarity >= similarity_threshold_percentage of ../config.json
 *      (loaded live with every match, ./config.ts). Only matching snippets are listed.
 *   3. click on a row: modal on top with <MonacoDiff resolve>:
 *        left  - part of the md file: 5 lines above + chunk + 5 lines below (cutMd() of ./cutMd.ts, chunk =
 *                md_section_start - md_section_end, or similarity_start - similarity_end when those are null)
 *        right - the same 5 lines above + body of the snippet (GET /agents_md/snippet) + the same 5 lines below
 *      The user makes both sides the same.
 *   4. "Apply" (active when both sides are the same):
 *        - resolved text without the context differs from the body of the snippet: the snippet is saved at once
 *          (PUT /agents_md/snippet, description and tags kept)
 *        - the part of the md file is replaced with the resolved text IN MEMORY (onApply) - the md file itself is
 *          saved later, the regular way ("Save" of MdFileEditor.tsx, with its save sequence)
 *   5. the row is marked: green - md file was brought to the snippet (snippet not touched),
 *                         red   - the snippet was changed too (its file in the library was rewritten)
 *
 * Box: <Modal backdrop={false}> ("popover-react-non-modal-dialog" skill), diff: <Modal> + <MonacoDiff>
 * ("popover-react-modal-dialog" + "monaco-wc-react" skills). Copy of the project: lib/popover/PopoverModal.tsx.
 */
import React, { useEffect, useRef, useState } from "react";

import { MonacoDiff } from "composite-monaco-diff/react";

import { Modal } from "../../../../../lib/popover/PopoverModal.tsx";

import { api, type Snippet } from "./api.ts";

import { loadConfig } from "./config.ts";

import { snippetsListUrl, useSearchParams, useTabParams } from "./urlState.ts";

import { cutMd, splitLines, trimEmptyLines, type Cut } from "./cutMd.ts";

import "./MdFileSnippets.css";

// one element of "list" of POST /agents_md/matcher
type MatchItem = {
  snippet: string;
  similarity: number;
  similarity_start: number | null;
  similarity_end: number | null;
  md_section_start: number | null;
  md_section_end: number | null;
  description: string | null;
};

// result of one match: line numbers of "list" index lines of "content"
type Matched = {
  content: string;
  threshold: number;
  list: MatchItem[];
};

// green: only the md file was changed, red: the snippet was changed (saved) too
type Mark = "md" | "snippet";

// diff of one snippet opened in the modal. "left" and "right" change while the user resolves it
type Diff = {
  item: MatchItem;
  snippet: Snippet;
  cut: Cut;
  left: string;
  right: string;
};

type Props = {
  // name of the md file, for the label of the left side of the diff
  md_file: string;
  // changes when a file was loaded into the editor (null: no file)
  reload: unknown;
  // content of the editor, undefined when the editor is not ready
  getContent: () => string | undefined;
  // new content of the whole md file after a diff was applied
  onApply: (content: string) => void;
};

// range of lines of the md file shown in the diff: the chunk(s) of the match, or the match itself
function range(item: MatchItem): [number, number] {
  return [
    (item.md_section_start ?? item.similarity_start) as number,
    (item.md_section_end ?? item.similarity_end) as number,
  ];
}

/**
 * Body of the snippet from the resolved text of the diff: the text without the context wrapped around it.
 * The context was edited in the diff (it is not at the edges anymore): the same number of lines is cut off.
 */
function bodyOf(text: string, cut: Cut): string {
  if (text.length >= cut.above.length + cut.below.length && text.startsWith(cut.above) && text.endsWith(cut.below)) {
    return trimEmptyLines(text.slice(cut.above.length, text.length - cut.below.length));
  }

  const lines = splitLines(text);

  return trimEmptyLines(
    lines.slice(splitLines(cut.above).length, lines.length - splitLines(cut.below).length).join("")
  );
}

export default function MdFileSnippets({ md_file, reload, getContent, onApply }: Props) {
  const [matched, setMatched] = useState<Matched | null>(null);

  // for the link to the tab "Snippets" in the footer of the box
  const { setParam: setTabParam } = useTabParams();

  const { setParams: setSearchParams } = useSearchParams();

  // snippet (path) -> how it was solved
  const [marks, setMarks] = useState<Record<string, Mark>>({});

  // match / loading of a snippet / saving of a snippet in progress
  const [busy, setBusy] = useState(false);

  const [error, setError] = useState<string | null>(null);

  const [diff, setDiff] = useState<Diff | null>(null);

  const [differences, setDifferences] = useState(0);

  // position of the box: distance from the top and from the right edge of the screen (css variables)
  const [position, setPosition] = useState({ top: 80, right: 20 });

  // where the drag started, null: not dragging
  const drag = useRef<{ x: number; y: number; top: number; right: number } | null>(null);

  // number of the last match: answer of an older one is ignored
  const request = useRef(0);

  /**
   * Runs matcher against the content of the editor and keeps only matching snippets.
   * Returns the result (null on error / when a newer match was started).
   */
  async function match(): Promise<Matched | null> {
    const current = ++request.current;

    const content = getContent();

    setError(null);

    if (typeof content !== "string") {
      setError("editor is not ready");

      return null;
    }

    setBusy(true);

    let result: Matched | null = null;

    try {
      const [config, json] = await Promise.all([
        loadConfig(),
        api<{ list: MatchItem[] }>("POST", "/matcher", { content }),
      ]);

      const threshold = config.similarity_threshold_percentage;

      result = {
        content,
        threshold,
        list: json.list.filter((item) => item.similarity_start !== null && item.similarity >= threshold),
      };
    } catch (e) {
      if (current === request.current) {
        setError((e as Error).message);
      }
    }

    if (current === request.current) {
      setMatched(result);

      setBusy(false);

      return result;
    }

    return null;
  }

  useEffect(() => {
    setMarks({});
    setMatched(null);
    setDiff(null);

    if (reload) {
      match();
    }

    return () => {
      request.current += 1;
    };
  }, [reload]);

  // click on a row: both sides of the diff are prepared and the modal is opened
  async function open(item: MatchItem) {
    let current: Matched | null = matched;

    // the editor was edited since the match: line numbers are not valid anymore
    if (current === null || current.content !== getContent()) {
      current = await match();
    }

    const fresh = current?.list.find((row) => row.snippet === item.snippet);

    if (current && fresh) {
      setBusy(true);

      try {
        const snippet = await api<Snippet>("GET", `/snippet?file=${encodeURIComponent(fresh.snippet)}`);

        const cut = cutMd(current.content, ...range(fresh));

        setDifferences(0);

        setDiff({
          item: fresh,
          snippet,
          cut,
          left: cut.above + cut.chunk + cut.below,
          right: cut.above + trimEmptyLines(snippet.body) + (cut.chunk.endsWith("\n") ? "\n" : "") + cut.below,
        });
      } catch (e) {
        setError((e as Error).message);
      }

      setBusy(false);
    } else if (current) {
      setError(`${item.snippet} doesn't match the content of the editor anymore`);
    }
  }

  const resolved = diff !== null && diff.left === diff.right;

  // "Apply" of the diff modal, see point 4 of the top comment
  async function apply() {
    if (diff === null || diff.left !== diff.right) {
      return;
    }

    const { item, snippet, cut, left: text } = diff;

    const body = bodyOf(text, cut);

    const changed = body !== trimEmptyLines(snippet.body);

    setBusy(true);
    setError(null);

    try {
      if (changed) {
        // tags are not sent: kept. Snippet without description: PUT requires one, its path is used
        await api<Snippet>("PUT", "/snippet", {
          file: item.snippet,
          meta: { description: snippet.meta.description || item.snippet },
          body,
        });
      }

      onApply(cut.before + text + cut.after);

      setMarks((marks) => ({ ...marks, [item.snippet]: changed ? "snippet" : "md" }));

      setDiff(null);

      // new content of the editor (and maybe of the snippet): new line numbers
      await match();
    } catch (e) {
      setError((e as Error).message);

      setBusy(false);
    }
  }

  return (
    <>
      {/* Esc: not closed (onClose doesn't change anything) - the box lives as long as a file is in the editor */}
      <Modal
        open={Boolean(reload)}
        onClose={() => {}}
        backdrop={false}
        closeButton={false}
        width="460px"
        // "class", not className: react 18 sets className of a custom element as attribute "classname"
        {...{ class: "agents_md_snippets_box" }}
        style={{ "--box-top": `${position.top}px`, "--box-right": `${position.right}px` } as React.CSSProperties}
        data-testid="agents-md-md-file-snippets"
        header={
          <span
            className="agents_md_snippets_handle"
            title="drag to move"
            data-testid="agents-md-md-file-snippets-handle"
            onPointerDown={(e) => {
              drag.current = { x: e.clientX, y: e.clientY, ...position };

              e.currentTarget.setPointerCapture(e.pointerId);
            }}
            onPointerMove={(e) => {
              const start = drag.current;

              if (start) {
                setPosition({
                  top: Math.max(start.top + e.clientY - start.y, 0),
                  right: Math.max(start.right - (e.clientX - start.x), 0),
                });
              }
            }}
            onPointerUp={() => {
              drag.current = null;
            }}
          >
            ⠿ Matching snippets {matched && `(${matched.list.length})`}
          </span>
        }
        footer={
          <>
            {/*
              Tab "Snippets" with exactly the listed snippets (sub tab "list of paths"). Plain click: only the url
              params are changed (no reload, tabs stay mounted - not saved content of the editor survives).
              href: for "open in new tab" / copy link.
            */}
            {matched && matched.list.length > 0 && (
              <a
                href={snippetsListUrl(matched.list.map((item) => item.snippet))}
                onClick={(e) => {
                  if (!e.metaKey && !e.ctrlKey && !e.shiftKey) {
                    e.preventDefault();

                    setSearchParams({ mode: "list", list: matched.list.map((item) => item.snippet).join(",") });

                    setTabParam("tab", "snippets");
                  }
                }}
                className="agents_md_snippets_link"
                data-testid="agents-md-md-file-snippets-link"
              >
                open these in "Snippets"
              </a>
            )}
            <button type="button" onClick={match} disabled={busy} data-testid="agents-md-md-file-snippets-refresh">
              {busy ? "..." : "Refresh"}
            </button>
          </>
        }
      >
        {error && diff === null && (
          <pre className="agents_md_error" data-testid="agents-md-md-file-snippets-error">
            {error}
          </pre>
        )}

        {matched && (
          <p className="agents_md_snippets_threshold" data-testid="agents-md-md-file-snippets-threshold">
            similarity &gt;= {matched.threshold}%
          </p>
        )}

        {matched && matched.list.length === 0 && <p>no matching snippets</p>}

        <ul className="agents_md_snippets_list no-gcp-css">
          {matched?.list.map((item) => {
            const [start, end] = range(item);

            const mark = marks[item.snippet];

            return (
              <li
                key={item.snippet}
                className={mark ? `solved_${mark}` : undefined}
                title={[
                  item.description,
                  mark === "md" && "solved: md file updated",
                  mark === "snippet" && "solved: md file and snippet updated",
                ]
                  .filter(Boolean)
                  .join("\n")}
                data-mark={mark}
              >
                <div>
                  <span>{item.snippet}</span>
                  <small>
                    {item.similarity}% · lines {start}-{end}
                  </small>
                </div>
                {/* small button on the right: opens the diff of this snippet */}
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => open(item)}
                  data-testid={`agents-md-md-file-snippets-item-${item.snippet}`}
                >
                  diff
                </button>
              </li>
            );
          })}
        </ul>
      </Modal>

      {/* opened after the box, so it is above it (top layer). Closing = nothing is changed */}
      <Modal
        open={diff !== null}
        onClose={() => setDiff(null)}
        header={`Snippet: ${diff?.item.snippet ?? ""}`}
        width="96vw"
        lightDismiss={false}
        animation="fade"
        {...{ class: "gcp-css" }}
        data-testid="agents-md-md-file-snippets-diff"
        footer={
          <>
            <span className="agents_md_snippets_diff_status" data-testid="agents-md-md-file-snippets-diff-status">
              {resolved ? "Resolved - both sides are the same" : `${differences} differences left`}
            </span>
            <button
              type="button"
              className="secondary"
              onClick={() => setDiff(null)}
              data-testid="agents-md-md-file-snippets-diff-cancel"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={apply}
              disabled={!resolved || busy}
              data-testid="agents-md-md-file-snippets-diff-apply"
            >
              {busy ? "Applying..." : "Apply"}
            </button>
          </>
        }
      >
        <p>
          Make both sides the same (arrows in the margins, typing), then "Apply". The first and the last 5 lines on both
          sides are the same lines of the md file - only context, to see where the snippet sits.
        </p>

        {/* what is on each side: two halves above the two halves of the diff */}
        {diff && (
          <div className="agents_md_snippets_diff_sides">
            <div className="side_md" data-testid="agents-md-md-file-snippets-diff-left">
              <b>LEFT: md file - {md_file}</b>
              <span>
                lines {range(diff.item).join(" - ")} of the editor, as they are now. After "Apply" this part of the md
                file is replaced in the editor (saved later with "Save").
              </span>
            </div>
            <div className="side_snippet" data-testid="agents-md-md-file-snippets-diff-right">
              <b>RIGHT: snippet - {diff.item.snippet}</b>
              <span>
                body of the snippet from the library, put in the place of those lines. Changed here: "Apply" saves the
                snippet file at once (row goes red).
              </span>
            </div>
          </div>
        )}

        {error && diff !== null && (
          <pre className="agents_md_error" data-testid="agents-md-md-file-snippets-diff-error">
            {error}
          </pre>
        )}

        {/* MonacoDiff fills its parent: the parent has the height. Rendered only while a diff is opened */}
        <div className="agents_md_snippets_diff no-gcp-css">
          {diff !== null && (
            <MonacoDiff
              resolve
              language="markdown"
              original={diff.left}
              modified={diff.right}
              onChange={({ original, modified }) =>
                setDiff((diff) => (diff ? { ...diff, left: original, right: modified } : diff))
              }
              onChangesUpdate={({ changes }) => setDifferences(changes.length)}
            />
          )}
        </div>
      </Modal>
    </>
  );
}
