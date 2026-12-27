/**
 * State of the UI kept in the url query string ("queryparams-react" skill, the copy of the project:
 * pages/queryparams/), so reload, a shared link and the back button restore it:
 *
 *   ?t=snippets&d=type+stripping&b=strict&f=style/web&r=node_js+typescript&g=node,css&p=gdfrb
 *
 *   t  opened tab                (useTabParams)     back button returns to the previous tab
 *   project  name of the project shown in the tab "Project" (useTabParams): ?t=project&project=github.com:owner__repo.git
 *   md  md file of that project opened in the editor of the tab "Project" (useTabParams): &md=AGENTS.md
 *   delete  "true": the tab "Project" in delete mode (useTabParams, ProjectDelete.tsx): &delete=true
 *   new_project_git, project_dir, md_files  form "New project" of the tab "Projects" filled from the url
 *      (useNewProjectParams), removed from the url once read
 *   pn, pd, pm, ps, pp  filters of the tab "Projects": name, directory, md files, snippets, priority
 *      (useProjectsSearchParams, described there)
 *   syntax  highlighting of that editor (useEditorParams): &syntax=python. Default (markdown): not in the url
 *   d  search: description       (useSearchParams)
 *   b  search: body
 *   f  search: path (fuzzy, whole path of the snippet with file name)
 *   r  search: dir, as typed
 *   g  search: selected tags
 *   p  search: priority - order of the criteria, one letter each, the same letters as the keys above:
 *      d description, b body, f path, r dir, g tags. "gdfrb" = tags, description, path, dir, body
 *   ns search: checkbox "Not in sync" (1) - only snippets which differ in an md file listing them
 *   po tab "Snippets": table sorted by the column "projects" - "asc" | "desc". Not there: order of the search (score)
 *   e  tab "Snippets": path of the snippet opened in the form "edit" (modal): &e=style/react.md. Not there: closed
 *   s  sub tab of the tab "Snippets": "filters" (default, the search above) or "list"
 *   l  sub tab "list": paths of snippets separated with "," - only these are in the table
 *      ?t=snippets&s=list&l=css/nesting.md,node_js/strip.md   (built by snippetsListUrl())
 *   w  tab "Lab": its rows   (useLabParams, format described there)
 *   n  tab "Lab": number of lines of the simulated md file
 *   y  tab "Lab": "busy"
 *   ih tab "Lab", block "Interface": ranges of lines to highlight (useBridgeLabParams, format described there)
 *   it tab "Lab", block "Interface": component shown, "preview" / "interface" (default "edit": not in the url)
 *
 * Two hooks on purpose: a component rerenders only when keys of its own hook change, so typing in the search
 * doesn't rerender the tabs.
 *
 *   const { params, setParam } = useTabParams();
 *   setParam("tab", "tags");
 *
 *   const { params, setParam, setParams } = useSearchParams();
 *   <input value={params.description} onChange={(e) => setParam("description", e.target.value)} />
 *   setParams({ description: null, tags: null }); // null = back to default, key removed from the url
 *
 * Don't copy params into useState - the url is the state.
 */
import { createUseQueryParams } from "../../../../queryparams/react/useQueryParams.ts";

import type { Field, ProjectField } from "./api.ts";

// default order of the matcher binary (../matcher/MATCHER.md "Score")
export const DEFAULT_PRIORITY: Field[] = ["description", "path", "tags", "dir", "body"];

// letter of a criterion in the "p" param - the same as its own key in the url
const LETTERS: Record<Field, string> = { description: "d", body: "b", path: "f", dir: "r", tags: "g" };

export type Tab = "matcher" | "snippets" | "tags" | "projects" | "project" | "lab";

const TABS: Tab[] = ["matcher", "snippets", "tags", "projects", "project", "lab"];

