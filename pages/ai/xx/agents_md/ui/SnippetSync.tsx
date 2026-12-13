/**
 * Flag of a snippet in every list of snippets: black and white "X" (SyncX.tsx) when the snippet is NOT exactly the
 * same in every md file of every project which lists it in "snippets" (../matcher/MATCHER.md "Snippets in sync"),
 * "?" when matcher didn't say, nothing when in sync - only problems are signalled, as with projects.
 *
 * The data: "in_sync" + "md_files" of every element of a list asked with ?sync=1
 * (/snippet/search?sync=1, /matcher?sync=1 - ../express/ENDPOINTS.md "?sync=1", type SnippetSync of api.ts).
 *
 *   <td>
 *     <SnippetSyncFlag item={item} testid={`agents-md-search-sync-${item.snippet}`} />
 *   </td>
 *
 * The "X" is a link to the first md file which differs, opened in the tab "Project" (?t=project&project=...&md=...).
 * Hover: dark tooltip ("popover-react-tooltip" skill, no "title") with all md files which differ - syncText().
 *
 * Used by SearchTab.tsx, SnippetPicker.tsx, MatcherTab.tsx. SnippetRows.tsx draws the "X" itself (its own shared
 * tooltip) from syncText() given in "not_in_sync" of a row (MdFileSnippets.tsx).
 */
import React, { useId } from "react";

import { type SnippetSync } from "./api.ts";

import SyncX from "./SyncX.tsx";

import "./SnippetSync.css";

/**
 * Text for the tooltip: md files which list the snippet and don't have it exactly. undefined: in sync / not known.
 *
 *   not the same in:
 *   github.com:a__b.git · AGENTS.md: similarity 93%
 *   github.com:c__d.git · CLAUDE.md: md file doesn't exist
 *
 * A project whose repository is not cloned on this machine ("cloned": false, "in_sync": null of its rows) is not
 * a problem of the snippet: such rows are not listed here and they don't flag the snippet (matcher doesn't count
 * them either). That project is marked in the tab "Projects".
 */
export function syncText(item: SnippetSync): string | undefined {
  if (item.in_sync !== false) {
    return undefined;
  }

  return [
    "not the same in:",
    ...(item.md_files ?? [])
      // only rows which really differ: null = project not cloned here, nothing is known and nothing can be done
      .filter((row) => row.in_sync === false)
      .map((row) => {
        const why = row.error ?? (row.exists ? `similarity ${row.similarity}%` : "md file doesn't exist");

        return `${row.project} · ${row.md_file}: ${why}`;
      }),
  ].join("\n");
}

type Props = {
  item: SnippetSync;
  testid: string;
};

export default function SnippetSyncFlag({ item, testid }: Props) {
  // id of the tooltip of this flag
  const id = useId();

  // in sync, or the list was not asked with ?sync=1: nothing to signal
  if (item.in_sync === true || item.in_sync === undefined) {
    return null;
  }

  const state = item.in_sync === null ? "unknown" : "bad";

  // first md file which differs
  const bad = item.md_files?.find((row) => row.in_sync === false);

  return (
    <>
      <a
        href={bad ? `?t=project&project=${encodeURIComponent(bad.project)}&md=${encodeURIComponent(bad.md_file)}` : undefined}
        // agents_md_sync_flag: not styled as a link of a table (agents_md.entry.css)
        className={`agents_md_sync_flag agents_md_snippet_sync ${state}`}
        aria-describedby={id}
        // rows of some tables are clickable (MatcherTab.tsx): the flag is not a click on the row
        onClick={(e) => e.stopPropagation()}
        data-testid={testid}
        data-sync={state}
        data-no-link-popup=""
        {...{ popovertarget: id, popovertargetaction: "show", "data-popover-hover": "" }}
      >
        {state === "bad" ? <SyncX /> : "?"}
      </a>
      <span id={id} data-popover className="top agents_md_snippet_sync_hint" {...{ popover: "hint" }}>
        {syncText(item) ?? "matcher didn't say if this snippet is the same in md files of projects which list it"}
      </span>
    </>
  );
}
