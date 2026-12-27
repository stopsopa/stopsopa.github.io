/**
 * What the save of a snippet does / did with md files of projects which list it - the list returned by
 * PUT /agents_md/snippet with "propagate" (../express/ENDPOINTS.md, ../CHANGE_SNIPPET_CONTENT.md).
 * Shown by the form of a snippet (SnippetEditor.tsx) in both steps of the save:
 *
 *   <SnippetPropagate data={plan} />     "propagate": "dryrun" - what WOULD happen, nothing was written yet
 *   <SnippetPropagate data={result} />   "propagate": true     - what happened + path of the report (update.sh)
 *
 * Also the list of the delete of a snippet (SnippetDelete.tsx, answer of DELETE /agents_md/snippet with
 * "propagate", marked with "remove": true): the same rows, "replaced" = body of the snippet removed from the md
 * file, "already" = it is not there. Only the words differ (see `remove` below).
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
 * Files are presented with <FileLine> (FileLine.tsx): the path of the md file with its copy button, under it the
 * command which opens that md file in the IDE at the first replaced line, its copy button and "open in IDE".
 * Under the list (only after the real run), the report - also <FileLine>: the command which runs update.sh
 * (to copy), and update.sh itself (path, copy, command which opens it, "open in IDE").
 */
import React, { useState } from "react";

import { MonacoDiff } from "composite-monaco-diff/react";

import type { PropagateMdFile, PropagateResponse } from "./api.ts";

import FileLine from "./FileLine.tsx";

import "./SnippetPropagate.css";

type Props = {
  data: PropagateResponse;
};

// what is written in the badge of a row
function label(row: PropagateMdFile, dryrun: boolean, remove: boolean): string {
  switch (row.result) {
    case "replaced":
      if (remove) {
        return dryrun ? "will be removed" : "removed";
      }

      return dryrun ? "will be updated" : "updated";
    case "already":
      return remove ? "not in the md file" : "already up to date";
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
function checks(row: PropagateMdFile, threshold: number | null, dryrun: boolean, remove: boolean): Check[] {
  const order = ["registered", "directory", "git", "exists", "writable", "in_sync", "found"];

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
    directory: {
      skipped: "does the directory of the project exist",
      ok: `directory of the project exists: ${row.project_dir_abs}`,
      bad: `directory of the project doesn't exist - the repository is not cloned here: ${row.project_dir_abs}`,
    },
    git: {
      skipped: "is that directory the git repository of the project",
      ok: `that directory is the git repository of the project: remote origin ${row.git_remote ?? ""}`,
      bad: row.error ?? "that directory is not the git repository of the project",
    },
    exists: {
      skipped: "does the md file exist",
      ok: "the md file exists and was read",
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
      ok: remove
        ? already
          ? `the body of the snippet is not in the md file (best match ${
              row.similarity ?? 0
            }%${required}): nothing to remove`
          : `the body of the snippet was found: similarity ${row.similarity}%${required}, lines ${row.start}-${row.end}`
        : already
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
      text: remove
        ? dryrun
          ? 'nothing was written - these lines will be removed from the md file after "Delete"'
          : "these lines were removed, the rest of the md file is untouched"
        : dryrun
        ? 'nothing was written - these lines will be replaced with the new body after "Proceed"'
        : "these lines were replaced with the new body, the rest of the md file is untouched",
    });
  }

  return list;
}

