/**
 * Upper box of the debug panel of the macro (MacroDebug.jsx): list of steps to play the macro step by step.
 *
 * Why: "play" executes the whole macro at once, and when the result is different than expected
 * it is hard to tell which step went wrong. Here the step which is about to be executed is always shown
 * (highlighted), so the editor can be inspected between the steps.
 *
 * Button "next" executes the highlighted step and highlights the following one.
 * After the last step it goes back to the first one.
 * Click on any step of the list selects it as the one to execute - stepping can start/continue from any place.
 *
 * The list is editable: "x" of a row removes that step, and a step written by hand as json
 * (e.g. ["gotolineend"] or "text to type") can be added above or below the highlighted step.
 * Every such change becomes the current macro at once (RecordLog.injectList), the highlight stays where it was.
 *
 * Look: gcp-css (/css/gcp-css.css has to be linked in the html of the page).
 *
 * Usage:
 *   <StepPlayer onBeforeStep={() => setRecordOn(false)} />
 *     onBeforeStep - called just before a step is executed (to switch recording off, like "play" does)
 */
import React, { useEffect, useId, useRef, useState } from "react";

import RecordLog from "./RecordLog.js";

import { parseSteps } from "./RecordedSteps.jsx";

import "./StepPlayer.css";

function rowState(i, index) {
  if (i < index) {
    return "done";
  }

  if (i === index) {
    return "next";
  }

  return "waiting";
}

export default function StepPlayer({ onBeforeStep }) {
  const [steps, setSteps] = useState(() => [...RecordLog.list().list]);

  // index of the step which is shown as the next one and will be executed by button "next"
  const [index, setIndex] = useState(0);

  const listRef = useRef(null);

  // step to highlight after the list was changed from here, null - list changed elsewhere: back to the first step
  const keepIndexRef = useRef(null);

  const [newStep, setNewStep] = useState(""); // json of the step to add by hand

  const [addError, setAddError] = useState("");

  const addId = useId();

  useEffect(() => {
    return RecordLog.subscribe((list) => {
      setSteps([...list]);

      if (keepIndexRef.current === null) {
        // different macro: start from the beginning
        setIndex(0);
      } else {
        setIndex(keepIndexRef.current);

        keepIndexRef.current = null;
      }
    });
  }, []);

  useEffect(() => {
    // keep the current step in view
    if (listRef.current) {
      const row = listRef.current.children[index];

      if (row) {
        row.scrollIntoView({ block: "nearest" });
      }
    }
  }, [index]);

  function next() {
    if (typeof onBeforeStep === "function") {
      onBeforeStep();
    }

    RecordLog.playStep(index);

    const following = index + 1;

    setIndex(following < steps.length ? following : 0);
  }

  function change(list, highlighted) {
    keepIndexRef.current = Math.max(0, Math.min(list.length - 1, highlighted));

    RecordLog.injectList(list);
  }

  function remove(e, i) {
    e.stopPropagation(); // not a click on the row: don't select it

    const list = steps.filter((step, k) => k !== i);

    // steps above the highlighted one are gone: it moves up together with them
    change(list, i < index ? index - 1 : index);
  }

  /**
   * where: "above" - before the highlighted step, new step becomes the highlighted one (next to execute)
   *        "below" - after the highlighted step, highlight stays
   */
  function add(where) {
    let added;

    try {
      added = parseSteps(`[${newStep}]`);
    } catch (e) {
      return setAddError(e.message);
    }

    if (added.length === 0) {
      return setAddError(`write a step as json, e.g. ["gotolineend"] or "text to type"`);
    }

    const position = steps.length === 0 || where === "above" ? index : index + 1;

    const list = [...steps];

    list.splice(position, 0, ...added);

    change(list, index);

    setNewStep("");

    setAddError("");
  }

  // don't take focus from the editor: cursor and selection stay visible while stepping
  function keepFocus(e) {
    e.preventDefault();
  }

  const empty = steps.length === 0;

  const current = steps[index];

  return (
    <div className="macro_stepper gcp-css gcp-small" data-testid="macro-stepper-box">
      <div className="macro_stepper_bar">
        <button type="button" onMouseDown={keepFocus} onClick={next} disabled={empty} data-testid="macro-stepper-next">
          next
        </button>
        <button
          type="button"
          className="secondary"
          onMouseDown={keepFocus}
          onClick={() => setIndex(0)}
          disabled={empty}
          data-testid="macro-stepper-restart"
        >
          restart
        </button>
        <span className="macro_stepper_counter" data-testid="macro-stepper-counter">
          {empty ? "nothing recorded" : `step ${index + 1} of ${steps.length}`}
        </span>
      </div>
      <div className="macro_stepper_current" data-testid="macro-stepper-current">
        {empty ? "" : JSON.stringify(current)}
      </div>
      <div className="macro_stepper_list" ref={listRef}>
        {steps.map((step, i) => (
          <div
            key={i}
            className={`macro_stepper_row macro_stepper_row_${rowState(i, index)}`}
            data-testid="macro-stepper-step"
            data-state={rowState(i, index)}
            onMouseDown={keepFocus}
            onClick={() => setIndex(i)}
          >
            <span className="macro_stepper_row_number">{i + 1}</span>
            <span className="macro_stepper_row_text">{JSON.stringify(step)}</span>
            <button
              type="button"
              className="macro_stepper_remove"
              aria-label={`remove step ${i + 1}`}
              onMouseDown={keepFocus}
              onClick={(e) => remove(e, i)}
              data-testid="macro-stepper-remove"
            >
              x
            </button>
          </div>
        ))}
      </div>
      <div className="macro_stepper_add">
        <div className="input-wrapper" data-error={addError ? "" : undefined}>
          <input
            type="text"
            id={addId}
            placeholder=" "
            value={newStep}
            onChange={(e) => {
              setNewStep(e.target.value);

              setAddError("");
            }}
            spellCheck={false}
            aria-invalid={addError ? "true" : undefined}
            data-testid="macro-stepper-add-input"
          />
          <label htmlFor={addId}>New step (json)</label>
          <div className="error" data-testid="macro-stepper-add-error">
            {addError}
          </div>
        </div>
        <div className="button-group">
          <button
            type="button"
            className="secondary"
            onClick={() => add("above")}
            data-testid="macro-stepper-add-above"
          >
            add above
          </button>
          <button
            type="button"
            className="secondary"
            onClick={() => add("below")}
            data-testid="macro-stepper-add-below"
          >
            add below
          </button>
        </div>
      </div>
    </div>
  );
}
