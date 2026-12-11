/**
 * State of the UI kept in the url query string ("queryparams-react" skill, the copy of the project:
 * pages/queryparams/), so reload, a shared link and the back button restore it:
 *
 *   ?t=snippets&d=type+stripping&b=strict&r=node_js+typescript&g=node,css&p=gdrb
 *
 *   t  opened tab                (useTabParams)     back button returns to the previous tab
 *   project  name of the project shown in the tab "Project" (useTabParams): ?t=project&project=github.com:owner__repo.git
 *   md  md file of that project opened in the editor of the tab "Project" (useTabParams): &md=AGENTS.md
 *   syntax  highlighting of that editor (useEditorParams): &syntax=python. Default (markdown): not in the url
 *   d  search: description       (useSearchParams)
 *   b  search: body
 *   r  search: dir, as typed
 *   g  search: selected tags
 *   p  search: priority - order of the criteria, one letter each, the same letters as the keys above:
 *      d description, b body, r dir, g tags. "gdrb" = tags, description, dir, body
 *   s  sub tab of the tab "Snippets": "filters" (default, the search above) or "list"
 *   l  sub tab "list": paths of snippets separated with "," - only these are in the table
 *      ?t=snippets&s=list&l=css/nesting.md,node_js/strip.md   (built by snippetsListUrl())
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

import type { Field } from "./api.ts";

// default order of the matcher binary (../matcher/MATCHER.md "Score")
export const DEFAULT_PRIORITY: Field[] = ["description", "tags", "dir", "body"];

// letter of a criterion in the "p" param - the same as its own key in the url
const LETTERS: Record<Field, string> = { description: "d", body: "b", dir: "r", tags: "g" };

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
  // text inputs: fastChanging - can change many times a second (Safari limits number of url changes)
  description: { default: "", key: "d", fastChanging: true, encode: (value) => value, decode: (value) => value },
  body: { default: "", key: "b", fastChanging: true, encode: (value) => value, decode: (value) => value },
  // kept as typed ("node_js typescript"), split into segments only for the request
  dir: { default: "", key: "r", fastChanging: true, encode: (value) => value, decode: (value) => value },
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
    // url is user input: has to be all four criteria, each once. Anything else throws -> default is used
    decode: (value) => {
      const fields = (Object.keys(LETTERS) as Field[]).filter((field) => value.includes(LETTERS[field]));

      if (value.length !== 4 || fields.length !== 4) {
        throw new Error(`priority: >${value}< is not a permutation of ${Object.values(LETTERS).join("")}`);
      }

      return [...value].map((letter) => fields.find((field) => LETTERS[field] === letter) as Field);
    },
  },
});
