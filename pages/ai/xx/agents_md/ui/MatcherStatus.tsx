/**
 * Badge: is the matcher process running in the background right now (see UI.md "Status of the matcher process").
 *
 * No polling. Every response of an endpoint which talks to matcher carries "left_sec" (seconds to the idle stop
 * of the process, ../express/ENDPOINTS.md), api.ts passes it here (onLeftSec):
 *   - the last "left_sec" restarts the countdown ("running, stops in 4 min 12 sec"), counted down every second
 *   - countdown reached 0 -> "stopped". The next request of any tab starts the process and the countdown again.
 * GET /agents_md/matcher/status is NOT asked when the page is opened: until the first response with "left_sec"
 * the badge shows "matcher: ...". It is asked only when the modal is opened (binary + socket for the command).
 * Not seen here: requests made by somebody else (other tab of the browser, request.sh) - they prolong the life
 * of the process, the badge can show "stopped" too early then.
 *
 * Click on the badge opens a modal (/lib/popover/PopoverModal.tsx, "popover-react-modal-dialog" skill) with a command for the
 * terminal to watch the process: watch ... ps aux | grep ...
 *
 * Next to the badge, only while running: button "stop" - POST /agents_md/matcher/stop, the process ends now
 * (exit 1). The next request of any tab starts it again.
 *
 * Where it is rendered: not in the place of the component but in <header> at the very top of the page, on the right
 * of the pipeline badge (portal, see "header" below). Only the modal stays in the tree of the component.
 *
 *   <MatcherStatus />
 */
import React, { useEffect, useState } from "react";

import { createPortal } from "react-dom";

import { Modal } from "../../../../../lib/popover/PopoverModal.tsx";

import { onLeftSec } from "./api.ts";

import "./MatcherStatus.css";

type Status = {
  running: boolean;
  socket: string;
  binary: string;
  // label the process is started with ("matcher --flag matcher85884"): what the command of the modal greps for
  flag: string;
  keep_alive_sec: number;
  left_sec: number | null;
  pid: number | null;
};

/**
 * Seconds in human readable form, two biggest units:
 *   human(12)   -> "12 sec"
 *   human(252)  -> "4 min 12 sec"
 *   human(3725) -> "1 h 2 min"
 */
function human(sec: number): string {
  const s = Math.max(0, Math.round(sec));

  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);

  if (h > 0) {
    return `${h} h ${m} min`;
  }

  if (m > 0) {
    return `${m} min ${s % 60} sec`;
  }

  return `${s} sec`;
}

/**
 * Command which shows every second if the process is there.
 * The process is found by its label ("matcher --flag matcher85884", "flag" of /matcher/status), not by the path
 * of the binary. First character of the label in [] - so grep doesn't find its own process.
 * ps prints memory (rss) in KB, awk turns it into MB. etime = how long the process lives.
 *   matcher85884 ->
 *     watch -n 1 "ps -axo pid,rss,etime,command | grep '[m]atcher85884' | awk '{printf \"pid %s   mem %.1f MB   up %s   %s\n\", \$1, \$2/1024, \$3, \$4}'"
 *   prints:
 *     pid 48606   mem 3.2 MB   up 00:12   /abs/matcher
 */
function watchCommand(flag: string): string {
  const pattern = `[${flag[0]}]${flag.slice(1)}`;

  const awk = `{printf \\"pid %s   mem %.1f MB   up %s   %s\\n\\", \\$1, \\$2/1024, \\$3, \\$4}`;

  return `watch -n 1 "ps -axo pid,rss,etime,command | grep '${pattern}' | awk '${awk}'"`;
}