export const { useQueryParams: useTabParams } = createUseQueryParams({
  tab: {
    default: "matcher" as Tab,
    key: "t",
    // going to another tab is "going somewhere": back button undoes it
    history: "push",
    encode: (value) => value,
    // url is user input: unknown tab -> default
    decode: (value) => (TABS.includes(value as Tab) ? (value as Tab) : "matcher"),
  },
  // name of the project shown in the tab "Project". In this hook, so it changes together with the tab in one url change
  project: {
    default: "",
    key: "project",
    history: "push",
    encode: (value) => value,
    decode: (value) => value,
  },
  // md file of that project opened in the editor under the table of the tab "Project" (MdFileEditor.tsx)
  md_file: {
    default: "",
    key: "md",
    history: "push",
    encode: (value) => value,
    decode: (value) => value,
  },
  // tab "Project" in delete mode (ProjectDelete.tsx). Set to null by everything which opens another project
  delete_mode: {
    default: false,
    key: "delete",
    history: "push",
    encode: (value) => (value ? "true" : "false"),
    decode: (value) => value === "true",
  },
});

/**
 * Form "New project" of the tab "Projects" filled from the url (ProjectsTab.tsx) - the link is built by
 * ../cli/new_project.sh ("ai agents_md -- new_project" called in the directory of a repository):
 *
 *   ?t=projects&new_project_git=git@github.com:owner/repo.git&project_dir=dir/of/repo&md_files=AGENTS.md,CLAUDE.md
 *
 * Read once when the tab is opened, then removed from the url (reload doesn't open the form again).
 *
 *   const { params, setParams } = useNewProjectParams();
 *   setParams({ git: null, project_dir: null, md_files: null }); // removed from the url
 */
export const { useQueryParams: useNewProjectParams } = createUseQueryParams({
  // git url (ssh or https) of the new project. Not empty = open the form
  git: { default: "", key: "new_project_git", encode: (value) => value, decode: (value) => value },
  // directory of the project: relative to AGENTS_MD_WORKDIR or absolute
  project_dir: { default: "", key: "project_dir", encode: (value) => value, decode: (value) => value },
  // md files of the project, separated with ",". Empty: the form starts without md files
  md_files: {
    default: [] as string[],
    key: "md_files",
    encode: (value) => value.join(","),
    decode: (value) => value.split(",").filter(Boolean),
  },
});

// default order of cmd "projects_search" of the matcher binary (../matcher/MATCHER.md "Search of projects")
export const DEFAULT_PROJECT_PRIORITY: ProjectField[] = ["name", "project_dir", "md_files", "snippets"];

// letter of a criterion of the search of projects in the "pp" param
const PROJECT_LETTERS: Record<ProjectField, string> = { name: "n", project_dir: "d", md_files: "m", snippets: "s" };

/**
 * Own hook of the filters of the tab "Projects" (ProjectFilters.tsx, ProjectsTab.tsx): fuzzy search of projects.
 *
 *   ?t=projects&pn=play+app&pd=special&pm=claude&ps=grug&pp=sndm
 *
 *   pn  name of the project
 *   pd  directory of the project
 *   pm  md files
 *   ps  snippets listed by md files of the project
 *   pl  snippets selected from the library (exact paths), separated with ",": &pl=css/nesting.md,context/grug.md
 *   ph  checkbox "not have" (1): only projects where at least one of the snippets from "pl" is not listed
 *   pp  priority - order of the criteria, one letter each: n name, d project_dir, m md_files, s snippets
 *   pi  checkbox "Not in sync" (1): only projects with at least one md file not in sync with its snippets
 *   px  checkbox "Exclude missing projects" (1): without projects whose repository is not cloned on this machine
 *   pe  name of the project opened in the form "Edit" (modal): &pe=github.com:owner__repo.git. Not there: closed
 *
 *   const { params, setParam } = useProjectsSearchParams();
 *   <input value={params.name} onChange={(e) => setParam("name", e.target.value)} />
 */
