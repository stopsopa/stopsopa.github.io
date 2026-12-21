/**
 * Debug panel of the macro feature: one section on the right side of the viewport, full height, with two boxes
 * sharing its space:
 *   StepPlayer.jsx    - list of steps, click a step to select it, button "next" executes it (step by step)
 *   RecordedSteps.jsx - the same macro as json: live while recording, to copy from and to paste into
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
 * After every change of the width "resize" event is dispatched on window, ACE editors listen to it.
 *
 * Mount it to show the panel, unmount to hide.
 *
 * Usage:
 *   {debugOn && <MacroDebug onBeforeStep={() => setRecordOn(false)} />}
 *     onBeforeStep - called just before a step is executed (to switch recording off, like "play" does)
 */
import React, { useEffect, useRef, useState } from "react";

import { createPortal } from "react-dom";

import StepPlayer from "./StepPlayer.jsx";

import RecordedSteps from "./RecordedSteps.jsx";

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

function save(width) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(width));
  } catch (e) {
    console.log("MacroDebug.jsx error: can't save the width: ", e);
  }
}

export default function MacroDebug({ onBeforeStep }) {
  const [width, setWidth] = useState(restore);

  const widthRef = useRef(width); // the newest width for onPointerEnd, state there might be one render behind

  const dragRef = useRef(null); // { x, width } from the moment when dragging started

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

  return createPortal(
    <div className="macro_debug" data-testid="macro-debug-panel" style={{ width: `${width}px` }}>
      <div
        className="macro_debug_resize"
        data-testid="macro-debug-resize"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
      />
      <StepPlayer onBeforeStep={onBeforeStep} />
      <RecordedSteps />
    </div>,
    document.body
  );
}
