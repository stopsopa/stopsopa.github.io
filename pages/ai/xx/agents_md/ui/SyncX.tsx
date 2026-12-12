/**
 * Black and white "X": md file (or project) NOT in sync with its "snippets" list
 * (../matcher/MATCHER.md "Projects"). Nothing is rendered for the in sync state - only problems are signalled.
 * Used in the first column of the tables of ProjectsTab.tsx and ProjectTab.tsx.
 * Also in every list of snippets (SnippetSync.tsx, SnippetRows.tsx): snippet NOT exactly the same in md files of
 * projects which list it (../matcher/MATCHER.md "Snippets in sync").
 *
 *   {row.in_sync === false && <SyncX />}
 */
import React from "react";

export default function SyncX() {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" aria-label="not in sync" style={{ display: "block" }}>
      <rect x="0.5" y="0.5" width="15" height="15" fill="white" stroke="black" />
      <path d="M4 4 L12 12 M12 4 L4 12" stroke="black" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}