export default function SnippetPropagate({ data }: Props) {
  // keys ("project md_file") of rows whose diff is opened: only those have a Monaco editor
  const [opened, setOpened] = useState<string[]>([]);

  const dryrun = data.dryrun;

  // list of the delete of a snippet: its body is removed from md files, not replaced
  const remove = data.remove === true;

  const ok = data.md_files.filter((row) => row.result === "replaced" || row.result === "already").length;

  const failed = data.md_files.length - ok;

  // the command which checks everything again (and with --force updates what was left)
  const command = data.report ? `/bin/bash "${data.report}"` : "";

  return (
    <div className="agents_md_propagate" data-testid="agents-md-propagate">
      <p className="agents_md_propagate_summary" data-testid="agents-md-propagate-summary">
        {remove ? (
          dryrun ? (
            <>
              <b>Dry run - nothing was deleted yet.</b> {data.md_files.length} md file(s) list this snippet: {ok} can be
              cleaned now{failed > 0 ? `, ${failed} can't (left for update.sh of the report)` : ""}.
            </>
          ) : (
            <>
              <b>Deleted.</b> {ok} md file(s) cleaned{failed > 0 ? `, ${failed} not (left for update.sh)` : ""}.
            </>
          )
        ) : dryrun ? (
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

      {/*
        scripts/coordinate.sh which the server has executed before this step (reports of older changes first).
        One line with how it ended, the output on click. Not 0: not an error of this step - e.g. a report still
        waiting for a repository which is not cloned here
      */}
      {data.coordinate && (
        <details
          className={`agents_md_propagate_coordinate ${data.coordinate.code === 0 ? "ok" : "bad"}`}
          data-testid="agents-md-propagate-coordinate"
          data-code={String(data.coordinate.code)}
        >
          <summary>
            before this step: <code>coordinate.sh{data.coordinate.args.map((arg) => ` ${arg}`).join("")}</code>{" "}
            {data.coordinate.error
              ? `was not executed: ${data.coordinate.error}`
              : data.coordinate.code === 0
              ? "- exit code 0, all waiting reports passed"
              : `- exit code ${data.coordinate.code}: some waiting report is not finished (output inside)`}
          </summary>
          <pre>{data.coordinate.output || data.coordinate.script}</pre>
        </details>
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

          return (
            <li
              key={key}
              className={`agents_md_propagate_row ${state(row)}`}
              data-testid={`agents-md-propagate-row-${row.project}-${row.md_file}`}
              data-result={row.result}
            >
              <div className="agents_md_propagate_head">
                <span className="agents_md_propagate_badge">
                  {label(row, dryrun, remove)}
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

              {/* path of the md file + copy, command which opens it at the first replaced line + copy + "open in IDE" */}
              <FileLine
                value={row.md_file_abs || `${row.project_dir_abs} ${row.md_file}`}
                label={`${row.md_file} of ${row.project}`}
                testid={`agents-md-propagate-path-${row.project}-${row.md_file}`}
                // also for an md file which is not there now (repository not cloned yet): the modal can stay open
                // while the repository is brought, the button works then. Pressed too early: the tooltip says why
                open={row.md_file_abs ? { name: row.project, md_file: row.md_file, line: row.start ?? 1 } : undefined}
              />

              {/* what was made sure of for this md file, in the order of the checks */}
              <ul
                className="agents_md_propagate_checks"
                data-testid={`agents-md-propagate-checks-${row.project}-${row.md_file}`}
              >
                {checks(row, data.threshold ?? null, dryrun, remove).map((check, i) => (
                  <li key={i} className={check.state}>
                    {check.text}
                  </li>
                ))}
              </ul>

              {row.diff && (
                <details
                  onToggle={(e) => {
                    const open = e.currentTarget.open;

                    setOpened((list) =>
                      open ? [...list.filter((k) => k !== key), key] : list.filter((k) => k !== key)
                    );
                  }}
                >
                  <summary data-testid={`agents-md-propagate-diff-${row.project}-${row.md_file}`}>
                    {remove
                      ? "diff (left: lines of the md file which are removed, right: nothing)"
                      : "diff (left: md file now, right: after the update)"}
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

      {/* the report: the command which runs it (to copy), and the script itself (path, copy, "open in IDE") */}
      {data.report && (
        <div className="agents_md_propagate_report">
          <div>
            Report - safe to run any time: checks every md file again, <code>--force</code>{" "}
            {remove ? "removes the snippet from the ones which were left" : "updates what was left"}:
          </div>
          <FileLine value={command} label="command which runs the report" testid="agents-md-propagate-report" />
          <FileLine
            value={data.report}
            label="update.sh of the report"
            testid="agents-md-propagate-report-file"
            open={{ file: data.report }}
          />
        </div>
      )}
    </div>
  );
}
