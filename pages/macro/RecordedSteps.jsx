/**
 * Small panel fixed in the bottom right corner of the viewport with the list of steps of the macro,
 * updated live while recording (see RecordLog.js for shapes of the steps).
 *
 * Why: to see what exactly is recorded without calling tool.list() in the console - not every key press
 * ends in the macro (only supported ACE commands are recorded), and here it is visible immediately.
 *
 * Shown/hidden by the parent (button "steps" next to "play").
 * Resizable by dragging the handle in the top left corner: the panel is anchored to the bottom right corner
 * of the viewport, so native css "resize" (handle in the bottom right corner) would be useless here.
 * Rendered through portal to document.body, because position: fixed is broken inside of transformed parents.
 *
 * Usage:
 *   <RecordedSteps visible={stepsOn} />
 */
import React, { useEffect, useRef, useState } from "react";

import { createPortal } from "react-dom";

import RecordLog from "./RecordLog.js";

import useCornerResize from "./useCornerResize.js";

import "./RecordedSteps.css";

/**
 * Valid json, one step per line - easier to read than JSON.stringify(list, null, 4)
 */
export function formatSteps(list) {
  if (list.length === 0) {
    return "[]";
  }

  const lines = list.map((step) => `  ${JSON.stringify(step)}`);

  return `[\n${lines.join(",\n")}\n]`;
}

function snapshot(list) {
  return {
    text: formatSteps(list),
    count: list.length,
  };
}

export default function RecordedSteps({ visible }) {
  const [state, setState] = useState(() => snapshot(RecordLog.list().list));

  // moving the handle left/up makes it bigger, bottom right corner stays where it is
  const { size, handleProps } = useCornerResize({
    initial: { width: 420, height: 250 },
    horizontal: "left",
    vertical: "up",
  });

  const textareaRef = useRef(null);

  useEffect(() => {
    return RecordLog.subscribe((list) => setState(snapshot(list)));
  }, []);

  useEffect(() => {
    // keep the last recorded step in view
    if (textareaRef.current) {
      textareaRef.current.scrollTop = textareaRef.current.scrollHeight;
    }
  }, [state.text, visible]);

  if (visible) {
    return createPortal(
      <div
        className="macro_steps"
        data-testid="macro-steps-box"
        style={{ width: `${size.width}px`, height: `${size.height}px` }}
      >
        <div className="macro_steps_resize" data-testid="macro-steps-resize" {...handleProps} />
        <div className="macro_steps_header">
          <span>recorded steps: </span>
          <span data-testid="macro-steps-count">{state.count}</span>
        </div>
        <textarea
          ref={textareaRef}
          className="macro_steps_textarea"
          data-testid="macro-steps"
          value={state.text}
          readOnly
          spellCheck={false}
        />
      </div>,
      document.body
    );
  }

  return null;
}
