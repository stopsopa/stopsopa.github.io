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
 * Look: gcp-css (/css/gcp-css.css has to be linked in the html of the page).
 *
 * Usage:
 *   <StepPlayer onBeforeStep={() => setRecordOn(false)} />
 *     onBeforeStep - called just before a step is executed (to switch recording off, like "play" does)
 */
import React, { useEffect, useRef, useState } from "react";

import RecordLog from "./RecordLog.js";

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

  useEffect(() => {
    return RecordLog.subscribe((list) => {
      setSteps([...list]);

      // different macro: start from the beginning
      setIndex(0);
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
            {JSON.stringify(step)}
          </div>
        ))}
      </div>
    </div>
  );
}
