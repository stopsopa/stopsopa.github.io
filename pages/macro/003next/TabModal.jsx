/**
 * Modal with the form of one tab of the editor (003next): label of the tab, used to create a new tab
 * and to edit (rename / delete) an existing one.
 *
 * Why: replaces the old hand made popup (pages/macro/Modal.jsx) with the modal used across the project
 * (popover-react-modal-dialog skill: /lib/popover/PopoverModal.tsx - top layer, backdrop, Esc, focus kept inside),
 * with the field and buttons in gcp-css (/css/gcp-css.css has to be linked in the html of the page).
 *
 * The modal stays mounted while closed (requirement of PopoverModal), so render it always and drive it with "open".
 * "delete" (button with the trash icon and the label) is confirmed in a popconfirm next to the button (popover-react-popconfirm skill).
 *
 * Usage:
 *   <TabModal
 *     open={createModal}
 *     heading="Create tab"
 *     submitLabel="create"
 *     label={label}                       // controlled value of the field
 *     onLabelChange={setLabel}
 *     onSubmit={() => {}}                 // called only when the label is not empty
 *     onClose={() => {}}                  // Esc, x, cancel
 *     onDelete={() => {}}                 // optional: shows button "delete", called after confirmation
 *     testid="tab-create"                 // prefix of data-testid of the elements
 *   />
 */
import React, { useEffect, useId, useRef, useState } from "react";

import { Modal } from "../../../lib/popover/PopoverModal.tsx";

import "../../../lib/popover/popover.css";

import "./TabModal.css";

export default function TabModal({
  open,
  heading,
  submitLabel,
  label,
  onLabelChange,
  onSubmit,
  onClose,
  onDelete,
  testid,
}) {
  const [error, setError] = useState(false); // empty label was submitted

  const inputRef = useRef(null);

  const confirmRef = useRef(null);

  const inputId = useId();

  const confirmId = useId();

  useEffect(() => {
    if (open) {
      setError(false);
    }
  }, [open]);

  function submit(e) {
    if (e) {
      e.preventDefault();
    }

    if (label.trim().length > 0) {
      onSubmit();
    } else {
      setError(true);

      inputRef.current.focus();
    }
  }

  function askDelete(e) {
    confirmRef.current.showPopover({ source: e.currentTarget });
  }

  function closeConfirm() {
    confirmRef.current.hidePopover();
  }

  function confirmDelete() {
    closeConfirm();

    onDelete();
  }

  const withDelete = typeof onDelete === "function";

  return (
    <Modal
      open={open}
      onClose={onClose}
      onToggle={(isOpen) => {
        if (isOpen && inputRef.current) {
          // the modal stays mounted, so autoFocus would work only once
          inputRef.current.focus();

          inputRef.current.select();
        }
      }}
      header={heading}
      width="420px"
      // "class", not "className": Modal renders custom element <popover-modal> and passes this prop to it,
      // and React 18 writes className of a custom element as attribute "classname" (fixed in React 19)
      class="gcp-css tab_modal"
      buttons={withDelete ? "between" : "right"}
      data-testid={`${testid}-modal`}
      footer={
        <>
          {withDelete && (
            <button
              type="button"
              className="secondary gcp-error tab_modal_delete"
              onClick={askDelete}
              data-testid={`${testid}-delete`}
            >
              {/* svg/gg-trash.svg - gg:trash (list of icons of the project: ai.md), inlined to follow the color of the text */}
              <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">
                <g fill="currentColor">
                  <path
                    fillRule="evenodd"
                    d="M17 5V4a2 2 0 0 0-2-2H9a2 2 0 0 0-2 2v1H4a1 1 0 0 0 0 2h1v11a3 3 0 0 0 3 3h8a3 3 0 0 0 3-3V7h1a1 1 0 1 0 0-2zm-2-1H9v1h6zm2 3H7v11a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1z"
                    clipRule="evenodd"
                  />
                  <path d="M9 9h2v8H9zm4 0h2v8h-2z" />
                </g>
              </svg>
              delete
            </button>
          )}
          <span className="tab_modal_buttons">
            <button type="button" className="secondary" onClick={onClose} data-testid={`${testid}-cancel`}>
              cancel
            </button>
            <button type="button" onClick={submit} data-testid={`${testid}-submit`}>
              {submitLabel}
            </button>
          </span>
        </>
      }
    >
      <form onSubmit={submit} noValidate>
        <div className="input-wrapper" data-error={error ? "" : undefined}>
          <input
            ref={inputRef}
            type="text"
            id={inputId}
            placeholder=" "
            value={label}
            onChange={(e) => {
              onLabelChange(e.target.value);

              setError(false);
            }}
            aria-invalid={error ? "true" : undefined}
            data-testid={`${testid}-label`}
          />
          <label htmlFor={inputId}>Label of the tab *</label>
          <div className="error" data-testid={`${testid}-label-error`}>
            label is required
          </div>
        </div>
      </form>

      {/* confirmation of delete - next to the button "delete", click outside and Esc mean "no" */}
      {withDelete && (
        <div
          ref={confirmRef}
          id={confirmId}
          popover="auto"
          data-popover
          className="top-left tab_modal_confirm gcp-css gcp-small"
          data-testid={`${testid}-delete-confirm`}
        >
          <p>Remove this tab with its content?</p>
          <div className="tab_modal_confirm_buttons">
            <button type="button" className="secondary" onClick={closeConfirm} data-testid={`${testid}-delete-no`}>
              no
            </button>
            <button
              type="button"
              className="gcp-error tab_modal_confirm_yes"
              onClick={confirmDelete}
              data-testid={`${testid}-delete-yes`}
            >
              yes, delete
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}
