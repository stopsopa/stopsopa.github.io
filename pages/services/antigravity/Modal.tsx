/**
 * Antigravity tracker - frame shared by all modals: backdrop, header with the close button, body, footer.
 * The only place to change when the modals move to native <dialog> (item C2 in IMPROVE.md).
 */
import React from "react";

interface ModalProps {
  title: React.ReactNode;
  onClose: () => void;
  footer: React.ReactNode;
  children: React.ReactNode;
  // data-testid of the whole modal and of its close button
  testId: string;
  closeTestId: string;
  // question on top of another modal: narrower and above it
  isConfirm?: boolean;
  // footer with one group of buttons on the left and one on the right
  isFooterSplit?: boolean;
}

export default function Modal({
  title,
  onClose,
  footer,
  children,
  testId,
  closeTestId,
  isConfirm,
  isFooterSplit,
}: ModalProps) {
  return (
    <div className={`cf-modal-backdrop${isConfirm ? " cf-modal-backdrop-top" : ""}`} data-testid={testId}>
      <div className={`cf-modal-dialog${isConfirm ? " cf-modal-dialog-narrow" : ""}`}>
        <div className="cf-modal-header">
          <h3>{title}</h3>
          <button
            type="button"
            className="cf-btn-close"
            onClick={onClose}
            aria-label="Close"
            data-testid={closeTestId}
          >
            &times;
          </button>
        </div>
        <div className={`cf-modal-body${isConfirm ? " cf-confirm-text" : ""}`}>{children}</div>
        <div className={`cf-modal-footer${isFooterSplit ? " cf-modal-footer-split" : ""}`}>{footer}</div>
      </div>
    </div>
  );
}
