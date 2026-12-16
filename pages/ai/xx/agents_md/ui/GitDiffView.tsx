/**
 * Diff of one file in the git modal (GitChanges.tsx): MonacoDiff (read only) + a bar above it:
 *
 *   [↑ previous] [↓ next]  change 3 from 5
 *
 * Why: in a long file the changes are far below the visible part, they had to be searched by scrolling.
 *
 *   1. Another file (or side) is shown: the first change is scrolled into view.
 *   2. Buttons go to the previous / next change, after the last one comes the first one (and the other way around).
 *   3. The number is live: it follows scrolling, and a click / arrows inside of a change. The current change stays
 *      current as long as any part of it is visible, then the one closest to the middle of the view takes over.
 *   4. The same file changed on disk: the list is refreshed, nothing is scrolled.
 *
 * All positions are measured in the right (modified) editor: Monaco keeps both sides aligned, and in a narrow modal
 * (inline view) only that one is visible.
 *
 * Used skill: "monaco-wc-react".
 *
 * data-testid: agents-md-git-diff, agents-md-git-change-prev, agents-md-git-change-next, agents-md-git-change-count.
 */
import React, { useEffect, useRef, useState } from "react";

import { MonacoDiff } from "composite-monaco-diff/react";
import type { MonacoDiffChange, MonacoDiffElement } from "composite-monaco-diff/react";

import "./GitDiffView.css";

type Ready = Awaited<ReturnType<MonacoDiffElement["whenReady"]>>;

type Props = {
  // identity of the shown diff (file + side): a new one scrolls to the first change
  id: string;
  language: string;
  original: string;
  modified: string;
};

// the change is placed this far from the top of the view (part of its height), to show some context above it
const CONTEXT_ABOVE = 0.25;

// vertical position of a change in the right editor, in px of the whole document
function boxOf({ monaco, editor }: Ready, change: MonacoDiffChange) {
  const right = editor.getModifiedEditor();

  const lineHeight = right.getOption(monaco.editor.EditorOption.lineHeight);

  const start = change.modifiedStartLineNumber;

  // deletion: no lines on the right, only a gap after the line "start" (0: before the first line)
  if (change.modifiedEndLineNumber === 0) {
    const top = start === 0 ? 0 : right.getTopForLineNumber(start) + lineHeight;

    return { top, bottom: top + change.originalLines.length * lineHeight };
  }

  return {
    top: right.getTopForLineNumber(start),
    bottom: right.getTopForLineNumber(change.modifiedEndLineNumber) + lineHeight,
  };
}

