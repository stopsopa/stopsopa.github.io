/**
 * Antigravity tracker - modal editing an account: email, disabled state, deletion.
 * Deletion has two stages: only a disabled account can be deleted, both steps ask for confirmation.
 * Render it only when open: initial values are taken on mount.
 */
import React, { useState } from "react";
import { decodeEmailKey } from "./antigravity.lib.ts";
import type { AntigravityData } from "./useAntigravityData.ts";
import { tipOf } from "./HoverTips.tsx";
import Modal from "./Modal.tsx";
import usePending from "./usePending.ts";

interface EditAccountModalProps {
  data: AntigravityData;
  encodedEmail: string;
  // email as it should be displayed (might be masked)
  emailLabel: string;
  onClose: () => void;
}

export default function EditAccountModal({ data, encodedEmail, emailLabel, onClose }: EditAccountModalProps) {
  const [email, setEmail] = useState(decodeEmailKey(encodedEmail));
  const [disabled, setDisabled] = useState(Boolean(data.accounts[encodedEmail]?.disabled));
  const [error, setError] = useState<string | null>(null);
  // confirmation dialog for two-stage disabling & deletion
  const [confirm, setConfirm] = useState<"disable" | "delete" | null>(null);
  const { pending, withPending } = usePending();

  async function save() {
    const trimmed = email.trim();
    if (trimmed) {
      const result = await data.editAccount(encodedEmail, trimmed, disabled);
      if (result === "saved") {
        onClose();
      } else if (result === "exists") {
        setError("Another account with this email already exists - nothing was changed.");
      }
    }
  }

  async function handleConfirmed() {
    if (confirm === "delete") {
      const deleted = await data.deleteAccount(encodedEmail);
      setConfirm(null);
      if (deleted) {
        onClose();
      }
    } else {
      const saved = await data.disableAccount(encodedEmail);
      setConfirm(null);
      if (saved) {
        setDisabled(true);
      }
    }
  }

  return (
    <>
      <Modal
        title={`Edit Account: ${emailLabel}`}
        onClose={onClose}
        testId="modal-edit-account"
        closeTestId="button-close-edit-modal"
        isFooterSplit
        footer={
          <>
            <div>
              {disabled ? (
                <button
                  type="button"
                  className="cf-btn cf-btn-danger"
                  onClick={() => setConfirm("delete")}
                  {...tipOf("Permanently remove account")}
                  data-testid="button-delete-from-modal"
                >
                  Delete Account
                </button>
              ) : (
                <button
                  type="button"
                  className="cf-btn cf-btn-warning"
                  onClick={() => setConfirm("disable")}
                  {...tipOf("Disable this account")}
                  data-testid="button-disable-from-modal"
                >
                  Disable Account
                </button>
              )}
            </div>

            <div className="cf-modal-footer-group">
              <button
                type="button"
                className="cf-btn cf-btn-secondary"
                onClick={onClose}
                data-testid="button-cancel-edit-modal"
              >
                Cancel
              </button>
              <button
                type="button"
                className="cf-btn cf-btn-primary"
                onClick={() => withPending("save", save)}
                disabled={pending["save"]}
                data-testid="button-save-edit-modal"
              >
                Save Changes
              </button>
            </div>
          </>
        }
      >
        <div className="cf-form-group">
          <label htmlFor="editEmailInput">Email Address</label>
          <input
            id="editEmailInput"
            type="email"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              setError(null);
            }}
            required
            data-testid="input-edit-account-email"
          />
          <span className="cf-help-text">
            Renaming the email address will transfer usage and percentages to the new key.
          </span>
          {error ? (
            <div className="cf-form-error" role="alert" data-testid="error-edit-account">
              {error}
            </div>
          ) : null}
        </div>

        <div className="gcp-css checkbox-wrapper cf-disable-group">
          <input
            id="accountDisabledInput"
            type="checkbox"
            checked={disabled}
            onChange={(e) => setDisabled(e.target.checked)}
            aria-describedby="accountDisabledInput-helper"
            data-testid="checkbox-edit-account-disabled"
          />
          <label htmlFor="accountDisabledInput">Mark account as disabled</label>
          <div className="helper-text" id="accountDisabledInput-helper">
            Disabled accounts are hidden from view unless "Show disabled accounts" is checked.
          </div>
        </div>

        {/* Two-stage explanation notice */}
        <div className="cf-two-stage-notice" data-testid="notice-two-stage-process">
          <strong>Two-Stage Deletion Process:</strong>
          <br />
          1. Active accounts must first be marked as <em>Disabled</em>.
          <br />
          2. Permanent <em>Delete</em> is available only after an account has been disabled.
        </div>
      </Modal>

      {/* Confirmation Modal for Two-Stage Disabling & Deletion */}
      {confirm ? (
        <Modal
          title={confirm === "delete" ? "Confirm Permanent Deletion" : "Confirm Account Disabling"}
          onClose={() => setConfirm(null)}
          testId="modal-confirm-action"
          closeTestId="button-close-confirm-modal"
          isConfirm
          footer={
            <>
              <button
                type="button"
                className="cf-btn cf-btn-secondary"
                onClick={() => setConfirm(null)}
                data-testid="button-cancel-confirm"
              >
                Cancel
              </button>
              <button
                type="button"
                className={confirm === "delete" ? "cf-btn cf-btn-danger" : "cf-btn cf-btn-primary"}
                disabled={pending["confirm"]}
                onClick={() => withPending("confirm", handleConfirmed)}
                data-testid="button-confirm-action"
              >
                {confirm === "delete" ? "Yes, Permanently Delete" : "Yes, Disable Account"}
              </button>
            </>
          }
        >
          {confirm === "delete" ? (
            <p>
              Are you sure you want to permanently delete account <strong>{emailLabel}</strong>? This operation cannot be
              undone.
            </p>
          ) : (
            <p>
              Are you sure you want to disable account <strong>{emailLabel}</strong>? It will be hidden from the default
              view until you enable "Show disabled accounts".
            </p>
          )}
        </Modal>
      ) : null}
    </>
  );
}
