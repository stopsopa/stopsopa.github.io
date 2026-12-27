/**
 * Antigravity tracker - modal setting percentage and time of renewal of one model of one account.
 * Render it only when open: initial values are taken on mount.
 */
import React, { useState } from "react";
import { HOUR_MS, getModelStatus } from "./antigravity.lib.ts";
import type { AntigravityData } from "./useAntigravityData.ts";
import Modal from "./Modal.tsx";
import usePending from "./usePending.ts";

interface QuotaModalProps {
  data: AntigravityData;
  encodedEmail: string;
  modelName: string;
  // email as it should be displayed (might be masked)
  emailLabel: string;
  onClose: () => void;
}

export default function QuotaModal({ data, encodedEmail, modelName, emailLabel, onClose }: QuotaModalProps) {
  const [initial] = useState(() => {
    // the same values as displayed in the row (100% when renewed or no data yet)
    const status = getModelStatus(data.accounts[encodedEmail] || {}, modelName, Date.now());
    const hours = status.isRenewed ? data.settings.renewalHours : Math.round((status.remainingMs / HOUR_MS) * 10) / 10;
    return { percent: String(status.percentage), hours: String(hours) };
  });

  // texts of the inputs, not numbers: a field can be empty while typing (number would be NaN there), parsed on save
  const [percent, setPercent] = useState(initial.percent);
  const [hoursUntilRenew, setHoursUntilRenew] = useState(initial.hours);
  // validation message shown after "Save Quota", removed on next change of any field
  const [error, setError] = useState<string | null>(null);
  const { pending, withPending } = usePending();

  async function save() {
    const percentNum = parseFloat(percent);
    const hoursNum = parseFloat(hoursUntilRenew);

    // nothing is guessed from invalid input (before: empty percent was saved as 0%, empty hours as "renewed now")
    if (isNaN(percentNum) || percentNum < 0 || percentNum > 100) {
      setError("Percentage has to be a number from 0 to 100.");
      return;
    }
    if (isNaN(hoursNum) || hoursNum < 0) {
      setError("Hours have to be a number, 0 or more.");
      return;
    }

    const saved = await data.saveQuota(encodedEmail, modelName, percentNum, hoursNum);
    if (saved) {
      onClose();
    }
  }

  return (
    <Modal
      title={`Set Quota: ${modelName} (${emailLabel})`}
      onClose={onClose}
      testId="modal-set-model-quota"
      closeTestId="button-close-quota-modal"
      footer={
        <>
          <button
            type="button"
            className="cf-btn cf-btn-secondary"
            onClick={onClose}
            data-testid="button-cancel-quota-modal"
          >
            Cancel
          </button>
          <button
            type="button"
            className="cf-btn cf-btn-primary"
            onClick={() => withPending("save", save)}
            disabled={pending["save"]}
            data-testid="button-save-quota-modal"
          >
            Save Quota
          </button>
        </>
      }
    >
      <div className="cf-form-group">
        <label htmlFor="modalModelPercentageInput">Model Available Percentage (0 - 100%)</label>
        <input
          id="modalModelPercentageInput"
          type="number"
          min="0"
          max="100"
          value={percent}
          onChange={(e) => {
            setPercent(e.target.value);
            setError(null);
          }}
          data-testid="input-modal-model-percent"
        />
        <span className="cf-help-text">
          Specify current remaining capacity for this model (e.g. 0% if exhausted, 40% if partially used).
        </span>
      </div>

      <div className="cf-form-group">
        <label htmlFor="modalHoursRenewInput">In how many hours will quota renew? (Float allowed)</label>
        <input
          id="modalHoursRenewInput"
          type="number"
          step="0.1"
          min="0"
          value={hoursUntilRenew}
          onChange={(e) => {
            setHoursUntilRenew(e.target.value);
            setError(null);
          }}
          data-testid="input-modal-hours-renew"
        />
        <span className="cf-help-text">
          Calculates future renewsAt timestamp by adding these hours to current time.
        </span>
        {parseFloat(hoursUntilRenew) === 0 ? (
          <span className="cf-help-text" data-testid="hint-modal-hours-zero">
            <strong>0h = renewed right away:</strong> the model will show 100%, the percentage above is ignored.
          </span>
        ) : null}
      </div>
      {error ? (
        <div className="cf-form-error" role="alert" data-testid="error-quota-modal">
          {error}
        </div>
      ) : null}
    </Modal>
  );
}