export default function MatcherStatus() {
  const [status, setStatus] = useState<Status | null>(null);

  const [error, setError] = useState<string | null>(null);

  // moment (ms) the process is going to stop, null when not running / unknown
  const [stopAt, setStopAt] = useState<number | null>(null);

  // only to rerender every second while the countdown is visible
  const [now, setNow] = useState(Date.now());

  const [open, setOpen] = useState(false);

  const [copied, setCopied] = useState(false);

  /**
   * Only when the modal is opened (not on page load): static data for the modal (binary, socket).
   * The countdown follows "left_sec" of the responses of the tabs, this one sets it only when none came yet.
   */
  async function check() {
    try {
      const res = await fetch("/agents_md/matcher/status");

      const json = await res.json();

      if (res.ok) {
        setStatus(json);
        // a response of a tab might have come first - it is newer
        setStopAt((current) =>
          current === null && typeof json.left_sec === "number" ? Date.now() + json.left_sec * 1000 : current
        );
        setError(null);
      } else {
        setError(json?.error ?? `status ${res.status}`);
      }
    } catch (e) {
      setError(String(e));
    }
  }

  useEffect(() => {
    // every response of matcher (any tab) restarts the countdown with its "left_sec"
    const off = onLeftSec((left_sec) => {
      setStopAt(Date.now() + left_sec * 1000);
      setError(null);
    });

    const tick = setInterval(() => setNow(Date.now()), 1000);

    return () => {
      off();

      clearInterval(tick);
    };
  }, []);

  /**
   * Where the badge + "stop" are rendered: <header> at the very top of the page, on the right of the pipeline badge
   * (React portal). That header is created by js/github.js (buildHeader()) after this bundle has started, so it is
   * looked for when github.js says everything is ready (window.allLoaded, AGENTS.md "Page hooks").
   *   undefined - not ready yet, null - the page has no header (body[nohead]): rendered in place, as before
   */
  const [header, setHeader] = useState<Element | null | undefined>(undefined);

  useEffect(() => {
    const w = window as any;

    w.allLoaded = w.allLoaded || [];

    w.allLoaded.push(() => setHeader(document.querySelector("body > header")));
  }, []);

  // running = countdown of the last "left_sec" didn't reach 0 yet
  const running = stopAt !== null && now < stopAt;

  let state = "unknown";
  let label = "matcher: ...";
  let title = "";

  if (error !== null) {
    state = "error";
    label = "matcher: status unknown";
    title = error;
  } else if (running) {
    state = "running";
    label = `matcher: running, stops in ${human((stopAt - now) / 1000)}`;

    if (status) {
      title = `process listens on ${status.socket}, it stops ${human(
        status.keep_alive_sec
      )} after the last request (AGENTS_MD_MATCHER_KEEP_ALIVE_SEC)`;
    }
  } else if (status || stopAt !== null) {
    // stopAt !== null: a countdown was seen and it reached 0 (or "stop" was pressed)
    state = "stopped";
    label = "matcher: stopped";

    if (status) {
      title = `nobody listens on ${status.socket}, the next request starts the process (it then lives ${human(
        status.keep_alive_sec
      )} after the last request)`;
    }
  }

  const command = status ? watchCommand(status.flag) : "";

  // "stop" button: the countdown is dropped, so the badge turns to "stopped" at once
  async function stop() {
    try {
      const res = await fetch("/agents_md/matcher/stop", { method: "POST" });

      const json = await res.json();

      if (res.ok) {
        setStatus((current) => current && { ...current, running: false, left_sec: null, pid: null });
        // 0, not null: null means "nothing known yet" (badge "matcher: ...")
        setStopAt(0);
        setError(null);
      } else {
        setError(json?.error ?? `status ${res.status}`);
      }
    } catch (e) {
      setError(String(e));
    }
  }

  async function copy() {
    await navigator.clipboard.writeText(command);

    setCopied(true);

    setTimeout(() => setCopied(false), 1500);
  }

  // the badge + "stop": rendered into <header> of the page (see the effect with setHeader), not where this component is
  const bar = (
      <div className="agents_md_matcher_bar no-gcp-css">
        <button
          type="button"
          className={`agents_md_matcher_status ${state}`}
          aria-label={title}
          onClick={() => {
            setOpen(true);

            // binary + socket for the command of the modal
            check();
          }}
          data-testid="agents-md-matcher-status"
        >
          <span className="dot" />
          {label}
        </button>

        {state === "running" && (
          <button
            type="button"
            className="stop"
            aria-label="stop the matcher process now (the next request starts it again)"
            onClick={stop}
            data-testid="agents-md-matcher-stop"
          >
            stop
          </button>
        )}
      </div>
  );

  return (
    <>
      {/* undefined: header not known yet - nothing. null: page without header - in place. Otherwise: in the header */}
      {header === undefined ? null : header === null ? bar : createPortal(bar, header)}

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        header="Matcher process"
        width="700px"
        animation="fade"
        lightDismiss
        className="gcp-css"
        data-testid="agents-md-matcher-status-modal"
        footer={
          <>
            <button
              type="button"
              className="secondary"
              onClick={() => setOpen(false)}
              data-testid="agents-md-matcher-status-close"
            >
              Close
            </button>
          </>
        }
      >
        <div className="agents_md_matcher_status_modal">
          <p>
            {label}
            {status?.pid != null && ` (pid ${status.pid})`}
          </p>
          <p>Run in the terminal to see if the process is there:</p>
          <div className="command">
            <pre data-testid="agents-md-matcher-status-command">{command}</pre>
            <button
              type="button"
              className="no-gcp-css"
              aria-label="Copy to clipboard"
              onClick={copy}
              disabled={command === ""}
              data-testid="agents-md-matcher-status-copy"
            >
              {copied ? "✅" : "📋"}
            </button>
          </div>
        </div>
      </Modal>
    </>
  );
}
