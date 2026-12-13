/**
 * What the save of a snippet does / did with md files of projects which list it - the list returned by
 * PUT /agents_md/snippet with "propagate" (../express/ENDPOINTS.md, ../CHANGE_SNIPPET_CONTENT.md).
 * Shown by the form of a snippet (SnippetEditor.tsx) in both steps of the save:
 *
 *   <SnippetPropagate data={plan} />     "propagate": "dryrun" - what WOULD happen, nothing was written yet
 *   <SnippetPropagate data={result} />   "propagate": true     - what happened + path of the report (update.sh)
 *
 * One row per md file: project, directory of the project, md file, result, and the diff of the replaced lines
 * (closed, opened with a click): <MonacoDiff> ("monaco-wc-react" skill, npm package composite-monaco-diff),
 * read only - left: lines of the md file which are replaced, right: the new body. Created only while its row is
 * opened (one Monaco editor per opened diff, not one per md file).
 * Results:
 *   replaced    - green: the old body was found exactly, orange: found, but not exact (similarity below 100)
 *   already     - green: the md file already has the new body
 *   not_found / not_in_sync / error - red, with the reason. Such md file is not touched, it is left for update.sh
 * Every row also lists the checks matcher made for that md file, in the order they are made (checks()):
 * passed ones, the one which stopped the update (with the reason) and the ones which were not made after it -
 * so "will be updated 100%" says what exactly was made sure of.
 * Path of the md file: read only input (click selects the whole path) + a button with the "copy" icon on its
 * right - the path goes to the clipboard and a dark tooltip "copied" is shown above the button for a moment
 * ("popover-react-tooltip" skill: one popover="hint" for all rows, placed next to the pressed button with
 * showPopover({ source }); popover.css is imported in agents_md.entry.tsx).
 * Under it the full command which opens that md file in the IDE (the command of the project with the placeholders
 * filled in, asked from the server with "dryrun": true of POST /agents_md/project/open - nothing is started),
 * also a read only input with its copy button.
 * Next to it the button "open in IDE": POST /agents_md/project/open - the server runs the command of that project
 * ("open_command", ProjectEditor.tsx) and the md file opens in the IDE at the first replaced line. The same
 * tooltip says "opened" or why it failed.
 * Under the list (only after the real run): path of update.sh with a "Copy" button.
 */
import React, { useEffect, useId, useRef, useState } from "react";

import { MonacoDiff } from "composite-monaco-diff/react";

import { api, type PropagateMdFile, type PropagateResponse } from "./api.ts";

import "./SnippetPropagate.css";

type Props = {
  data: PropagateResponse;
};

// what is written in the badge of a row
function label(row: PropagateMdFile, dryrun: boolean): string {
  switch (row.result) {
    case "replaced":
      return dryrun ? "will be updated" : "updated";
    case "already":
      return "already up to date";
    case "not_found":
      return "not found";
    case "not_in_sync":
      return "project not in sync";
    default:
      return "error";
  }
}

// colour of the badge: ok (green), fuzzy (orange: replaced, but the match was not exact), bad (red)
function state(row: PropagateMdFile): "ok" | "fuzzy" | "bad" {
  if (row.result === "already") {
    return "ok";
  }

  if (row.result === "replaced") {
    return row.similarity === 100 ? "ok" : "fuzzy";
  }

  return "bad";
}

// why an md file can't be updated, one line
function reason(row: PropagateMdFile, threshold: number | null): string {
  if (row.result === "not_found") {
    return `best match ${row.similarity ?? 0}%${threshold === null ? "" : `, required ${threshold}%`}`;
  }

  const parts: string[] = [];

  if (row.missing.length > 0) {
    parts.push(`missing: ${row.missing.join(", ")}`);
  }

  if (row.extra.length > 0) {
    parts.push(`extra: ${row.extra.join(", ")}`);
  }

  if (row.conflicts.length > 0) {
    parts.push(`conflicts: ${row.conflicts.join(" + ")}`);
  }

  if (row.error) {
    parts.push(row.error);
  }

  return parts.join("; ");
}

/**
 * Unified diff of one replaced block (matcher, "diff" of a row: header "@@ ...", then lines of the md file with
 * "-" and lines of the new body with "+") -> the two texts for <MonacoDiff>.
 *
 *   sides("@@ -3,2 +3,3 @@\n-a\n-b\n+a\n+b\n+c") -> { original: "a\nb", modified: "a\nb\nc", lines: 3 }
 */
function sides(diff: string): { original: string; modified: string; lines: number } {
  const original: string[] = [];
  const modified: string[] = [];

  diff.split("\n").forEach((line) => {
    if (line.startsWith("-")) {
      original.push(line.slice(1));
    } else if (line.startsWith("+")) {
      modified.push(line.slice(1));
    }
  });

  return {
    original: original.join("\n"),
    modified: modified.join("\n"),
    lines: Math.max(original.length, modified.length),
  };
}

