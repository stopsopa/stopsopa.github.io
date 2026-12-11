/**
 * State of the UI kept in the url query string ("queryparams-react" skill, the copy of the project:
 * pages/queryparams/), so reload, a shared link and the back button restore it:
 *
 *   ?t=snippets&d=type+stripping&b=strict&r=node_js+typescript&g=node,css&p=gdrb
 *
 *   t  opened tab                (useTabParams)     back button returns to the previous tab
 *   project  name of the project shown in the tab "Project" (useTabParams): ?t=project&project=github.com:owner__repo.git
 *   md  md file of that project opened in the editor of the tab "Project" (useTabParams): &md=AGENTS.md
 *   d  search: description       (useSearchParams)
 *   b  search: body
 *   r  search: dir, as typed
 *   g  search: selected tags
 *   p  search: priority - order of the criteria, one letter each, the same letters as the keys above:
 *      d description, b body, r dir, g tags. "gdrb" = tags, description, dir, body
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

export type Tab = "matcher" | "snippets" | "tags" | "projects" | "project";

const TABS: Tab[] = ["matcher", "snippets", "tags", "projects", "project"];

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

export const { useQueryParams: useSearchParams } = createUseQueryParams({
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
