/**
 * View "saved" of the debug panel of the macro (MacroDebug.jsx): list of macros kept in the library
 * (macroLibrary.jsx) with button "create" above it.
 *
 * The panel is narrow by design, so a row has only the title and one button with three dots on the right.
 * That button opens a small bright menu next to itself with the actions of the row:
 *   edit   - form with title and steps of the macro (MacroForm.jsx)
 *   debug  - loads the macro into the debugger (to play it, step through it or change its steps)
 *   clone  - form of a new macro prepopulated with this one
 *   delete - removes the macro, after confirmation next to the same button
 *
 * One menu and one confirmation for all rows (popover-react-dropdown-menu / popover-react-popconfirm skills):
 * native popovers placed by /lib/popover/popover.css next to the button which opened them, in the top layer,
 * closed by click outside or Esc - no state for open/closed, only the row they were opened for is kept.
 *
 * Usage:
 *   <MacroSaved
 *     library={library}                 // see macroLibrary.jsx
 *     onCreate={() => {}}
 *     onEdit={(record) => {}}           // record: { id, title, steps }
 *     onDebug={(record) => {}}
 *     onClone={(record) => {}}
 *     onDeleted={(id) => {}}            // after the macro was removed from the library
 *   />
 */
import React, { useEffect, useId, useRef, useState } from "react";

import "../../lib/popover/popover.css";

import "./MacroSaved.css";

/**
 * Icons of the actions in the menu of a row. Svg files of the project (list: ai.md, section "stopsopa-icon")
 * inlined, so they take the color of the text (currentColor).
 */
const icons = {
  // svg/fa7-solid-edit.svg - fa7-solid:edit
  edit: (
    <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 640 640">
      <path
        fill="currentColor"
        d="M535.6 85.7c-21.9-21.9-57.3-21.9-79.2 0L432 110.1l97.9 97.9l24.4-24.4c21.9-21.9 21.9-57.3 0-79.2zm-299.2 220c-6.1 6.1-10.8 13.6-13.5 21.9l-29.6 88.8c-2.9 8.6-.6 18.1 5.8 24.6s15.9 8.7 24.6 5.8l88.8-29.6c8.2-2.7 15.7-7.4 21.9-13.5L496 241.9L398.1 144zM160 128c-53 0-96 43-96 96v256c0 53 43 96 96 96h256c53 0 96-43 96-96v-96c0-17.7-14.3-32-32-32s-32 14.3-32 32v96c0 17.7-14.3 32-32 32H160c-17.7 0-32-14.3-32-32V224c0-17.7 14.3-32 32-32h96c17.7 0 32-14.3 32-32s-14.3-32-32-32z"
      />
    </svg>
  ),
  // no icon picked yet (stopsopa_icons skill: placeholder until the icon is chosen)
  debug: (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      data-icon-placeholder="debug"
    >
      <rect x="3" y="3" width="18" height="18" rx="3" strokeDasharray="3 3" />
      <path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .8-1 1.5v.2M12 16.5h.01" />
    </svg>
  ),
  // svg/coolicons-copy.svg - coolicons:copy
  clone: (
    <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">
      <path
        fill="none"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="2"
        d="M3 9a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Zm4-6h12a2 2 0 0 1 2 2v12"
      />
    </svg>
  ),
  // svg/gg-trash.svg - gg:trash
  delete: (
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
  ),
};