// height of one line of Monaco + limits of the height of a diff (longer ones scroll inside)
const DIFF_LINE_PX = 19;
const DIFF_MIN_PX = 120;
const DIFF_MAX_PX = 500;

// one check matcher made for an md file: "ok" passed, "bad" stopped the update, "skipped" not made (an earlier one failed)
type Check = { state: "ok" | "bad" | "skipped"; text: string };

/**
 * What was checked for one md file, in the order matcher checks it (../matcher/src/propagate.rs update_md_file(),
 * "failed" of the row names the check which stopped the update).
 */
function checks(row: PropagateMdFile, threshold: number | null, dryrun: boolean): Check[] {
  const order = ["registered", "exists", "writable", "in_sync", "found"];

  // index of the check which failed, order.length = none ("write" is after all of them)
  const failed = row.failed === null || row.failed === "write" ? order.length : order.indexOf(row.failed);

  const required = threshold === null ? "" : ` (required: ${threshold}%)`;

  const already = row.result === "already";

  // ok: passed, bad: stopped the update, skipped: what was not checked because an earlier check failed
  const texts: Record<string, { ok: string; bad: string; skipped: string }> = {
    registered: {
      skipped: "is the project registered",
      ok: "project is registered, the md file is in its md_files and lists this snippet",
      bad: row.error ?? "project / md file / snippet is not registered",
    },
    exists: {
      skipped: "do the directory of the project and the md file exist",
      ok: "directory of the project and the md file exist, the md file was read",
      bad: row.error ?? "md file doesn't exist",
    },
    writable: {
      skipped: "can the md file be written",
      ok: "md file can be written: access(path, W_OK) of libc passed for the file and for its directory (permissions only, nothing was written)",
      bad: row.error ?? "md file can't be written",
    },
    in_sync: {
      skipped: "is the project in sync",
      ok: "project is in sync: every md file of it has all its listed snippets, no extra ones, no overlapping ones (measured with the body from before this change)",
      bad: `project is not in sync: ${reason(row, threshold)}`,
    },
    found: {
      skipped: "is the old body of the snippet in the md file",
      ok: already
        ? `the new body is already in the md file (lines ${row.start}-${row.end}): nothing to replace`
        : `the new body is not there yet, the old body was found: similarity ${row.similarity}%${required}, lines ${row.start}-${row.end}`,
      bad: `old body not found: best match ${row.similarity ?? 0}%${required}`,
    },
  };

  const list: Check[] = order.map((name, index) => {
    if (index < failed) {
      return { state: "ok", text: texts[name].ok };
    }

    if (index === failed) {
      return { state: "bad", text: texts[name].bad };
    }

    return { state: "skipped", text: `not checked: ${texts[name].skipped}` };
  });

  if (row.failed === "write") {
    list.push({ state: "bad", text: row.error ?? "md file could not be written" });
  } else if (row.result === "replaced") {
    list.push({
      state: "ok",
      text: dryrun
        ? "nothing was written - these lines will be replaced with the new body after \"Proceed\""
        : "these lines were replaced with the new body, the rest of the md file is untouched",
    });
  }

  return list;
}

