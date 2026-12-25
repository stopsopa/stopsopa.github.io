/**
 * Small question next to a button: "are you sure?" (popover-react-popconfirm skill).
 * One element serves many buttons (rows of a table, list of models): it is opened next to the clicked one.
 *
 *   const confirm = usePopconfirm("remove-model");
 *
 *   <button onClick={(e) => confirm.ask(e.currentTarget, { question: <p>Sure?</p>, yes: "Yes", onYes: remove })}>x</button>
 *   {confirm.element}
 *
 * Visibility is native (popover="auto") - click outside, Esc and "No" close it and mean "no".
 * data-testid: popconfirm-<name>, button-<name>-yes, button-<name>-no
 */
import React, { useRef, useState } from "react";
import "../../../lib/popover/popover.css";
import "./Popconfirm.css";

interface Question {
  question: React.ReactNode;
  yes: string;
  onYes: () => void;
}

export default function usePopconfirm(name: string) {
  const [current, setCurrent] = useState<Question | null>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const noRef = useRef<HTMLButtonElement>(null);

  function ask(button: HTMLElement, question: Question) {
    setCurrent(question);
    // any: "source" option (the anchor) is newer than typescript dom types
    const popover = popoverRef.current as any;
    if (popover) {
      // still open for another button: close it first, otherwise it stays next to the old one
      if (popover.matches(":popover-open")) {
        popover.hidePopover();
      }
      popover.showPopover({ source: button });
      // focus on the safe answer
      noRef.current?.focus();
    }
  }

  function close() {
    popoverRef.current?.hidePopover();
  }

  const element = (
    // spread: "popover" is not an attribute known to react 18
    <div
      ref={popoverRef}
      {...{ popover: "auto" }}
      data-popover
      className="top cf-popconfirm"
      data-testid={`popconfirm-${name}`}
    >
      {current?.question}
      <div className="cf-popconfirm-buttons">
        <button
          ref={noRef}
          type="button"
          className="cf-btn cf-btn-secondary cf-btn-sm"
          onClick={close}
          data-testid={`button-${name}-no`}
        >
          No
        </button>
        <button
          type="button"
          className="cf-btn cf-btn-danger cf-btn-sm"
          onClick={() => {
            close();
            current?.onYes();
          }}
          data-testid={`button-${name}-yes`}
        >
          {current?.yes}
        </button>
      </div>
    </div>
  );

  return { ask, element };
}
