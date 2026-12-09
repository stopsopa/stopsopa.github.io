/**
 * UI for the /agents_md/... endpoints of the local dev server (see ../express/ENDPOINTS.md). Three tabs:
 *
 *   Matcher  (MatcherTab.tsx) - which snippets are present in a given *.md file
 *   Snippets (SearchTab.tsx)  - search in the library of snippets + create / edit / delete
 *   Tags     (TagsTab.tsx)    - all tags of the library, click on a tag opens Snippets with the search by it
 *
 * Kept here, shared by the tabs:
 *   - list of all tags: replaced with "tags" of every response which carries it (matcher, search, tags),
 *     so it follows the library without extra requests
 *   - tags selected in the search (tab Tags sets them)
 *
 * All tabs stay mounted (not active ones are only hidden), so their state survives switching.
 *
 * Buttons and inputs: gcp-css (/css/gcp-css.css loaded in index.html, "gcp-css" skill) - class "gcp-css" on the
 * root styles all of them. Excluded with "no-gcp-css": main tabs and lists of tags (.agents_md_chips) -
 * these are switches with their own look, not action buttons.
 */
import React, { useState } from "react";

import { createRoot } from "react-dom/client";

import MatcherTab from "./MatcherTab.tsx";

import SearchTab from "./SearchTab.tsx";

import TagsTab from "./TagsTab.tsx";

import "./agents_md.entry.css";

type Tab = "matcher" | "snippets" | "tags";

const TABS: { id: Tab; label: string }[] = [
  { id: "matcher", label: "Matcher" },
  { id: "snippets", label: "Snippets" },
  { id: "tags", label: "Tags" },
];

function App() {
  const [tab, setTab] = useState<Tab>("matcher");
  const [allTags, setAllTags] = useState<string[]>([]);
  const [searchTags, setSearchTags] = useState<string[]>([]);

  return (
    <div className="agents_md gcp-css">
      <div className="agents_md_tabs no-gcp-css">
        {TABS.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            className={tab === id ? "active" : ""}
            onClick={() => setTab(id)}
            data-testid={`agents-md-tab-${id}`}
          >
            {label}
            {id === "tags" && ` (${allTags.length})`}
          </button>
        ))}
      </div>

      <div hidden={tab !== "matcher"}>
        <MatcherTab onTags={setAllTags} />
      </div>

      <div hidden={tab !== "snippets"}>
        <SearchTab allTags={allTags} onTags={setAllTags} tags={searchTags} onTagsChange={setSearchTags} />
      </div>

      <div hidden={tab !== "tags"}>
        <TagsTab
          allTags={allTags}
          onTags={setAllTags}
          onPick={(tag) => {
            setSearchTags([tag]);
            setTab("snippets");
          }}
        />
      </div>
    </div>
  );
}

createRoot(document.getElementById("app")!).render(<App />);
