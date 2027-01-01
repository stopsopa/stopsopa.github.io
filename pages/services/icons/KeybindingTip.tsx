/**
 * Shows on hover the keyboard shortcut of the button inside (key-span-tooltip-react skill).
 * The shortcut itself is handled by lib/keys/keys.ts (activate() in icons.entry.tsx), here is only its description.
 *
 *   <KeybindingTip shortcut="enter">
 *     <button data-keybinding="enter" onClick={save}>save</button>
 *   </KeybindingTip>
 *
 * The tooltip is bound to the <span>, not to the button, so the button can still have a popover of its own.
 */
import React, { useId } from "react";

import { detectPlatform, formatShortcutValue } from "../../../lib/keys/keys.ts";
import "../../../lib/popover/popover.css";
import "../../../lib/popover/popover.js";
import "./KeybindingTip.css";

type KeybindingTipProps = {
  /** the same value as data-keybinding of the button */
  shortcut: string;
  position?: string;
  children: React.ReactNode;
};

export default function KeybindingTip({ shortcut, position = "bottomright", children }: KeybindingTipProps) {
  const id = useId();

  // lowercase: react 18 doesn't know popoverTarget. "hide": a click of the button must not toggle the tooltip
  const target = { popovertarget: id, popovertargetaction: "hide" as const, "data-popover-hover": "" };

  return (
    <>
      <span className="icons_keybinding_wrap" {...target}>
        {children}
      </span>
      <span id={id} {...{ popover: "hint" as const }} data-popover className={`${position} icons_keybinding_tip`}>
        {formatShortcutValue(shortcut, detectPlatform())}
      </span>
    </>
  );
}
