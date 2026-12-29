/**
 * Address bar of the installed app "Icons": [←][→] [ address ............ ][reload][clone][copy], fixed at the top.
 *
 * Why: installed as an app (PWA, display "standalone") the page runs in a window without the address bar of the
 * browser: the url can't be seen, copied, corrected or reloaded. This component simulates that bar.
 * It is rendered only in the installed app (icons.entry.tsx, isPwa()) - a regular browser tab has the real one.
 * The idea and the behaviour come from URL_BAR.md of AgentsMD Studio, adapted to a static page:
 * the bar shows the real url (it is a working link already) and addresses are resolved in ./urlBarAddress.ts (no server).
 *
 * Behaviour:
 *   - follows every navigation: history.pushState / replaceState (wrapped below), popstate, hashchange
 *   - first click selects the whole address, next click places the cursor, a drag keeps its own selection
 *   - CMD + L (CTRL + L): focus + select all
 *   - typing stops following the page until the input is left. Esc or leaving: back to the address of the page
 *   - Enter: goes to the typed address (the same as the current one: reload). Not understood: red input and
 *     the reason in a red tooltip under it for 8 s, nothing is loaded
 *   - clone: opens the address of the page in another window of the app. No "noopener" on purpose: Chrome could
 *     treat such a link as a launch of the app and reuse this window ("launch_handler" of manifest.webmanifest)
 *   - back / forward: history of the window, disabled when there is nowhere to go (Navigation API)
 *   - reload: location.reload(). Copy: what the input shows goes to the clipboard, tooltip "copied" for 1.2 s
 *
 * Tooltips: native popover="hint" + lib/popover/popover.css (anchor = "source" of showPopover()). No "title".
 */
import React, { useEffect, useId, useRef, useState } from "react";

import { pageOf, pageOfAddress } from "./urlBarAddress";

import "./UrlBar.css";

/** "scope" of manifest.webmanifest: links outside of it leave the window of the installed app */
const SCOPE = "/pages/services/icons/";

const CHANGE = "icons_urlbar_change";

// The browser has no event for pushState() / replaceState(), and that is how the page changes its url.
// Wrapped once, when the module is loaded.
for (const method of ["pushState", "replaceState"] as const) {
  const original = window.history[method];

  window.history[method] = function (this: History, ...args: Parameters<History["pushState"]>) {
    original.apply(this, args);

    window.dispatchEvent(new Event(CHANGE));
  };
}

/** Navigation API of Chromium (not in the DOM types of the project). Missing: both buttons stay enabled */
const navigation = (window as any).navigation as
  | (EventTarget & { canGoBack: boolean; canGoForward: boolean })
  | undefined;

// Icons of the bar: the same ones as in the original bar (AgentsMD Studio, electron/ui/Icons.tsx).
// Inlined to follow the color of the button. Not from Iconify, so not on the list of ai.md.
const svgProps = {
  xmlns: "http://www.w3.org/2000/svg",
  width: 16,
  height: 16,
  viewBox: "0 0 24 24",
  "aria-hidden": true,
  fill: "none",
  stroke: "currentColor",
  strokeLinecap: "round",
  strokeLinejoin: "round",
} as const;

// plain arrows drawn by hand
const ArrowLeftIcon = () => (
  <svg {...svgProps} strokeWidth="2.5">
    <path d="M20 12H5m6-7l-7 7l7 7" />
  </svg>
);

const ArrowRightIcon = () => (
  <svg {...svgProps} strokeWidth="2.5">
    <path d="M4 12h15m-6-7l7 7l-7 7" />
  </svg>
);

// arrow going round
const ReloadIcon = () => (
  <svg {...svgProps} strokeWidth="2">
    <polyline points="23 4 23 10 17 10"></polyline>
    <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"></path>
  </svg>
);

// placeholder until the icon of "clone window" is picked
const CloneIcon = () => (
  <svg {...svgProps} strokeWidth="2" data-icon-placeholder="new window">
    <rect x="3" y="3" width="18" height="18" rx="3" strokeDasharray="3 3" />
    <path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .8-1 1.5v.2M12 16.5h.01" />
  </svg>
);

// two sheets
const CopyIcon = () => (
  <svg {...svgProps} strokeWidth="2">
    <rect x="9" y="9" width="12" height="12" rx="2"></rect>
    <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
  </svg>
);

