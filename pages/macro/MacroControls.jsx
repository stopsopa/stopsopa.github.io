/**
 * All buttons of the macro feature in one row, shared by pages of the editor (002multi_tabs, 003next):
 *   [ record ]  [ play | step by step ]  [ show steps ]     (small gcp-css buttons)
 *
 *   record       - switches recording on/off (dot in the button: green = off, red and pulsing = recording)
 *   play         - executes the whole macro at once
 *   step by step - opens/closes StepPlayer.jsx, window to go through the macro one step at a time
 *   show steps   - opens/closes RecordedSteps.jsx, panel with the list of recorded steps
 *
 * /css/gcp-css.css has to be linked in the html of the page.
 * NOTICE: gcp-css styles only what is INSIDE of element with class "gcp-css", that is why there is a wrapper
 * around the buttons (button-group on the same element as gcp-css is not styled).
 *
 * Usage:
 *   <MacroControls
 *     recordOn={recordOn}
 *     onRecordToggle={() => setRecordOn((x) => !x)}
 *     play={play}
 *     onBeforeStep={() => setRecordOn(false)}
 *   />
 */
import React, { useState } from "react";

import StepPlayer from "./StepPlayer.jsx";

import RecordedSteps from "./RecordedSteps.jsx";

import "./MacroControls.css";

export default function MacroControls({ recordOn, onRecordToggle, play, onBeforeStep }) {
  const [stepperOn, setStepperOn] = useState(false);

  const [stepsOn, setStepsOn] = useState(false);

  return (
    <>
      <span className="gcp-css gcp-small macro_controls">
        <button
          type="button"
          onClick={onRecordToggle}
          data-testid="macro-record"
          className="secondary"
          aria-pressed={recordOn}
        >
          record
          <span
            className={recordOn ? "macro_controls_dot macro_controls_dot_on" : "macro_controls_dot"}
            data-testid="macro-record-dot"
            data-state={recordOn ? "on" : "off"}
          ></span>
        </button>
        <div className="button-group">
          <button type="button" onClick={play} data-testid="macro-play" title="(cmd|ctrl)+r">
            play
          </button>
          <button
            type="button"
            className="secondary"
            onClick={() => setStepperOn((x) => !x)}
            data-testid="macro-stepper-toggle"
            aria-pressed={stepperOn}
          >
            step by step
          </button>
        </div>
        <button
          type="button"
          className="secondary"
          onClick={() => setStepsOn((x) => !x)}
          data-testid="macro-steps-toggle"
          aria-pressed={stepsOn}
        >
          {stepsOn ? "hide steps" : "show steps"}
        </button>
      </span>
      <StepPlayer visible={stepperOn} onBeforeStep={onBeforeStep} />
      <RecordedSteps visible={stepsOn} />
    </>
  );
}
