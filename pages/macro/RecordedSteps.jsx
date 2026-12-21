/**
 * Lower box of the debug panel of the macro (MacroDebug.jsx): steps of the macro as json in a textarea,
 * updated live while recording (see RecordLog.js for shapes of the steps).
 *
 * Why: to see what exactly is recorded without calling tool.list() in the console - not every key press
 * ends in the macro (only supported ACE commands are recorded), and here it is visible immediately.
 *
 * Button "copy" copies the json to the clipboard (to save the macro somewhere).
 * The textarea is editable: steps can be pasted (or corrected by hand) as json and loaded as the current macro
 * with button "load" - e.g. macro saved earlier from this panel. Text is validated first, see parseSteps().
 * While there is not loaded edit in the textarea, changes of the macro don't overwrite it ("cancel" drops the edit).
 *
 * Button "save" (or "edit" when the debugger holds a macro of the library, label comes from the parent)
 * hands the json over to the parent, which opens the form of the saved macro with it (MacroForm.jsx).
 *
 * Usage:
 *   <RecordedSteps saveLabel="save" onSave={(text) => {}} />
 *     text - what is in the textarea at the moment: json of the current macro or not loaded edit
 */
import React, { useEffect, useRef, useState } from "react";

import RecordLog from "./RecordLog.js";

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

export default function RecordedSteps({ saveLabel = "save", onSave }) {
  const [state, setState] = useState(() => snapshot(RecordLog.list().list));

  const textareaRef = useRef(null);

  // text edited/pasted in the textarea and not loaded yet, null - textarea shows current macro
  const [draft, setDraft] = useState(null);

  const [error, setError] = useState("");

  const [copied, setCopied] = useState(false); // short confirmation in the label of the button "copy"

  const copiedTimerRef = useRef(null);

  const editing = draft !== null;

  const shown = editing ? draft : state.text;

  useEffect(() => {
    return () => clearTimeout(copiedTimerRef.current);
  }, []);

  async function copy() {
    try {
      await navigator.clipboard.writeText(shown);

      setCopied(true);

      clearTimeout(copiedTimerRef.current);

      copiedTimerRef.current = setTimeout(() => setCopied(false), 1500);
    } catch (e) {
      setError(`can't copy: ${e.message}`);
    }
  }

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
  }, [state.text]);

  function onEdit(e) {
    setDraft(e.target.value);

    setError("");
  }

  return (
    <div className="macro_steps" data-testid="macro-steps-box">
      <div className="macro_steps_header">
        <span>recorded steps: </span>
        <span data-testid="macro-steps-count">{state.count}</span>
        <span className="macro_steps_buttons gcp-css gcp-small">
          <button type="button" className="secondary" onClick={copy} data-testid="macro-steps-copy">
            {copied ? "copied" : "copy"}
          </button>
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
          <button type="button" onClick={() => onSave(shown)} data-testid="macro-steps-save">
            {saveLabel}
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
        value={shown}
        onChange={onEdit}
        placeholder="paste steps of the macro as json and press load"
        spellCheck={false}
      />
    </div>
  );
}
