/**
 * Debug panel of the macro feature: one section on the right side of the viewport, full height.
 * Navigation on the very top switches what is shown below it:
 *
 *   "debug" - the debugger, two boxes sharing the space:
 *     StepPlayer.jsx    - list of steps, click a step to select it, button "next" executes it (step by step),
 *                         steps can be removed and added by hand
 *     RecordedSteps.jsx - the same macro as json: live while recording, to copy from and to paste into
 *
 *   "saved" - library of saved macros (storage: macroLibrary.jsx):
 *     MacroSaved.jsx    - list with "create" above it, every row has a menu: edit, debug, clone, delete
 *     MacroForm.jsx     - form (title + steps as json) to create or update one saved macro, shown instead of the list
 *
 * How the debugger and the library work together:
 *   - "save" in the debugger opens the form prepopulated with its steps -> new saved macro
 *   - "debug" in the menu of a saved macro loads it into the debugger. From then the debugger "holds" that macro:
 *     its title is shown next to the navigation and button "save" is replaced with "edit", which opens the form
 *     of that macro with steps as they are in the debugger now -> update of the saved macro
 *   - the debugger lets the saved macro go ("x" next to its title, start of a new recording, delete of that macro)
 *     and works as a fresh one again
 *
 * The library is mounted only in view "saved": storage "customState" starts authentication when mounted.
 *
 * Why: to see what is recorded, to take it out (copy) or bring it in (paste json), and to go through the steps
 * one by one from any place of the list - all in one place, without floating windows covering the editor.
 *
 * The page is not covered: while the panel is mounted the rest of the page is moved to the left,
 * so the editor and the panel are next to each other.
 * How: the panel is position: fixed (portal to document.body), <html> gets class "macro_debug_open"
 * and css variable --macro-debug-width, and MacroDebug.css narrows the page by that width.
 * The pages build their layout in document.body in different ways (header added by /js/github.js,
 * position: fixed top bar in 002multi_tabs), that is why the page is not wrapped in a real flex container.
 *
 * Boundary between the page and the panel can be dragged left/right (handle on the left edge of the panel).
 * Width is remembered in localStorage (key "macro_debug_width").
 * Border between the two boxes can be dragged up/down too (handle between them): it changes how the height
 * of the panel is divided. Remembered in localStorage (key "macro_debug_split") as a fraction taken by the upper box.
 * After every change of the width "resize" event is dispatched on window, ACE editors listen to it.
 *
 * Mount it to show the panel, unmount to hide.
 *
 * Usage:
 *   {debugOn && <MacroDebug onBeforeStep={() => setRecordOn(false)} recordOn={recordOn} storage="local" />}
 *     onBeforeStep - called just before a step is executed (to switch recording off, like "play" does)
 *     recordOn     - true while recording: new recording is a fresh macro, not the saved one held by the debugger
 *     storage      - "local" or "customState", see macroLibrary.jsx
 */
import React, { useEffect, useRef, useState } from "react";

import { createPortal } from "react-dom";

import StepPlayer from "./StepPlayer.jsx";

import RecordedSteps, { formatSteps } from "./RecordedSteps.jsx";

import MacroSaved from "./MacroSaved.jsx";

import MacroForm from "./MacroForm.jsx";

import { LocalMacroLibrary, CustomStateMacroLibrary } from "./macroLibrary.jsx";

import CustomStateGate from "../CustomStateGate.tsx";

import RecordLog from "./RecordLog.js";

import "./MacroDebug.css";

const storageKey = "macro_debug_width";

const defaultWidth = 440;

const minWidth = 260;

const minPageWidth = 200; // what is always left for the page with the editor

function clamp(width) {
  return Math.max(minWidth, Math.min(window.innerWidth - minPageWidth, width));
}

/**
 * Width saved earlier or the default one (nothing saved, broken value, localStorage not available)
 */
function restore() {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey));

    if (Number.isFinite(saved)) {
      return clamp(saved);
    }
  } catch (e) {}

  return clamp(defaultWidth);
}

