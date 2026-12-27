/**
 * Form of one saved macro in the debug panel of the macro (MacroDebug.jsx): title + steps as json.
 * The same form creates a new macro in the library (macroLibrary.jsx) and updates an existing one.
 *
 * It is opened from a few places, always prepopulated by the caller:
 *   - "create" above the list of saved macros: empty
 *   - "save" in the debugger: steps of the debugger, to give them a title and keep them
 *   - "edit" in the debugger (debugger holds a saved macro): that macro with steps as they are in the debugger now
 *   - "edit" / "clone" in the menu of a row of the list
 *
 * Steps are validated the same way as json pasted into the debugger (parseSteps of RecordedSteps.jsx).
 *
 * Usage:
 *   <MacroForm
 *     library={library}                              // see macroLibrary.jsx
 *     initial={{ id: null, title: "", text: "[]" }}  // id: null - create, otherwise update of that record
 *     onDone={(saved) => {}}                         // saved: { id, title, steps }, after it is stored
 *     onCancel={() => {}}
 *   />
 */
import React, { useId, useState } from "react";

import { parseSteps } from "./RecordedSteps.jsx";

import "./MacroForm.css";

export default function MacroForm({ library, initial, onDone, onCancel }) {
  const [title, setTitle] = useState(initial.title);

  const [text, setText] = useState(initial.text);

  const [errors, setErrors] = useState({}); // { title, steps, save }

  const [saving, setSaving] = useState(false);

  const titleId = useId();

  const stepsId = useId();

  const creating = initial.id === null;

  async function submit(e) {
    e.preventDefault();

    const found = {};

    const cleanTitle = title.trim();

    if (cleanTitle.length === 0) {
      found.title = "title is required";
    }

    let steps;

    try {
      steps = parseSteps(text);
    } catch (e) {
      found.steps = e.message;
    }

    if (Object.keys(found).length > 0) {
      setErrors(found);

      return;
    }

    setErrors({});

    setSaving(true);

    try {
      let id = initial.id;

      if (creating) {
        id = await library.create({ title: cleanTitle, steps });
      } else {
        await library.update(id, { title: cleanTitle, steps });
      }

      onDone({ id, title: cleanTitle, steps });
    } catch (e) {
      setSaving(false);

      setErrors({ save: `can't save: ${e.message}` });
    }
  }

  return (
    <form className="macro_form gcp-css" onSubmit={submit} data-testid="macro-form" noValidate>
      <div className="macro_form_heading" data-testid="macro-form-heading">
        {creating ? "new macro" : "edit macro"}
      </div>
      <div className="input-wrapper" data-error={errors.title ? "" : undefined}>
        <input
          type="text"
          id={titleId}
          placeholder=" "
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          aria-invalid={errors.title ? "true" : undefined}
          data-testid="macro-form-title"
        />
        <label htmlFor={titleId}>Title *</label>
        <div className="error" data-testid="macro-form-title-error">
          {errors.title}
        </div>
      </div>
      <div className="input-wrapper macro_form_steps" data-error={errors.steps ? "" : undefined}>
        <textarea
          id={stepsId}
          placeholder=" "
          value={text}
          onChange={(e) => setText(e.target.value)}
          spellCheck={false}
          aria-invalid={errors.steps ? "true" : undefined}
          data-testid="macro-form-steps"
        />
        <label htmlFor={stepsId}>Steps (json)</label>
        <div className="error" data-testid="macro-form-steps-error">
          {errors.steps}
        </div>
      </div>
      {errors.save && (
        <div className="macro_form_failure" data-testid="macro-form-save-error">
          {errors.save}
        </div>
      )}
      <div className="macro_form_buttons gcp-small">
        <button type="submit" disabled={saving} data-testid="macro-form-submit">
          {creating ? "save" : "update"}
        </button>
        <button
          type="button"
          className="secondary"
          onClick={onCancel}
          disabled={saving}
          data-testid="macro-form-cancel"
        >
          cancel
        </button>
      </div>
    </form>
  );
}