export default function SnippetPropagate({ data }: Props) {
  const [copied, setCopied] = useState(false);

  // tooltip "copied" / "opened" / error: one for all buttons of the list
  const tipId = useId();

  // its text
  const [tipText, setTipText] = useState("copied");

  const tip = useRef<HTMLSpanElement | null>(null);

  // timer which hides the tooltip
  const tipTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  /**
   * Copy buttons of a row: the given text (path of the md file / command which opens it) goes to the clipboard, the tooltip "copied" is shown next to
   * the pressed button (source = its anchor, placed by popover.css) and hidden after a moment.
   */
  async function copyPath(path: string, button: HTMLButtonElement) {
    await navigator.clipboard.writeText(path);

    showTip("copied", button);
  }

  /**
   * Button "open in IDE" of a row: the server runs the command of the project (POST /agents_md/project/open)
   * for that md file, at the first line of the replaced block.
   */
  async function openInIde(row: PropagateMdFile, button: HTMLButtonElement) {
    try {
      await api("POST", "/project/open", {
        name: row.project,
        md_file: row.md_file,
        line: row.start ?? 1,
        column: 1,
      });

      showTip("opened", button);
    } catch (e) {
      showTip((e as Error).message, button);
    }
  }

  // the tooltip with the given text next to the pressed button, hidden after a moment
  function showTip(text: string, button: HTMLButtonElement) {
    setTipText(text);

    const el = tip.current;

    if (!el) {
      return;
    }

    if (tipTimer.current) {
      clearTimeout(tipTimer.current);
    }

    // shown next to another button: closed first, so it is placed again
    if (el.matches(":popover-open")) {
      el.hidePopover();
    }

    // "source" of showPopover() is newer than the types of the DOM
    (el as any).showPopover({ source: button });

    tipTimer.current = setTimeout(
      () => {
        if (el.matches(":popover-open")) {
          el.hidePopover();
        }
      },
      // an error needs time to be read
      text === "copied" || text === "opened" ? 1200 : 6000
    );
  }

  // key of a row ("project md_file") -> the command which opens its md file in the IDE, or why there is none
  const [commands, setCommands] = useState<Record<string, { text: string; error: string | null }>>({});

  /**
   * The command of every md file which exists, as the server would run it ("dryrun": true - nothing is started).
   * Asked again when the list changes (after the real save the lines can differ).
   */
  useEffect(() => {
    let current = true;

    setCommands({});

    data.md_files
      .filter((row) => row.exists)
      .forEach((row) => {
        const key = `${row.project} ${row.md_file}`;

        api<{ command_text: string }>("POST", "/project/open", {
          name: row.project,
          md_file: row.md_file,
          line: row.start ?? 1,
          column: 1,
          dryrun: true,
        })
          .then((json) => current && setCommands((all) => ({ ...all, [key]: { text: json.command_text, error: null } })))
          .catch((e) => current && setCommands((all) => ({ ...all, [key]: { text: "", error: (e as Error).message } })));
      });

    return () => {
      current = false;
    };
  }, [data]);

  // keys ("project md_file") of rows whose diff is opened: only those have a Monaco editor
  const [opened, setOpened] = useState<string[]>([]);

  const dryrun = data.dryrun;

  const ok = data.md_files.filter((row) => row.result === "replaced" || row.result === "already").length;

  const failed = data.md_files.length - ok;

  // the command which checks everything again (and with --force updates what was left)
  const command = data.report ? `/bin/bash "${data.report}"` : "";

  return (
    <div className="agents_md_propagate" data-testid="agents-md-propagate">
      <p className="agents_md_propagate_summary" data-testid="agents-md-propagate-summary">
        {dryrun ? (
          <>
            <b>Dry run - nothing was saved yet.</b> {data.md_files.length} md file(s) list this snippet: {ok} can be
            updated{failed > 0 ? `, ${failed} can't (left for update.sh of the report)` : ""}.
          </>
        ) : (
          <>
            <b>Saved.</b> {ok} md file(s) updated{failed > 0 ? `, ${failed} not updated (left for update.sh)` : ""}.
          </>
        )}
      </p>

      {/* a move: the new path replaces the old one in "snippets" of these projects */}
      {data.rename && (
        <p className="agents_md_propagate_rename" data-testid="agents-md-propagate-rename">
          Snippet will be moved: <code>{data.rename.from}</code> -&gt; <code>{data.rename.to}</code>
          {data.rename.projects.length > 0 && <> (path replaced in projects: {data.rename.projects.join(", ")})</>}
        </p>
      )}

      {data.errors.length > 0 && (
        <pre className="agents_md_error" data-testid="agents-md-propagate-errors">
          {data.errors.join("\n")}
        </pre>
      )}

      <ul className="agents_md_propagate_list">
        {data.md_files.map((row) => {
          const key = `${row.project} ${row.md_file}`;

          const diff = row.diff && opened.includes(key) ? sides(row.diff) : null;

          // command which opens this md file in the IDE, undefined: not known (yet) / the md file doesn't exist
          const command = commands[key];

          return (
          <li
            key={key}
            className={`agents_md_propagate_row ${state(row)}`}
            data-testid={`agents-md-propagate-row-${row.project}-${row.md_file}`}
            data-result={row.result}
          >
            <div className="agents_md_propagate_head">
              <span className="agents_md_propagate_badge">
                {label(row, dryrun)}
                {row.result === "replaced" && row.similarity !== null && ` ${row.similarity}%`}
              </span>
              {/* opens the project in the tab "Project" (another browser tab: the form stays as it is) */}
              <a
                href={`?t=project&project=${encodeURIComponent(row.project)}`}
                target="_blank"
                rel="noreferrer"
                data-testid={`agents-md-propagate-project-${row.project}-${row.md_file}`}
                data-no-link-popup=""
              >
                {row.project}
              </a>
              {row.result === "replaced" && row.start !== null && (
                <span className="agents_md_propagate_lines">
                  lines {row.start}-{row.end}
                </span>
              )}
              {row.in_update_sh && <span className="agents_md_propagate_left">left for update.sh</span>}
            </div>

            {/* absolute path of the md file + copy to the clipboard. no-gcp-css: a plain input, not a gcp-css field */}
            <div className="agents_md_propagate_path no-gcp-css">
              <input
                type="text"
                readOnly
                value={row.md_file_abs || `${row.project_dir_abs} ${row.md_file}`}
                onFocus={(e) => e.currentTarget.select()}
                aria-label={`path of ${row.md_file} of ${row.project}`}
                data-testid={`agents-md-propagate-path-${row.project}-${row.md_file}`}
              />
              <button
                type="button"
                onClick={(e) => copyPath(row.md_file_abs || `${row.project_dir_abs} ${row.md_file}`, e.currentTarget)}
                aria-label={`copy path of ${row.md_file} of ${row.project}`}
                data-testid={`agents-md-propagate-path-copy-${row.project}-${row.md_file}`}
              >
                <svg
                  viewBox="0 0 24 24"
                  width="16"
                  height="16"
                  aria-hidden="true"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <rect x="9" y="9" width="12" height="12" rx="2"></rect>
                  <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
                </svg>
              </button>
            </div>

            {/*
              the full command which opens the md file in the IDE (to copy and run in a terminal), its copy button,
              and "open in IDE": the server runs that very command
            */}
            {row.exists && (
              <div className="agents_md_propagate_path no-gcp-css">
                <input
                  type="text"
                  readOnly
                  value={command ? command.error ?? command.text : "..."}
                  className={command?.error ? "invalid" : undefined}
                  onFocus={(e) => e.currentTarget.select()}
                  aria-label={`command which opens ${row.md_file} of ${row.project} in IDE`}
                  data-testid={`agents-md-propagate-command-${row.project}-${row.md_file}`}
                />
                <button
                  type="button"
                  onClick={(e) => command?.text && copyPath(command.text, e.currentTarget)}
                  disabled={!command?.text}
                  aria-label={`copy command which opens ${row.md_file} of ${row.project} in IDE`}
                  data-testid={`agents-md-propagate-command-copy-${row.project}-${row.md_file}`}
                >
                  <svg
                    viewBox="0 0 24 24"
                    width="16"
                    height="16"
                    aria-hidden="true"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <rect x="9" y="9" width="12" height="12" rx="2"></rect>
                    <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
                  </svg>
                </button>
                <button
                  type="button"
                  className="agents_md_propagate_open"
                  onClick={(e) => openInIde(row, e.currentTarget)}
                  disabled={!command?.text}
                  aria-label={`open ${row.md_file} of ${row.project} in IDE`}
                  data-testid={`agents-md-propagate-open-${row.project}-${row.md_file}`}
                >
                  open in IDE
                </button>
              </div>
            )}

            {/* what was made sure of for this md file, in the order of the checks */}
            <ul
              className="agents_md_propagate_checks"
              data-testid={`agents-md-propagate-checks-${row.project}-${row.md_file}`}
            >
              {checks(row, data.threshold ?? null, dryrun).map((check, i) => (
                <li key={i} className={check.state}>
                  {check.text}
                </li>
              ))}
            </ul>

            {row.diff && (
              <details
                onToggle={(e) => {
                  const open = e.currentTarget.open;

                  setOpened((list) => (open ? [...list.filter((k) => k !== key), key] : list.filter((k) => k !== key)));
                }}
              >
                <summary data-testid={`agents-md-propagate-diff-${row.project}-${row.md_file}`}>
                  diff (left: md file now, right: after the update)
                </summary>
                {/* MonacoDiff fills its parent: the parent has the height. no-gcp-css: gcp-css must not style Monaco */}
                {diff && (
                  <div
                    className="agents_md_propagate_diff no-gcp-css"
                    style={{
                      height: Math.min(DIFF_MAX_PX, Math.max(DIFF_MIN_PX, (diff.lines + 2) * DIFF_LINE_PX)),
                    }}
                  >
                    <MonacoDiff language="markdown" original={diff.original} modified={diff.modified} />
                  </div>
                )}
              </details>
            )}
          </li>
          );
        })}
      </ul>

      {/* tooltip of the copy buttons, shown by copyPath() next to the pressed one */}
      <span
        id={tipId}
        ref={tip}
        data-popover
        className="top agents_md_propagate_tip"
        data-testid="agents-md-propagate-copied"
        {...{ popover: "hint" }}
      >
        {tipText}
      </span>

      {data.report && (
        <div className="agents_md_propagate_report">
          <div>
            Report (safe to run any time - checks every md file again, <code>--force</code> updates what was left):
          </div>
          <code data-testid="agents-md-propagate-report">{command}</code>{" "}
          <button
            type="button"
            className="secondary"
            onClick={async () => {
              await navigator.clipboard.writeText(command);

              setCopied(true);

              setTimeout(() => setCopied(false), 1500);
            }}
            data-testid="agents-md-propagate-report-copy"
          >
            {copied ? "Copied" : "Copy"}
          </button>
        </div>
      )}
    </div>
  );
}
