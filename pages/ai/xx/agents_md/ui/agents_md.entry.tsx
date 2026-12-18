/**
 * UI for the /agents_md/... endpoints of the local dev server (see ../express/ENDPOINTS.md). Five tabs:
 *
 *   Matcher  (MatcherTab.tsx) - which snippets are present in a given *.md file
 *   Project  (ProjectTab.tsx) - one project, named in the url (?project=...), opened from the list in Projects
 *   Snippets (SearchTab.tsx)  - search in the library of snippets + create / edit / delete
 *   Tags     (TagsTab.tsx)    - all tags of the library, click on a tag opens Snippets with the search by it
 *   Projects (ProjectsTab.tsx) - list of projects (git repository + its directory + its md files), create / edit / delete
 *   Lab      (SnippetRowsLab.tsx) - playground of <SnippetRows>: list of snippets of an md file driven by hand,
 *            under it block "Interface" (BridgeLab.tsx) - playground of ContentBridge (<ace-editor> / <zero-md>)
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
 * root styles all of them. Excluded with "no-gcp-css": lists of tags (.agents_md_chips) -
 * these are switches with their own look, not action buttons.
 *
 * Main tabs: <Tabs> of pages/tabs/Tabs.tsx ("vanilla-tabs" skill), labels are links to the url of the tab.
 */
import React, { useEffect, useState } from "react";

import { createRoot } from "react-dom/client";

import MatcherStatus from "./MatcherStatus.tsx";

import MatcherTab from "./MatcherTab.tsx";

import SearchTab from "./SearchTab.tsx";

import TagsTab from "./TagsTab.tsx";

import ProjectsTab from "./ProjectsTab.tsx";

import ProjectTab from "./ProjectTab.tsx";

import SnippetRowsLab from "./SnippetRowsLab.tsx";

import BridgeLab from "./BridgeLab.tsx";

import ConfigOpen from "./ConfigOpen.tsx";

import GitChanges, { refreshGitStatus } from "./GitChanges.tsx";

import { useTabParams, type Tab } from "./urlState.ts";

// main tabs: "vanilla-tabs" skill, React mode (the copy of the project: pages/tabs/)
import { Tabs, Tab as TabPanel } from "../../../../tabs/Tabs.tsx";

import "../../../../tabs/vanilla-tabs.css";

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
  { id: "lab", label: "Lab" },
];

/**
 * Url of a tab, from "/" (href of its link). The default tab (matcher) has no param:
 *   tabHref("matcher")  -> "/pages/ai/xx/agents_md/ui/index.html"
 *   tabHref("projects") -> "/pages/ai/xx/agents_md/ui/index.html?t=projects"
 */
function tabHref(id: Tab): string {
  return id === "matcher" ? location.pathname : `${location.pathname}?t=${id}`;
}

function App() {
  // opened tab lives in the url (?t=snippets)
  const { params, setParams } = useTabParams();

  const tab = params.tab;

  // entering "Projects" / "Snippets" (where the AGENTS_MD_STORAGE repository is changed): fresh count + bell of "git"
  useEffect(() => {
    if (tab === "projects" || tab === "snippets") {
      refreshGitStatus();
    }
  }, [tab]);

  // click on a tab: url as in the href of the tab - project and md file of the tab "Project" are dropped (null = default)
  function open(id: Tab) {
    setParams({ tab: id, project: null, md_file: null, delete_mode: null });
  }

  const [allTags, setAllTags] = useState<string[]>([]);

  return (
    <div className="agents_md gcp-css">
      <MatcherStatus />

      {/*
        Main tabs: <Tabs> ("vanilla-tabs" skill, React mode), controlled by the url (?t=...).
        Button of every tab is <a href> with the url of that tab (tabHref()):
          plain click            - open(): no reload of the page, the url becomes that href
                                   (params of the tab "Project" are dropped, the query of the search stays)
          CMD / CTRL + click ... - the browser opens the link (new browser tab)
        unmountOnHide: only the opened tab is mounted - no requests of tabs which are not visible,
        fresh load on every open.
      */}
      <Tabs
        className="agents_md_tabs"
        index={TABS.findIndex(({ id }) => id === tab)}
        onChange={(index) => open(TABS[index].id)}
      >
        {TABS.map(({ id, label }) => (
          <TabPanel
            key={id}
            unmountOnHide
            // the button of the tab is <a href> (Tabs.tsx "href")
            href={tabHref(id)}
            buttonProps={{ "data-testid": `agents-md-tab-${id}`, "data-no-link-popup": "" }}
            label={
              <>
                {label}
                {/* known only after a response which carries tags (matcher, search, tags) */}
                {id === "tags" && allTags.length > 0 && ` (${allTags.length})`}
              </>
            }
          >
            {id === "matcher" && <MatcherTab onTags={setAllTags} />}

            {id === "snippets" && <SearchTab allTags={allTags} onTags={setAllTags} />}

            {id === "tags" && <TagsTab allTags={allTags} onTags={setAllTags} />}

            {id === "projects" && <ProjectsTab />}

            {id === "project" && <ProjectTab />}

            {/* playground of <SnippetRows>, nothing of the server is used there */}
            {id === "lab" && (
              <>
                <SnippetRowsLab />
                <BridgeLab />
              </>
            )}
          </TabPanel>
        ))}
      </Tabs>

      {/*
        200px of empty room under the tabs (outside of them, the same for every tab): the editor of an md file is
        the last thing of the page, without it its last lines can't be scrolled up from the bottom edge of the window
        (e.g. to the middle of the screen, where "insert" brings the cursor)
      */}
      <div className="agents_md_bottom_room" />
    </div>
  );
}

createRoot(document.getElementById("app")!).render(<App />);

// next to the header of index.html: buttons of config.json
createRoot(document.getElementById("agents_md_header_config")!).render(<ConfigOpen />);

// next to the header of index.html, after config.json: changes of the AGENTS_MD_STORAGE repository
createRoot(document.getElementById("agents_md_header_git")!).render(<GitChanges />);
