/**
 * Badge: is the matcher process running in the background right now (see UI.md "Status of the matcher process").
 *
 * Asks GET /agents_md/matcher/status every POLL_MS. That endpoint never starts the process and doesn't
 * prolong its life, so the badge shows the real lifecycle: "running" after any request of the tabs,
 * "stopped" AGENTS_MD_MATCHER_KEEP_ALIVE_SEC seconds after the last one.
 *
 * When running it shows also the countdown to the idle stop of the process ("stops in 4 min 12 sec"):
 * left_sec of the endpoint, between the polls counted down here every second.
 *
 * Click on the badge opens a modal (/lib/popover/PopoverModal.tsx, "popover-react-modal-dialog" skill) with a command for the
 * terminal to watch the process: watch ... ps aux | grep ...
 *
 *   <MatcherStatus />
 */
import React, { useEffect, useState } from "react";

import { Modal } from "../../../../../lib/popover/PopoverModal.tsx";

import "./MatcherStatus.css";

const POLL_MS = 3000;

type Status = {
  running: boolean;
  socket: string;
  binary: string;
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
 * First character of the path in [] - so grep doesn't find its own process.
 * ps prints memory (rss) in KB, awk turns it into MB. etime = how long the process lives.
 *   /abs/matcher ->
 *     watch -n 1 "ps -axo pid,rss,etime,command | grep '[/]abs/matcher' | awk '{printf \"pid %s   mem %.1f MB   up %s   %s\n\", \$1, \$2/1024, \$3, \$4}'"
 *   prints:
 *     pid 48606   mem 3.2 MB   up 00:12   /abs/matcher
 */
function watchCommand(binary: string): string {
  const pattern = `[${binary[0]}]${binary.slice(1)}`;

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

  useEffect(() => {
    let active = true;

    async function check() {
      try {
        const res = await fetch("/agents_md/matcher/status");

        const json = await res.json();

        if (!active) {
          return;
        }

        if (res.ok) {
          setStatus(json);
          setStopAt(typeof json.left_sec === "number" ? Date.now() + json.left_sec * 1000 : null);
          setError(null);
        } else {
          setError(json?.error ?? `status ${res.status}`);
        }
      } catch (e) {
        if (active) {
          setError(String(e));
        }
      }
    }

    check();

    const poll = setInterval(check, POLL_MS);

    const tick = setInterval(() => setNow(Date.now()), 1000);

    return () => {
      active = false;

      clearInterval(poll);

      clearInterval(tick);
    };
  }, []);

  let state = "unknown";
  let label = "matcher: ...";
  let title = "";

  if (error !== null) {
    state = "error";
    label = "matcher: status unknown";
    title = error;
  } else if (status?.running) {
    state = "running";
    label = "matcher: running";

    if (stopAt !== null) {
      label += `, stops in ${human((stopAt - now) / 1000)}`;
    }

    title = `process listens on ${status.socket}, it stops ${human(status.keep_alive_sec)} after the last request (AGENTS_MD_MATCHER_KEEP_ALIVE_SEC)`;
  } else if (status) {
    state = "stopped";
    label = "matcher: stopped";
    title = `nobody listens on ${status.socket}, the next request starts the process (it then lives ${human(status.keep_alive_sec)} after the last request)`;
  }

  const command = status ? watchCommand(status.binary) : "";

  async function copy() {
    await navigator.clipboard.writeText(command);

    setCopied(true);

    setTimeout(() => setCopied(false), 1500);
  }

  return (
    <>
      <button
        type="button"
        className={`agents_md_matcher_status no-gcp-css ${state}`}
        title={title}
        onClick={() => setOpen(true)}
        data-testid="agents-md-matcher-status"
      >
        <span className="dot" />
        {label}
      </button>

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
              title="Copy to clipboard"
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