export const { useQueryParams: useProjectsSearchParams } = createUseQueryParams({
  // text inputs: fastChanging - can change many times a second (Safari limits number of url changes)
  name: { default: "", key: "pn", fastChanging: true, encode: (value) => value, decode: (value) => value },
  project_dir: { default: "", key: "pd", fastChanging: true, encode: (value) => value, decode: (value) => value },
  md_files: { default: "", key: "pm", fastChanging: true, encode: (value) => value, decode: (value) => value },
  snippets: { default: "", key: "ps", fastChanging: true, encode: (value) => value, decode: (value) => value },
  // exact paths of snippets selected in the multi select "Snippets (select)": projects which list them go up
  snippets_list: {
    default: [] as string[],
    key: "pl",
    encode: (value) => value.join(","),
    decode: (value) => value.split(",").filter(Boolean),
  },
  // checkbox "not have": only projects which don't list at least one snippet of snippets_list (&ph=1)
  not_have: {
    default: false,
    key: "ph",
    encode: (value) => (value ? "1" : "0"),
    decode: (value) => value === "1",
  },
  // checkbox "Not in sync": only projects with "in_sync": false are in the table (&pi=1)
  not_in_sync: {
    default: false,
    key: "pi",
    encode: (value) => (value ? "1" : "0"),
    decode: (value) => value === "1",
  },
  // project opened in the form "Edit" (modal of the tab "Projects"): its name (&pe=github.com:owner__repo.git),
  // "" = closed. In the url, so "Edit" of a row is a real link: a new browser tab comes with that form opened
  edit: { default: "", key: "pe", encode: (value) => value, decode: (value) => value },
  // checkbox "Exclude missing projects": the list is asked without not cloned projects (&px=1)
  exclude_missing: {
    default: false,
    key: "px",
    encode: (value) => (value ? "1" : "0"),
    decode: (value) => value === "1",
  },
  priority: {
    default: DEFAULT_PROJECT_PRIORITY,
    key: "pp",
    encode: (value) => value.map((field) => PROJECT_LETTERS[field]).join(""),
    // url is user input: has to be all four criteria, each once. Anything else throws -> default is used
    decode: (value) => {
      const fields = (Object.keys(PROJECT_LETTERS) as ProjectField[]).filter((field) =>
        value.includes(PROJECT_LETTERS[field])
      );

      if (value.length !== 4 || fields.length !== 4) {
        throw new Error(`priority: >${value}< is not a permutation of ${Object.values(PROJECT_LETTERS).join("")}`);
      }

      return [...value].map((letter) => fields.find((field) => PROJECT_LETTERS[field] === letter) as ProjectField);
    },
  },
});

// syntax (mode of ACE) the editor of an md file starts with - not in the url then
export const DEFAULT_SYNTAX = "markdown";

/**
 * Own hook of the editor of an md file (MdFileEditor.tsx): changing the syntax rerenders only the editor.
 *
 *   const { params, setParam } = useEditorParams();
 *   setParam("syntax", "python");  // &syntax=python
 *   setParam("syntax", null);      // back to the default (markdown): key removed from the url
 */
export const { useQueryParams: useEditorParams } = createUseQueryParams({
  syntax: {
    default: DEFAULT_SYNTAX,
    key: "syntax",
    encode: (value) => value,
    // url is user input: anything what is not a name of a mode -> default
    decode: (value) => (/^[a-z0-9_]+$/.test(value) ? value : DEFAULT_SYNTAX),
  },
});

// one row of the tab "Lab" (SnippetRowsLab.tsx): a made up snippet of the list under test
export type LabRow = {
  snippet: string;
  // on "snippets": [] of the md file
  listed: boolean;
  // found in the md file. Lines are kept also when not found
  found: boolean;
  from: number;
  to: number;
  similarity: number;
  // text in the md file === body of the snippet, false: differs
  sync: boolean;
  unsaved: boolean;
  // position of the bar on the board from its left edge, px
  x: number;
};

// rows the lab starts with (not in the url then): chain a-b-c, a and c don't overlap
export const DEFAULT_LAB_ROWS: LabRow[] = [
  {
    snippet: "stopsopa/popover/overlap/a.md",
    listed: false,
    found: true,
    from: 1,
    to: 7,
    similarity: 100,
    sync: true,
    unsaved: false,
    x: 30,
  },
  {
    snippet: "stopsopa/popover/overlap/b.md",
    listed: false,
    found: true,
    from: 5,
    to: 11,
    similarity: 87,
    sync: false,
    unsaved: false,
    x: 74,
  },
  {
    snippet: "stopsopa/popover/overlap/c.md",
    listed: false,
    found: true,
    from: 9,
    to: 16,
    similarity: 100,
    sync: true,
    unsaved: false,
    x: 118,
  },
];

// the four flags of a LabRow as bits of one hex digit of the url: 1 listed, 2 found, 4 sync, 8 unsaved
const LAB_FLAGS = ["listed", "found", "sync", "unsaved"] as const;

