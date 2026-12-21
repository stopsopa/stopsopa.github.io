/**
 * Small panel fixed in the bottom right corner of the viewport with the list of steps of the macro,
 * updated live while recording (see RecordLog.js for shapes of the steps).
 *
 * Why: to see what exactly is recorded without calling tool.list() in the console - not every key press
 * ends in the macro (only supported ACE commands are recorded), and here it is visible immediately.
 *
 * The textarea is editable: steps can be pasted (or corrected by hand) as json and loaded as the current macro
 * with button "load" - e.g. macro saved earlier from this panel. Text is validated first, see parseSteps().
 * While there is not loaded edit in the textarea, changes of the macro don't overwrite it ("cancel" drops the edit).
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

/**
 * Text from the textarea -> list of steps. Throws Error with the reason when it is not a valid macro.
 * Step is a string (text to type) or an array: ["name of the command"] or ["name of the command", { ...args }]
 */
export function parseSteps(text) {
  let list;

  try {
    list = JSON.parse(text);
  } catch (e) {
    throw new Error(`not a valid json: ${e.message}`);
  }

  if (!Array.isArray(list)) {
    throw new Error("json should be an array of steps");
  }

  list.forEach((step, i) => {
    const isText = typeof step === "string";

    const isCommand = Array.isArray(step) && typeof step[0] === "string" && step[0].length > 0 && step.length <= 2;

    if (!isText && !isCommand) {
      throw new Error(`step ${i + 1} should be a string or an array ["command"] / ["command", {args}]`);
    }

    if (isCommand && step.length === 2 && (step[1] === null || typeof step[1] !== "object" || Array.isArray(step[1]))) {
      throw new Error(`step ${i + 1}: second element (arguments of the command) should be an object`);
    }
  });

  return list;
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
    storageKey: "macro_steps_size",
    horizontal: "left",
    vertical: "up",
  });

  const textareaRef = useRef(null);

  // text edited/pasted in the textarea and not loaded yet, null - textarea shows current macro
  const [draft, setDraft] = useState(null);

  const [error, setError] = useState("");

  const editing = draft !== null;

  useEffect(() => {
    return RecordLog.subscribe((list) => setState(snapshot(list)));
  }, []);

  function cancel() {
    setDraft(null);

    setError("");
  }

  function load() {
    try {
      const list = parseSteps(draft);

      RecordLog.injectList(list);

      cancel();
    } catch (e) {
      setError(e.message);
    }
  }

  useEffect(() => {
    // keep the last recorded step in view
    if (textareaRef.current) {
      textareaRef.current.scrollTop = textareaRef.current.scrollHeight;
    }
  }, [state.text, visible]);

  function onEdit(e) {
    setDraft(e.target.value);

    setError("");
  }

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
          <span className="macro_steps_buttons gcp-css gcp-small">
            <button type="button" onClick={load} disabled={!editing} data-testid="macro-steps-load">
              load
            </button>
            <button
              type="button"
              className="secondary"
              onClick={cancel}
              disabled={!editing}
              data-testid="macro-steps-cancel"
            >
              cancel
            </button>
          </span>
        </div>
        {error && (
          <div className="macro_steps_error" data-testid="macro-steps-error">
            {error}
          </div>
        )}
        <textarea
          ref={textareaRef}
          className="macro_steps_textarea"
          data-testid="macro-steps"
          value={editing ? draft : state.text}
          onChange={onEdit}
          placeholder="paste steps of the macro as json and press load"
          spellCheck={false}
        />
      </div>,
      document.body
    );
  }

  return null;
}