const splitStorageKey = "macro_debug_split";

const defaultSplit = 0.5; // both boxes the same height

function clampSplit(split) {
  return Math.max(0.1, Math.min(0.9, split));
}

/**
 * Fraction of the height taken by the upper box: saved earlier or the default one
 */
function restoreSplit() {
  try {
    const saved = JSON.parse(localStorage.getItem(splitStorageKey));

    if (Number.isFinite(saved)) {
      return clampSplit(saved);
    }
  } catch (e) {}

  return defaultSplit;
}

function saveSplit(split) {
  try {
    localStorage.setItem(splitStorageKey, JSON.stringify(split));
  } catch (e) {
    console.log("MacroDebug.jsx error: can't save the split: ", e);
  }
}

function save(width) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(width));
  } catch (e) {
    console.log("MacroDebug.jsx error: can't save the width: ", e);
  }
}

export default function MacroDebug({ onBeforeStep, recordOn, storage = "local" }) {
  const [view, setView] = useState("debug"); // "debug" | "list" | "form"

  // what the form is opened with: { id (null - create), title, text, back (view to return to on cancel), fromDebug }
  const [form, setForm] = useState(null);

  // saved macro held by the debugger: { id, title }, null - fresh debugger
  const [editing, setEditing] = useState(null);

  useEffect(() => {
    if (recordOn) {
      // new recording replaces the steps: it is not the saved macro anymore
      setEditing(null);
    }
  }, [recordOn]);

  function openForm(data) {
    setForm({ back: view, fromDebug: false, ...data });

    setView("form");
  }

  // "save" / "edit" of the debugger, text: json from its textarea
  function saveFromDebug(text) {
    if (editing) {
      openForm({ id: editing.id, title: editing.title, text, fromDebug: true });
    } else {
      openForm({ id: null, title: "", text, fromDebug: true });
    }
  }

  function formDone(saved) {
    const held = editing && editing.id === saved.id;

    if (form.fromDebug || held) {
      // the debugger holds what was just saved
      setEditing({ id: saved.id, title: saved.title });
    }

    if (held && !form.fromDebug) {
      // saved macro was changed in the form: the debugger follows
      RecordLog.injectList(saved.steps);
    }

    // NOTICE: view first. This runs after "await" (MacroForm.jsx), where React 18 with legacy root (render())
    // doesn't batch state updates: every set is a separate render, and the form can't be rendered without its data
    setView("list");

    setForm(null);
  }

  function formCancel() {
    setView(form.back);

    setForm(null);
  }

  function debugSaved(record) {
    RecordLog.injectList(record.steps);

    setEditing({ id: record.id, title: record.title });

    setView("debug");
  }

  function savedDeleted(id) {
    if (editing && editing.id === id) {
      setEditing(null);
    }
  }

  const Library = storage === "customState" ? CustomStateMacroLibrary : LocalMacroLibrary;

  const [width, setWidth] = useState(restore);

  const widthRef = useRef(width); // the newest width for onPointerEnd, state there might be one render behind

  const dragRef = useRef(null); // { x, width } from the moment when dragging started

  const [split, setSplit] = useState(restoreSplit);

  const splitRef = useRef(split); // the newest split for onSplitEnd

  const splitDragRef = useRef(null); // { y, top, total } heights of the boxes from the moment when dragging started

  const panelRef = useRef(null);

  useEffect(() => {
    const root = document.documentElement;

    root.classList.add("macro_debug_open");

    return () => {
      root.classList.remove("macro_debug_open");

      root.style.removeProperty("--macro-debug-width");

      window.dispatchEvent(new Event("resize"));
    };
  }, []);

  useEffect(() => {
    document.documentElement.style.setProperty("--macro-debug-width", `${width}px`);

    window.dispatchEvent(new Event("resize"));
  }, [width]);

  function onPointerDown(e) {
    e.preventDefault();

    e.currentTarget.setPointerCapture(e.pointerId);

    dragRef.current = { x: e.clientX, width };
  }

  function onPointerMove(e) {
    const start = dragRef.current;

    if (start) {
      // panel is on the right: moving the boundary to the left makes it wider
      const next = clamp(start.width + start.x - e.clientX);

      widthRef.current = next;

      setWidth(next);
    }
  }

  function onPointerEnd() {
    if (dragRef.current) {
      save(widthRef.current);
    }

    dragRef.current = null;
  }

  function onSplitDown(e) {
    e.preventDefault();

    e.currentTarget.setPointerCapture(e.pointerId);

    // heights of the boxes, not of the panel: padding and the handle itself are not divided
    const top = panelRef.current.querySelector(".macro_stepper").getBoundingClientRect().height;

    const bottom = panelRef.current.querySelector(".macro_steps").getBoundingClientRect().height;

    splitDragRef.current = { y: e.clientY, top, total: top + bottom };
  }

  function onSplitMove(e) {
    const start = splitDragRef.current;

    if (start) {
      // the border follows the pointer: upper box changes its height by the distance of the move
      const next = clampSplit((start.top + e.clientY - start.y) / start.total);

      splitRef.current = next;

      setSplit(next);
    }
  }

  function onSplitEnd() {
    if (splitDragRef.current) {
      saveSplit(splitRef.current);
    }

    splitDragRef.current = null;
  }

  return createPortal(
    <div
      className="macro_debug"
      data-testid="macro-debug-panel"
      ref={panelRef}
      style={{ width: `${width}px`, "--macro-debug-top": split, "--macro-debug-bottom": 1 - split }}
    >
      <div
        className="macro_debug_resize"
        data-testid="macro-debug-resize"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
      />
      <div className="macro_debug_nav gcp-css gcp-small">
        <div className="button-group">
          <button
            type="button"
            className={view === "debug" ? undefined : "secondary"}
            onClick={() => setView("debug")}
            aria-pressed={view === "debug"}
            data-testid="macro-debug-nav-debug"
          >
            debug
          </button>
          <button
            type="button"
            className={view === "debug" ? "secondary" : undefined}
            onClick={() => setView("list")}
            aria-pressed={view !== "debug"}
            data-testid="macro-debug-nav-saved"
          >
            saved
          </button>
        </div>
        {editing && (
          <span className="macro_debug_editing">
            <span className="macro_debug_editing_title" data-testid="macro-debug-editing">
              {editing.title}
            </span>
            <button
              type="button"
              className="macro_debug_detach"
              aria-label="let the saved macro go, debugger works as a fresh one"
              onClick={() => setEditing(null)}
              data-testid="macro-debug-detach"
            >
              x
            </button>
          </span>
        )}
      </div>
      {view === "debug" && (
        <>
          <StepPlayer onBeforeStep={onBeforeStep} />
          <div
            className="macro_debug_split"
            data-testid="macro-debug-split"
            onPointerDown={onSplitDown}
            onPointerMove={onSplitMove}
            onPointerUp={onSplitEnd}
            onPointerCancel={onSplitEnd}
          />
          <RecordedSteps saveLabel={editing ? "edit" : "save"} onSave={saveFromDebug} />
        </>
      )}
      {view !== "debug" && (
        <Library>
          {(library) => {
            if (library.error || !library.ready) {
              return (
                <div className="macro_debug_gate" data-testid="macro-debug-gate">
                  <CustomStateGate ready={library.ready} error={library.error} signIn={library.signIn} />
                </div>
              );
            }

            if (view === "form" && form) {
              return <MacroForm library={library} initial={form} onDone={formDone} onCancel={formCancel} />;
            }

            return (
              <MacroSaved
                library={library}
                onCreate={() => openForm({ id: null, title: "", text: "[]" })}
                onEdit={(record) => openForm({ id: record.id, title: record.title, text: formatSteps(record.steps) })}
                onDebug={debugSaved}
                onClone={(record) =>
                  openForm({ id: null, title: `${record.title} (copy)`, text: formatSteps(record.steps) })
                }
                onDeleted={savedDeleted}
              />
            );
          }}
        </Library>
      )}
    </div>,
    document.body
  );
}
