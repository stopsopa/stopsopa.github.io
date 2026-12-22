/**
 * Bar with settings of one editor, attached to the top of ACE editor: language (dropdown) and wrap (checkbox).
 * Shared by pages of the editor (002multi_tabs, 003next).
 *
 * Why: native light dropdown and checkbox floating over the dark editor looked like foreign elements.
 * Here they are drawn as a part of the editor: background, font and colors of ACE theme "idle_fingers"
 * (the one every editor in this project uses), written like a line of code - keys in the color of keywords,
 * values in the color of strings.
 *
 * Both controls are still native elements (keyboard, screen readers, the list of the dropdown), only restyled.
 *
 * Usage:
 *   <EditorToolbar
 *     languages={languages}          // list of ACE modes, see Ace.jsx
 *     lang={lang}
 *     onLang={(lang) => {}}
 *     wrap={wrap}
 *     onWrap={(wrap) => {}}
 *   />
 */
import React from "react";

import "./EditorToolbar.css";

export default function EditorToolbar({ languages, lang, onLang, wrap, onWrap }) {
  return (
    <div className="editor_toolbar" data-testid="editor-toolbar">
      <label className="editor_toolbar_item">
        <span className="editor_toolbar_key">lang</span>
        <span className="editor_toolbar_colon">:</span>
        <select
          className="editor_toolbar_select"
          value={lang}
          onChange={(e) => onLang(e.target.value)}
          data-testid="editor-lang"
        >
          {languages.map((l) => (
            <option key={l} value={l}>
              {l}
            </option>
          ))}
        </select>
      </label>
      <label className="editor_toolbar_item">
        <span className="editor_toolbar_key">wrap</span>
        <span className="editor_toolbar_colon">:</span>
        <input
          type="checkbox"
          className="editor_toolbar_checkbox"
          checked={Boolean(wrap)}
          onChange={(e) => onWrap(e.target.checked)}
          data-testid="editor-wrap"
        />
        <span className="editor_toolbar_value">{wrap ? "true" : "false"}</span>
      </label>
    </div>
  );
}
