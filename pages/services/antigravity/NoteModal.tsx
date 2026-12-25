/**
 * Antigravity tracker - modal editing the note of an account.
 * Render it only when open: the text is taken on mount.
 */
import React, { useState } from "react";
import type { AntigravityData } from "./useAntigravityData.ts";
import { tipOf } from "./HoverTips.tsx";
import Modal from "./Modal.tsx";
import usePending from "./usePending.ts";

interface NoteModalProps {
  data: AntigravityData;
  encodedEmail: string;
  // email as it should be displayed (might be masked)
  emailLabel: string;
  onClose: () => void;
}

export default function NoteModal({ data, encodedEmail, emailLabel, onClose }: NoteModalProps) {
  const [note, setNote] = useState(data.accounts[encodedEmail]?.notes || "");
  const { pending, withPending } = usePending();

  async function save() {
    const saved = await data.saveNote(encodedEmail, note);
    if (saved) {
      onClose();
    }
  }

  return (
    <Modal
      title={`Account Note: ${emailLabel}`}
      onClose={onClose}
      testId="modal-edit-note"
      closeTestId="button-close-note-modal"
      footer={
        <>
          <button
            type="button"
            className="cf-btn cf-btn-secondary"
            onClick={() => setNote("")}
            {...tipOf("Clear note text")}
            data-testid="button-clear-note-modal"
          >
            Clear
          </button>
          <button
            type="button"
            className="cf-btn cf-btn-secondary"
            onClick={onClose}
            data-testid="button-cancel-note-modal"
          >
            Cancel
          </button>
          <button
            type="button"
            className="cf-btn cf-btn-primary"
            onClick={() => withPending("save", save)}
            disabled={pending["save"]}
            data-testid="button-save-note-modal"
          >
            Save Note
          </button>
        </>
      }
    >
      <div className="cf-form-group">
        <label htmlFor="editNoteTextarea">Note</label>
        <textarea
          id="editNoteTextarea"
          rows={5}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Enter any notes, credentials reminder, or usage details..."
          className="cf-note-textarea"
          data-testid="textarea-account-note"
        />
        <span className="cf-help-text">When note is not empty, a 📝 icon will appear in the table column.</span>
      </div>
    </Modal>
  );
}
