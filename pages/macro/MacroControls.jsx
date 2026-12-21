/**
 * All buttons of the macro feature in one row, shared by pages of the editor (002multi_tabs, 003next):
 *   [ record ]  [ play | debug ]     (small gcp-css buttons)
 *
 *   record       - switches recording on/off (dot in the button: green = off, red and pulsing = recording)
 *   play         - executes the whole macro at once
 *   debug        - opens/closes MacroDebug.jsx, panel on the right: recorded steps (copy / paste json)
 *                  and playing the macro step by step, plus the list of saved macros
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
 *     storage="customState"
 *   />
 *     storage - where saved macros are kept, see macroLibrary.jsx:
 *               "local" (default, localStorage) or "customState" (page with signed in user)
 */
import React, { useState } from "react";

import MacroDebug from "./MacroDebug.jsx";

import "./MacroControls.css";

export default function MacroControls({ recordOn, onRecordToggle, play, onBeforeStep, storage = "local" }) {
  const [debugOn, setDebugOn] = useState(false);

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
            onClick={() => setDebugOn((x) => !x)}
            data-testid="macro-debug-toggle"
            aria-pressed={debugOn}
          >
            debug
          </button>
        </div>
      </span>
      {debugOn && <MacroDebug onBeforeStep={onBeforeStep} recordOn={recordOn} storage={storage} />}
    </>
  );
}