export default function UrlBar() {
  // null: not edited, the input shows the address of the page. String: being edited
  const [text, setText] = useState<string | null>(null);
  const [, setTick] = useState(0);
  const [failure, setFailure] = useState("");
  const [copyTip, setCopyTip] = useState("");

  const inputEl = useRef<HTMLInputElement>(null);
  const copyEl = useRef<HTMLButtonElement>(null);
  const failureTipEl = useRef<HTMLSpanElement>(null);
  const copyTipEl = useRef<HTMLSpanElement>(null);
  const wasFocused = useRef(false);
  const timers = useRef({
    failure: null as ReturnType<typeof setTimeout> | null,
    copy: null as ReturnType<typeof setTimeout> | null,
  }).current;

  const failureTipId = useId();
  const copyTipId = useId();

  // never stored: always built from window.location, events only trigger a render
  const link = window.location.href;
  const value = text ?? link;

  useEffect(() => {
    const render = () => setTick((tick) => tick + 1);

    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "l") {
        e.preventDefault();
        inputEl.current?.focus();
        inputEl.current?.select();
      }
    };

    window.addEventListener(CHANGE, render);
    window.addEventListener("popstate", render);
    window.addEventListener("hashchange", render);
    window.addEventListener("keydown", onKey);
    navigation?.addEventListener("currententrychange", render);

    return () => {
      window.removeEventListener(CHANGE, render);
      window.removeEventListener("popstate", render);
      window.removeEventListener("hashchange", render);
      window.removeEventListener("keydown", onKey);
      navigation?.removeEventListener("currententrychange", render);
    };
  }, []);

  function show(tip: HTMLElement | null, source: HTMLElement | null) {
    if (tip) {
      tip.hidePopover();
      // @ts-ignore - "source" (the element the popover is positioned to) is newer than the types of the project
      tip.showPopover({ source });
    }
  }

  function clearFailure() {
    if (timers.failure) {
      clearTimeout(timers.failure);
      timers.failure = null;
    }
    failureTipEl.current?.hidePopover();
    setFailure("");
  }

  function go() {
    let page: string;

    try {
      page = pageOfAddress(value, { href: window.location.href, scope: SCOPE });
    } catch (error) {
      clearFailure();
      setFailure((error as Error).message);
      show(failureTipEl.current, inputEl.current);
      timers.failure = setTimeout(clearFailure, 8000);
      return;
    }

    if (page === pageOf(window.location)) {
      window.location.reload();
    } else {
      // only the hash differs: no load, just "hashchange"
      window.location.assign(page);
      inputEl.current?.blur();
    }
  }

  async function copy() {
    let tip = "copied";

    try {
      await navigator.clipboard.writeText(value);
    } catch (error) {
      tip = `not copied: ${(error as Error).message}`;
    }

    if (timers.copy) {
      clearTimeout(timers.copy);
    }
    setCopyTip(tip);
    show(copyTipEl.current, copyEl.current);
    timers.copy = setTimeout(() => copyTipEl.current?.hidePopover(), 1200);
  }

  return (
    <div className="icons_urlbar" data-testid="urlbar">
      <div className="icons_urlbar_history">
        <button
          type="button"
          disabled={navigation ? !navigation.canGoBack : false}
          onClick={() => window.history.back()}
          aria-label="back"
          data-testid="urlbar-back"
        >
          <ArrowLeftIcon />
        </button>
        <button
          type="button"
          disabled={navigation ? !navigation.canGoForward : false}
          onClick={() => window.history.forward()}
          aria-label="forward"
          data-testid="urlbar-forward"
        >
          <ArrowRightIcon />
        </button>
      </div>
      <input
        ref={inputEl}
        type="text"
        className={failure ? "icons_urlbar_invalid" : undefined}
        value={value}
        spellCheck={false}
        autoComplete="off"
        aria-label="address"
        aria-invalid={failure ? "true" : undefined}
        aria-describedby={failure ? failureTipId : undefined}
        onFocus={() => setText(link)}
        onChange={(e) => {
          setText(e.target.value);
          if (failure) {
            clearFailure();
          }
        }}
        onBlur={() => {
          setText(null);
          clearFailure();
        }}
        // mousedown comes before the focus, so it still knows whether the input had it
        onMouseDown={(e) => {
          wasFocused.current = document.activeElement === e.currentTarget;
        }}
        // click comes after the browser placed the cursor: first click without a drag selects everything
        onClick={(e) => {
          const el = e.currentTarget;

          if (!wasFocused.current && el.selectionStart === el.selectionEnd) {
            el.select();
          }
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            go();
          }
          if (e.key === "Escape") {
            e.currentTarget.blur();
          }
        }}
        data-testid="urlbar-input"
      />
      <button
        type="button"
        className="icons_urlbar_reload"
        onClick={() => window.location.reload()}
        aria-label="reload this page"
        data-testid="urlbar-reload"
      >
        <ReloadIcon />
      </button>
      <button
        type="button"
        className="icons_urlbar_clone"
        onClick={() => window.open(link, "_blank")}
        aria-label="open this page in a new window"
        data-testid="urlbar-clone"
      >
        <CloneIcon />
      </button>
      <button
        ref={copyEl}
        type="button"
        className="icons_urlbar_copy"
        onClick={copy}
        aria-label="copy the address"
        data-testid="urlbar-copy"
      >
        <CopyIcon />
      </button>

      <span
        id={failureTipId}
        ref={failureTipEl}
        // @ts-ignore - "hint" is newer than the types of the project
        popover="hint"
        data-popover
        className="bottom-left icons_urlbar_tip icons_urlbar_tip_error"
        role="alert"
        data-testid="urlbar-error"
      >
        {failure}
      </span>
      <span
        id={copyTipId}
        ref={copyTipEl}
        // @ts-ignore - "hint" is newer than the types of the project
        popover="hint"
        data-popover
        className="bottom-right icons_urlbar_tip"
        role="status"
        data-testid="urlbar-copy-tip"
      >
        {copyTip}
      </span>
    </div>
  );
}
