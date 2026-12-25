/**
 * Antigravity tracker - modal with settings: default renewal interval and list of models.
 * Every change is saved at once, there is no "Save" button.
 */
import React, { useState } from "react";
import type { AntigravityData } from "./useAntigravityData.ts";
import Modal from "./Modal.tsx";
import usePending from "./usePending.ts";
import usePopconfirm from "./Popconfirm.tsx";

const RENEWAL_HOURS_MIN = 1;
const RENEWAL_HOURS_MAX = 168;

/*
 * Renewal hours input: typing changes only the local text (draft), so the field can be cleared
 * and retyped freely. Commit on blur and on Enter = ONE Firebase write, Escape restores the saved value.
 * Empty / not a number / the same value as saved: no write. Value is clamped to RENEWAL_HOURS_MIN..RENEWAL_HOURS_MAX
 * (0 or negative would make "Expired Now" renew immediately and the simulation slider would have max 0).
 */
function RenewalHoursInput({ hours, onSave }: { hours: number; onSave: (hours: number) => Promise<unknown> }) {
  // null = nothing typed
  const [draft, setDraft] = useState<string | null>(null);

  async function commit() {
    const text = draft;
    if (text === null) {
      return;
    }

    const parsed = parseInt(text, 10);
    const safeHours = Math.max(RENEWAL_HOURS_MIN, Math.min(RENEWAL_HOURS_MAX, parsed));

    if (isNaN(parsed) || safeHours === hours) {
      setDraft(null);
      return;
    }

    // doesn't throw - after a failed write the input falls back to the saved value
    await onSave(safeHours);

    // text is removed only when the user didn't type something new during the write
    setDraft((prev) => (prev === text ? null : prev));
  }

  return (
    <input
      id="renewalHoursInput"
      type="number"
      min={RENEWAL_HOURS_MIN}
      max={RENEWAL_HOURS_MAX}
      value={draft ?? String(hours)}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          commit();
        } else if (e.key === "Escape") {
          // not to close anything else listening for Escape - here it only restores the value
          e.stopPropagation();
          setDraft(null);
        }
      }}
      data-testid="input-renewal-hours"
    />
  );
}

export default function SettingsModal({ data, onClose }: { data: AntigravityData; onClose: () => void }) {
  const { settings, saveRenewalHours, saveModels } = data;
  const [newModelName, setNewModelName] = useState("");
  const { pending, withPending } = usePending();
  const removeConfirm = usePopconfirm("remove-model");

  function addModel() {
    const trimmed = newModelName.trim();
    if (trimmed && !settings.models.includes(trimmed)) {
      withPending("models", () => saveModels([...settings.models, trimmed]));
    }
    setNewModelName("");
  }

  function askToRemove(button: HTMLElement, model: string) {
    removeConfirm.ask(button, {
      question: (
        <p>
          Remove <strong>{model}</strong> from the table?
          <br />
          Its percentages stay in the database: adding the same name again brings them back.
        </p>
      ),
      yes: "Yes, remove",
      onYes: () => withPending("models", () => saveModels(settings.models.filter((m) => m !== model))),
    });
  }

  return (
    <Modal
      title="⚙ Configuration & Models"
      onClose={onClose}
      testId="modal-settings"
      closeTestId="button-close-settings"
      footer={
        <button
          type="button"
          className="cf-btn cf-btn-primary"
          onClick={onClose}
          data-testid="button-close-settings-footer"
        >
          Done
        </button>
      }
    >
      <div className="cf-settings-form">
        <div className="cf-form-group">
          <label htmlFor="renewalHoursInput">Default Renewal Interval (Hours)</label>
          <RenewalHoursInput hours={settings.renewalHours} onSave={saveRenewalHours} />
          <span className="cf-help-text">Default interval window used for tracking and simulation slider bounds.</span>
        </div>

        <div className="cf-form-group">
          <label htmlFor="newModelNameInput">Available Models</label>
          <div className="cf-models-list" data-testid="models-list-container">
            {settings.models.map((model) => (
              <span key={model} className="cf-model-tag" data-testid={`tag-model-${model}`}>
                {model}
                <button
                  type="button"
                  className="cf-btn-remove-tag"
                  onClick={(e) => askToRemove(e.currentTarget, model)}
                  disabled={pending["models"]}
                  aria-label={`Remove ${model}`}
                  data-testid={`button-remove-model-${model}`}
                >
                  &times;
                </button>
              </span>
            ))}
          </div>

          <div className="cf-add-model-row">
            <input
              id="newModelNameInput"
              type="text"
              placeholder="e.g. Gemini 3.8 Flash"
              value={newModelName}
              onChange={(e) => setNewModelName(e.target.value)}
              data-testid="input-new-model-name"
            />
            <button
              type="button"
              className="cf-btn cf-btn-secondary"
              onClick={addModel}
              disabled={pending["models"]}
              data-testid="button-add-model"
            >
              Add Model
            </button>
          </div>
        </div>
      </div>
      {removeConfirm.element}
    </Modal>
  );
}