export default function MacroSaved({ library, onCreate, onEdit, onDebug, onClone, onDeleted }) {
  const [records, setRecords] = useState(null); // null - not loaded yet

  const [error, setError] = useState("");

  const [pending, setPending] = useState(null); // row the menu / confirmation was opened for

  const [deleting, setDeleting] = useState(false);

  const menuRef = useRef(null);

  const confirmRef = useRef(null);

  const sourceRef = useRef(null); // button with three dots which opened the menu, confirmation is placed next to it too

  const menuId = useId();

  const confirmId = useId();

  async function load() {
    try {
      const list = await library.list();

      setRecords(list);

      setError("");
    } catch (e) {
      setRecords([]);

      setError(`can't load saved macros: ${e.message}`);
    }
  }

  useEffect(() => {
    load();
  }, []);

  function openMenu(e, record) {
    const menu = menuRef.current;

    setPending(record);

    sourceRef.current = e.currentTarget;

    if (menu.matches(":popover-open")) {
      menu.hidePopover();
    }

    menu.showPopover({ source: e.currentTarget });
  }

  function act(fn) {
    menuRef.current.hidePopover();

    fn(pending);
  }

  function askDelete() {
    menuRef.current.hidePopover();

    confirmRef.current.showPopover({ source: sourceRef.current });
  }

  function closeConfirm() {
    confirmRef.current.hidePopover();
  }

  async function confirmDelete() {
    setDeleting(true);

    try {
      await library.remove(pending.id);

      onDeleted(pending.id);

      await load();
    } catch (e) {
      setError(`can't delete: ${e.message}`);
    }

    setDeleting(false);

    closeConfirm();
  }

  const loading = records === null;

  const list = records || [];

  return (
    <div className="macro_saved" data-testid="macro-saved-box">
      <div className="macro_saved_bar gcp-css gcp-small">
        <button type="button" onClick={onCreate} data-testid="macro-saved-create">
          create
        </button>
        <span className="macro_saved_count" data-testid="macro-saved-count">
          {loading ? "loading..." : `saved macros: ${list.length}`}
        </span>
      </div>
      {error && (
        <div className="macro_saved_error" data-testid="macro-saved-error">
          {error}
        </div>
      )}
      <div className="macro_saved_list">
        {list.map((record) => (
          <div key={record.id} className="macro_saved_row" data-testid="macro-saved-row">
            <span className="macro_saved_title" data-testid="macro-saved-title">
              {record.title}
            </span>
            <span className="macro_saved_steps">{record.steps.length} steps</span>
            <button
              type="button"
              className="macro_saved_menu_button"
              aria-label={`actions of ${record.title}`}
              onClick={(e) => openMenu(e, record)}
              data-testid="macro-saved-menu-button"
            >
              <span className="macro_saved_dots"></span>
            </button>
          </div>
        ))}
        {!loading && list.length === 0 && <div className="macro_saved_empty">nothing saved yet</div>}
      </div>

      {/* actions of a row - bright menu next to the button with three dots, one for all rows */}
      <ul
        ref={menuRef}
        id={menuId}
        popover="auto"
        data-popover
        className="bottom-right macro_saved_menu"
        data-testid="macro-saved-menu"
      >
        <li>
          <button type="button" onClick={() => act(onEdit)} data-testid="macro-saved-edit">
            {icons.edit}
            edit
          </button>
        </li>
        <li>
          <button type="button" onClick={() => act(onDebug)} data-testid="macro-saved-debug">
            {icons.debug}
            debug
          </button>
        </li>
        <li>
          <button type="button" onClick={() => act(onClone)} data-testid="macro-saved-clone">
            {icons.clone}
            clone
          </button>
        </li>
        <li>
          <button type="button" onClick={askDelete} data-testid="macro-saved-delete">
            {icons.delete}
            delete
          </button>
        </li>
      </ul>

      {/* confirmation of delete - next to the same button, click outside and Esc mean "no" */}
      <div
        ref={confirmRef}
        id={confirmId}
        popover="auto"
        data-popover
        className="left macro_saved_confirm gcp-css gcp-small"
        data-testid="macro-saved-delete-confirm"
      >
        <p>
          Delete macro <b>{pending ? pending.title : ""}</b>?
        </p>
        <div className="macro_saved_confirm_buttons">
          <button
            type="button"
            className="secondary"
            onClick={closeConfirm}
            disabled={deleting}
            data-testid="macro-saved-delete-no"
          >
            no
          </button>
          <button
            type="button"
            className="gcp-error"
            onClick={confirmDelete}
            disabled={deleting}
            data-testid="macro-saved-delete-yes"
          >
            {deleting ? "deleting..." : "yes, delete"}
          </button>
        </div>
      </div>
    </div>
  );
}
