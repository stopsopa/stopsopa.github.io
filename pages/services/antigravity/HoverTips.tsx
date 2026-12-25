/**
 * Antigravity tracker - tooltips (never the "title" attribute) and the hover card with the text of a note.
 *
 * One shared popover of each kind (<HoverTips />, rendered once by the page), shown / hidden / placed by
 * lib/popover/popover.js. The text is set when the pointer or focus enters - directly in the DOM, not through state:
 * state would render the whole table on every hover.
 *
 *   <button {...tipOf("explanation")}>label</button>
 *   <button {...noteCardOf(notes)}>icon</button>
 *
 * Don't use them on a disabled element: it gets no mouseenter, so an old text would be shown.
 */
import React from "react";
import "../../../lib/popover/popover.css";
import "../../../lib/popover/popover.js";
import "./HoverTips.css";

const TIP_ID = "cf-tip";
const NOTE_CARD_ID = "cf-note-card";

function hoverOf(id: string, text: string) {
  function setText() {
    const popover = document.getElementById(id);
    if (popover) {
      popover.textContent = text;
    }
  }

  return {
    popovertarget: id,
    popovertargetaction: "show" as const,
    "data-popover-hover": "",
    "aria-describedby": id,
    onMouseEnter: setText,
    onFocus: setText,
    onClickCapture: (e: React.MouseEvent) => {
      const popover = document.getElementById(id);
      if (popover?.matches(":popover-open")) {
        popover.hidePopover();
      }
      // natively a click on <button popovertarget> shows the popover: it would cover what the button has just opened
      if (e.currentTarget instanceof HTMLButtonElement) {
        e.preventDefault();
      }
    },
  };
}

export const tipOf = (text: string) => hoverOf(TIP_ID, text);
export const noteCardOf = (text: string) => hoverOf(NOTE_CARD_ID, text);

// empty here, the text is set by hoverOf()
export function HoverTips() {
  return (
    <>
      <span
        id={TIP_ID}
        {...{ popover: "hint" }}
        data-popover
        role="tooltip"
        className="bottom cf-tooltip"
        data-testid="tooltip"
      />
      <div
        id={NOTE_CARD_ID}
        {...{ popover: "hint" }}
        data-popover
        className="bottom-left cf-note-card"
        data-testid="note-card"
      />
    </>
  );
}
