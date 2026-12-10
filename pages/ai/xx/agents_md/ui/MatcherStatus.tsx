/**
 * Badge: is the matcher process running in the background right now (see UI.md "Status of the matcher process").
 *
 * Asks GET /agents_md/matcher/status every POLL_MS. That endpoint never starts the process and doesn't
 * prolong its life, so the badge shows the real lifecycle: "running" after any request of the tabs,
 * "stopped" AGENTS_MD_MATCHER_KEEP_ALIVE_SEC seconds after the last one.
 *
 *   <MatcherStatus />
 */
import React, { useEffect, useState } from "react";

import "./MatcherStatus.css";

const POLL_MS = 3000;

type Status = {
  running: boolean;
  socket: string;
  keep_alive_sec: number;
};

export default function MatcherStatus() {
  const [status, setStatus] = useState<Status | null>(null);

  const [error, setError] = useState<string | null>(null);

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

    const handler = setInterval(check, POLL_MS);

    return () => {
      active = false;

      clearInterval(handler);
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
    title = `process listens on ${status.socket}, it stops ${status.keep_alive_sec} sec after the last request (AGENTS_MD_MATCHER_KEEP_ALIVE_SEC)`;
  } else if (status) {
    state = "stopped";
    label = "matcher: stopped";
    title = `nobody listens on ${status.socket}, the next request starts the process (it then lives ${status.keep_alive_sec} sec after the last request)`;
  }

  return (
    <div className={`agents_md_matcher_status ${state}`} title={title} data-testid="agents-md-matcher-status">
      <span className="dot" />
      {label}
    </div>
  );
}