/**
 * Own hook of the tab "Lab": everything set in its left column (and positions of the bars of the board).
 *
 *   ?t=lab&w=css/a.md,6,1,7,100,30:node/b.md,3,5,11,87,74&n=60&y=1
 *
 *   w  rows, separated with ":", fields of a row with ",":
 *        snippet , flags , first line , last line , similarity , x of the bar
 *      flags: one hex digit, sum of 1 listed, 2 found in the md file, 4 in sync, 8 not saved
 *      (6 = found + in sync, 3 = listed + found + differs). "-" = no rows.
 *      A path of a snippet has no "," and no ":" (only A-Z a-z 0-9 _ - . /), both are kept out of names here.
 *   n  number of lines of the simulated md file (default 40)
 *   y  "busy": buttons of the component disabled (1)
 *
 *   const { params, setParam } = useLabParams();
 *   setParam("rows", [...params.rows, row]);
 */
export const { useQueryParams: useLabParams } = createUseQueryParams({
  rows: {
    default: DEFAULT_LAB_ROWS,
    key: "w",
    // typed names, dragged bars
    fastChanging: true,
    encode: (value) =>
      value.length === 0
        ? "-"
        : value
            .map((row) =>
              [
                row.snippet.replace(/[,:]/g, ""),
                LAB_FLAGS.reduce((sum, flag, bit) => sum + (row[flag] ? 1 << bit : 0), 0).toString(16),
                row.from,
                row.to,
                row.similarity,
                Math.round(row.x),
              ].join(",")
            )
            .join(":"),
    // url is user input: a row which is not six fields with numbers where they belong throws -> default is used
    decode: (value) =>
      value === "-"
        ? []
        : value.split(":").map((text): LabRow => {
            const [snippet, flags, ...rest] = text.split(",");

            const bits = parseInt(flags, 16);

            const [from, to, similarity, x] = rest.map(Number);

            if (rest.length !== 4 || ![bits, from, to, similarity, x].every(Number.isFinite)) {
              throw new Error(`lab: >${text}< is not a row`);
            }

            return {
              snippet,
              listed: Boolean(bits & 1),
              found: Boolean(bits & 2),
              sync: Boolean(bits & 4),
              unsaved: Boolean(bits & 8),
              from,
              to,
              similarity,
              x,
            };
          }),
  },
  lines: {
    default: 40,
    key: "n",
    fastChanging: true,
    encode: (value) => String(value),
    decode: (value) => Math.max(Number(value) || 40, 5),
  },
  busy: {
    default: false,
    key: "y",
    encode: (value) => (value ? "1" : "0"),
    decode: (value) => value === "1",
  },
});

// one range of the block "Interface" (BridgeLab.tsx): first and last line, null - not typed (yet)
export type BridgeLabRange = [number | null, number | null];

// tabs of the block "Interface", in the order of their buttons
export const BRIDGE_LAB_TABS = ["edit", "preview", "interface"] as const;

export type BridgeLabTab = (typeof BRIDGE_LAB_TABS)[number];

/**
 * Own hook of the block "Interface" of the tab "Lab" (BridgeLab.tsx).
 *
 *   ?t=lab&ih=3-7,12-12,20-&it=preview
 *
 *   ih  ranges separated with ",", one range "first-last", a number not typed (yet) is empty ("20-", "-5")
 *   it  "preview": <zero-md> shown, "interface": overview of ContentBridge, default "edit": <ace-editor>
 */
export const { useQueryParams: useBridgeLabParams } = createUseQueryParams({
  ranges: {
    default: [] as BridgeLabRange[],
    key: "ih",
    // typed numbers
    fastChanging: true,
    encode: (value) => value.map(([first, last]) => `${first ?? ""}-${last ?? ""}`).join(","),
    // url is user input: anything what is not a number -> not typed
    decode: (value) =>
      value
        .split(",")
        .filter((text) => text.includes("-"))
        .map((text): BridgeLabRange => {
          const [first, last] = text.split("-").map((part) => (/^\d+$/.test(part) ? Number(part) : null));

          return [first, last];
        }),
  },
  tab: {
    default: "edit" as BridgeLabTab,
    key: "it",
    encode: (value) => value,
    // url is user input: unknown tab -> default
    decode: (value) => (BRIDGE_LAB_TABS.includes(value as BridgeLabTab) ? (value as BridgeLabTab) : "edit"),
  },
});

