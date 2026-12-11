/**
 * UI for the /agents_md/... endpoints of the local dev server (see ../express/ENDPOINTS.md). Five tabs:
 *
 *   Matcher  (MatcherTab.tsx) - which snippets are present in a given *.md file
 *   Project  (ProjectTab.tsx) - one project, named in the url (?project=...), opened from the list in Projects
 *   Snippets (SearchTab.tsx)  - search in the library of snippets + create / edit / delete
 *   Tags     (TagsTab.tsx)    - all tags of the library, click on a tag opens Snippets with the search by it
 *   Projects (ProjectsTab.tsx) - list of projects (git repository + its directory + its md files), create / edit / delete
 *   Rows lab (SnippetRowsLab.tsx) - playground of <SnippetRows>: list of snippets of an md file driven by hand
 *
 * Kept here, shared by the tabs: list of all tags - replaced with "tags" of every response which carries it
 * (matcher, search, tags), so it follows the library without extra requests.
 *
 * Kept in the url (urlState.ts, "queryparams-react" skill): opened tab and the query of the search -
 * reload, shared link and back button restore them.
 *
 * Above the tabs: MatcherStatus.tsx - badge showing if the matcher process runs in the background (UI.md).
 *
 * Only the opened tab is mounted: a tab makes its requests when it is opened (and again every time it is opened),
 * never for a tab which is not visible. State of a tab which is not in the url is lost when leaving it.
 *
 * Buttons and inputs: gcp-css (/css/gcp-css.css loaded in index.html, "gcp-css" skill) - class "gcp-css" on the
 * root styles all of them. Excluded with "no-gcp-css": main tabs and lists of tags (.agents_md_chips) -
 * these are switches with their own look, not action buttons.
 */
import React, { useState } from "react";

import { createRoot } from "react-dom/client";

import MatcherStatus from "./MatcherStatus.tsx";

import MatcherTab from "./MatcherTab.tsx";

import SearchTab from "./SearchTab.tsx";

import TagsTab from "./TagsTab.tsx";

import ProjectsTab from "./ProjectsTab.tsx";

import ProjectTab from "./ProjectTab.tsx";

import SnippetRowsLab from "./SnippetRowsLab.tsx";

import { useTabParams, type Tab } from "./urlState.ts";

import "./agents_md.entry.css";

// "popover-react-tooltip" skill: placement of popovers next to their anchor + popoverTarget / data-popover-hover
// on any element (SearchTab.tsx: body of a snippet next to its cell). Loaded once, here.
import "../../../../../lib/popover/popover.css";

import "../../../../../lib/popover/popover.js";

const TABS: { id: Tab; label: string }[] = [
  { id: "matcher", label: "Matcher" },
  { id: "projects", label: "Projects" },
  { id: "project", label: "Project" },
  { id: "snippets", label: "Snippets" },
  { id: "tags", label: "Tags" },
  { id: "lab", label: "Rows lab" },
];

function App() {
  // opened tab lives in the url (?t=snippets)
  const { params, setParam } = useTabParams();

  const tab = params.tab;

  const [allTags, setAllTags] = useState<string[]>([]);

  return (
    <div className="agents_md gcp-css">
      <MatcherStatus />

      <div className="agents_md_tabs no-gcp-css">
        {TABS.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            className={tab === id ? "active" : ""}
            onClick={() => setParam("tab", id)}
            data-testid={`agents-md-tab-${id}`}
          >
            {label}
            {/* known only after a response which carries tags (matcher, search, tags) */}
            {id === "tags" && allTags.length > 0 && ` (${allTags.length})`}
          </button>
        ))}
      </div>

      {/* only the opened tab is mounted: no requests of tabs which are not visible, fresh load on every open */}
      {tab === "matcher" && <MatcherTab onTags={setAllTags} />}

      {tab === "snippets" && <SearchTab allTags={allTags} onTags={setAllTags} />}

      {tab === "tags" && <TagsTab allTags={allTags} onTags={setAllTags} />}

      {tab === "projects" && <ProjectsTab />}

      {tab === "project" && <ProjectTab />}

      {/* playground of <SnippetRows>, nothing of the server is used there */}
      {tab === "lab" && <SnippetRowsLab />}
    </div>
  );
}

createRoot(document.getElementById("app")!).render(<App />);