export default function GitDiffView({ id, language, original, modified }: Props) {
  const element = useRef<MonacoDiffElement>(null);

  const ready = useRef<Ready | null>(null);

  // refs next to the states: listeners of Monaco are registered once and need the latest values
  const changesRef = useRef<MonacoDiffChange[]>([]);

  const currentRef = useRef(0);

  // null: not compared yet
  const [count, setCount] = useState<number | null>(null);

  const [current, setCurrent] = useState(0);

  function setChanges(changes: MonacoDiffChange[]) {
    changesRef.current = changes;

    setCount(changes.length);

    // an empty list comes also right before every new comparison: the position is kept for the list after it
    if (changes.length > 0) {
      select(Math.min(currentRef.current, changes.length - 1));
    }
  }

  function select(index: number) {
    currentRef.current = index;

    setCurrent(index);
  }

  function goTo(index: number) {
    const change = changesRef.current[index];

    if (ready.current === null || change === undefined) {
      return;
    }

    // before scrolling: follow() called by the scroll has to see the new one
    select(index);

    const right = ready.current.editor.getModifiedEditor();

    // the line highlight shows which change it is when all of them fit in the view
    right.setPosition({ lineNumber: Math.max(1, change.modifiedStartLineNumber), column: 1 });

    const top = boxOf(ready.current, change).top - right.getLayoutInfo().height * CONTEXT_ABOVE;

    right.setScrollTop(Math.max(0, top), ready.current.monaco.editor.ScrollType.Immediate);
  }

  function step(by: 1 | -1) {
    const { length } = changesRef.current;

    if (length > 0) {
      goTo((currentRef.current + by + length) % length);
    }
  }

  // current change after scrolling
  function follow() {
    const changes = changesRef.current;

    if (ready.current === null || changes.length === 0) {
      return;
    }

    const right = ready.current.editor.getModifiedEditor();

    const viewTop = right.getScrollTop();

    const viewBottom = viewTop + right.getLayoutInfo().height;

    const boxes = changes.map((change) => boxOf(ready.current!, change));

    const now = boxes[currentRef.current];

    if (now !== undefined && now.bottom > viewTop && now.top < viewBottom) {
      return;
    }

    const middle = (viewTop + viewBottom) / 2;

    // 0 when the middle of the view is inside of the change
    const distances = boxes.map(({ top, bottom }) => Math.max(top - middle, middle - bottom, 0));

    select(distances.indexOf(Math.min(...distances)));
  }

  // listeners of Monaco, once for the life of the editor
  useEffect(() => {
    let cancelled = false;

    const disposables: { dispose(): void }[] = [];

    element.current
      ?.whenReady()
      .then((api) => {
        if (cancelled) {
          return;
        }

        ready.current = api;

        const sides = [
          { editor: api.editor.getOriginalEditor(), start: "originalStartLineNumber", end: "originalEndLineNumber" },
          { editor: api.editor.getModifiedEditor(), start: "modifiedStartLineNumber", end: "modifiedEndLineNumber" },
        ] as const;

        disposables.push(sides[1].editor.onDidScrollChange(follow));

        for (const { editor, start, end } of sides) {
          disposables.push(
            editor.onDidChangeCursorPosition((e: { source: string; position: { lineNumber: number } }) => {
              // only the user: setPosition() and a new text move the cursor too
              if (e.source !== "mouse" && e.source !== "keyboard") {
                return;
              }

              const line = e.position.lineNumber;

              const index = changesRef.current.findIndex((c) => c[start] <= line && line <= c[end]);

              if (index !== -1) {
                select(index);
              }
            }),
          );
        }
      })
      // Monaco not loaded or the editor already removed: nothing to navigate
      .catch(() => {});

    return () => {
      cancelled = true;
      ready.current = null;
      disposables.forEach((d) => d.dispose());
    };
  }, []);

  // another file: its first change. Texts are already in the editor here (layout effect of MonacoDiff)
  useEffect(() => {
    let cancelled = false;

    let frame = 0;

    changesRef.current = [];
    setCount(null);
    select(0);

    element.current
      ?.whenChangesReady()
      .then((changes) => {
        if (cancelled) {
          return;
        }

        setChanges(changes);

        // next frame: Monaco has the layout of the new texts
        frame = requestAnimationFrame(() => goTo(0));
      })
      .catch(() => {});

    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
    };
  }, [id]);

  return (
    <>
      <div className="agents_md_git_diff_nav">
        <button
          type="button"
          className="secondary"
          disabled={!count}
          onClick={() => step(-1)}
          data-testid="agents-md-git-change-prev"
        >
          ↑ previous
        </button>
        <button
          type="button"
          className="secondary"
          disabled={!count}
          onClick={() => step(1)}
          data-testid="agents-md-git-change-next"
        >
          ↓ next
        </button>
        <span aria-live="polite" data-testid="agents-md-git-change-count">
          {count === null ? "comparing..." : count === 0 ? "no changes" : `change ${current + 1} from ${count}`}
        </span>
      </div>
      {/* MonacoDiff fills its parent: the parent has the height */}
      <div className="agents_md_git_diff no-gcp-css" data-testid="agents-md-git-diff">
        <MonacoDiff
          ref={element}
          language={language}
          original={original}
          modified={modified}
          onChangesUpdate={({ changes }) => {
            setChanges(changes);
            follow();
          }}
        />
      </div>
    </>
  );
}