// sub tab of the tab "Snippets": which of the two ways picks the snippets of the table (SearchTab.tsx)
export type SnippetsMode = "filters" | "list";

/**
 * Paths of snippets from the text of the sub tab "list of paths": separated with "," and / or whitespace
 * (also new lines), each once, in the order of the text.
 *
 *   listPaths("css/a.md, node/b.md\ncss/a.md") -> ["css/a.md", "node/b.md"]
 */
export function listPaths(list: string): string[] {
  return [...new Set(list.split(/[\s,]+/).filter(Boolean))];
}

/**
 * Link to the tab "Snippets" opened in the sub tab "list of paths" with the given snippets in the table.
 *
 *   snippetsListUrl(["css/a.md", "node/b.md"]) -> "/pages/.../index.html?t=snippets&s=list&l=css%2Fa.md%2Cnode%2Fb.md"
 */
export function snippetsListUrl(snippets: string[]): string {
  return `${location.pathname}?${new URLSearchParams({ t: "snippets", s: "list", l: snippets.join(",") })}`;
}

// order of the table of the tab "Snippets" by its column "projects", "": not sorted by it
export type ProjectsOrder = "" | "asc" | "desc";

export const { useQueryParams: useSearchParams } = createUseQueryParams({
  mode: {
    default: "filters" as SnippetsMode,
    key: "s",
    encode: (value) => value,
    // url is user input: unknown value -> default
    decode: (value) => (value === "list" ? "list" : "filters"),
  },
  // sub tab "list of paths": content of the textarea as typed, split into paths by listPaths()
  list: { default: "", key: "l", fastChanging: true, encode: (value) => value, decode: (value) => value },
  // snippet opened in the form "edit" (modal of the tab "Snippets"): its path (&e=style/react.md), "" = closed.
  // In the url, so "edit" of a row is a real link: open in a new browser tab gives the page with that form opened
  edit: { default: "", key: "e", encode: (value) => value, decode: (value) => value },
  // text inputs: fastChanging - can change many times a second (Safari limits number of url changes)
  description: { default: "", key: "d", fastChanging: true, encode: (value) => value, decode: (value) => value },
  body: { default: "", key: "b", fastChanging: true, encode: (value) => value, decode: (value) => value },
  path: { default: "", key: "f", fastChanging: true, encode: (value) => value, decode: (value) => value },
  // kept as typed ("node_js typescript"), split into segments only for the request
  dir: { default: "", key: "r", fastChanging: true, encode: (value) => value, decode: (value) => value },
  // checkbox "Not in sync" of the sub tab "filters": only snippets with "in_sync": false are in the table (&ns=1)
  not_in_sync: {
    default: false,
    key: "ns",
    encode: (value) => (value ? "1" : "0"),
    decode: (value) => value === "1",
  },
  // header of the column "projects" pressed: the table is sorted by the number of projects using a snippet
  // instead of by the score (&po=desc | &po=asc), "" = order of the search
  projects_order: {
    default: "" as ProjectsOrder,
    key: "po",
    encode: (value) => value,
    // url is user input: unknown value -> default
    decode: (value) => (value === "asc" || value === "desc" ? value : ""),
  },
  tags: {
    default: [] as string[],
    key: "g",
    // a tag can't contain "," (see ../express/ENDPOINTS.md)
    encode: (value) => value.join(","),
    decode: (value) => value.split(",").filter(Boolean),
  },
  priority: {
    default: DEFAULT_PRIORITY,
    key: "p",
    encode: (value) => value.map((field) => LETTERS[field]).join(""),
    // url is user input: has to be all five criteria, each once. Anything else throws -> default is used
    decode: (value) => {
      const fields = (Object.keys(LETTERS) as Field[]).filter((field) => value.includes(LETTERS[field]));

      if (value.length !== 5 || fields.length !== 5) {
        throw new Error(`priority: >${value}< is not a permutation of ${Object.values(LETTERS).join("")}`);
      }

      return [...value].map((letter) => fields.find((field) => LETTERS[field] === letter) as Field);
    },
  },
});
