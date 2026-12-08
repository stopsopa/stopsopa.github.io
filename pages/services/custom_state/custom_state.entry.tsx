/**
 * Playground demonstrating every part of the universal interface from pages/useCustomState.ts:
 *
 *   ready, error, username, userId, get, set, push, del, signIn, signOut   (+ `section` option)
 *   searchByKey, searchByValue, searchObjects                              (tab "search")
 *   fetchMultiple                                                          (tab "search", sub tab "fetchMultiple": list of
 *                                                                           keys, one per line + examples, the same data)
 *
 * The data methods (everything except ready, error, username, userId, signIn, signOut) are THE INTERFACE
 * `CustomState` from pages/customState/interface.ts - the same ones node gets from pages/cliCustomState.ts.
 * Docs: pages/CUSTOM_STATE_REACT.md (usage), pages/CUSTOM_STATE_CLI.md (node), pages/CUSTOM_STATE_DESIGN.md (how it is built).
 * This page has to be updated in the same change as the interface (rules: pages/CUSTOM_STATE_REACT.md, "Keep in sync").
 *
 * Purpose:
 * - reference of how a component should consume useCustomState (nothing here is specific to firebase)
 * - manual test bench when the underlying implementation is changed in pages/useCustomState.ts -
 *   if everything on this page still works then other apps should work too
 *
 * How it works:
 * 1. status panel is rendered always - shows lifecycle: ready false -> (authentication) -> true -> signOut -> false
 * 2. when ready: form with "key" and "data" + buttons calling get/set/push/del
 * 3. every call lands in the log with exact code of the call and with what it returned
 * 4. after every call the whole section is fetched again (get() without key) and rendered as a tree
 *
 * All data lands under section "custom_state_demo", so it can't damage data of other apps.
 *
 * Second tab "search" (component SearchDemo) - searchByKey, searchByValue, searchObjects:
 * 1. button "create preset data" overwrites whole section "search_demo" with deterministic data
 *    (seeded generator, so always the same): { strings: Record<string, string>, obj: Record<string, Person> }
 * 2. two sub tabs, each with own form and own example buttons populating it:
 *    "searchByKey / searchByValue" (key + pattern) and "searchObjects" (key + pattern + field), both with "case sensitive"
 * 3. found paths are listed, click on a path memorises it and loads its value with get(path)
 * 4. memorised path can be used as key for get / set / del - proof that returned paths are valid keys
 *
 * Third tab "list / count" (component ListDemo) - list (cursor pagination) and count, on the same preset data
 * as tab "search" (section "search_demo", button "create preset data" is there too):
 * 1. sub tab "list (pagination)": key + limit + reverse, buttons first page (+ count() for "page x of y") / next / previous
 *    driven by cursors `next` / `prev` returned by the previous call, examples populating the form
 * 2. sub tab "count": key + count(), examples (collection, object, primitive, root of the section)
 * 3. right column: current page (items, cursors), result of count, exact code of the last call
 *
 * Tabs: pages/tabs/Tabs.tsx (React mode of vanilla-tabs skill). Each tab uses its own section = its own useCustomState().
 * Second and third tab are lazy, so their hook is mounted when the tab is opened (authentication is already done by the first one).
 *
 * Which tab / sub tab is open lives in the url (queryparams skill, pages/queryparams/) - reload, share, back button work:
 *   ?t=search&s=objects     main tab "search", its sub tab "searchObjects"
 *   ?t=list&l=count         main tab "list / count", its sub tab "count"
 * Values of the forms are not in the url. Plan / notes of this page: pages/services/custom_state/PLAN.md
 *
 * Under every part of the demo there is a read only code snippet (<ace-editor>, ace-editor-web-component skill,
 * loaded by index.html - component Snippet below): how to do the same in own code - imports, type of the section,
 * hook, gate, the call. Parameters in it are the CURRENT values of the form / of the last call and follow them live
 * (e.g. list: "first page" shows the executed call, "next" updates it with the new cursor).
 * Every snippet ends with a short commented reminder how to get the same data methods in node (pages/cliCustomState.ts).
 */
import React, { createElement, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import useCustomState from "../../useCustomState";
import type { StateKey, UseCustomStateReturn, ListOptions, ListResult } from "../../useCustomState";
import { createUseQueryParams } from "../../queryparams/react/useQueryParams.ts";
import CustomStateGate from "../../CustomStateGate";
import { Tabs, Tab } from "../../tabs/Tabs";
import { getParts } from "../generator/index";
import "../../tabs/vanilla-tabs.css";
import "./custom_state.entry.css";

const section = "custom_state_demo";

/**
 * Navigation state of the whole page in the url (only tabs, not values of the forms):
 *   ?t=  main tab              basic (default) | search | list
 *   ?s=  sub tab of "search"   keyvalue (default) | objects | fetch
 *   ?l=  sub tab of "list"     list (default) | count
 * Default is not written to the url. history: "push" - back button of the browser returns to the previous tab.
 * Order of values = order of tabs on the screen (index of the tab = index in the list).
 */
const mainTabs = ["basic", "search", "list"] as const;

const searchTabs = ["keyvalue", "objects", "fetch"] as const;

const listTabs = ["list", "count"] as const;

// param holding name of the open tab - anything unknown in the url falls back to the first tab
const tabParam = <T extends string>(key: string, values: readonly T[]) => ({
  default: values[0],
  key,
  history: "push" as const,
  encode: (value: T) => value,
  decode: (value: string): T => (values.includes(value as T) ? (value as T) : values[0]),
});

const { useQueryParams: useTabs } = createUseQueryParams({
  tab: tabParam("t", mainTabs),
  searchTab: tabParam("s", searchTabs),
  listTab: tabParam("l", listTabs),
});

interface DemoTodo {
  text: string;
  done: boolean;
}

/**
 * Type of the whole tree stored in the section - passed to useCustomState<DemoState>().
 * get/set/push are typed from it by the key, see typedExample() below.
 *
 * Index signature is here only because this playground accepts any key typed into the form -
 * normal page/service shouldn't have it, describe exactly what you store.
 */
interface DemoState {
  todos?: Record<string, DemoTodo>;
  settings?: { ui?: { theme?: string } };
  [key: string]: any;
}

interface LogEntry {
  time: string;
  call: string;
  result?: any;
  error?: string;
}

// presets filling the form, to show typical shapes of key and data
const presets: { label: string; key: string; data: string }[] = [
  { label: "collection item", key: "todos", data: `{"text": "Buy bread", "done": false}` },
  { label: "nested key", key: "settings/ui/theme", data: `"dark"` },
  { label: "root of the section", key: "", data: `{"hello": "world"}` },
];

const json = (value: any) => JSON.stringify(value, null, 4);

// type of the section as text for the snippets - the same as interfaces DemoState / SearchState in this file
const stateTypeCode = {
  DemoState: `interface DemoTodo {
  text: string;
  done: boolean;
}

interface DemoState {
  todos?: Record<string, DemoTodo>;
  settings?: { ui?: { theme?: string } };
}`,
  SearchState: `interface Person {
  name: string;
  surname: string;
  age: number;
  man: boolean;
}

interface SearchState {
  strings?: Record<string, string>;
  obj?: Record<string, Person>;
}`,
};

// what exists only in the react port (session) - everything else is a data method available also in node
const sessionMembers = ["ready", "error", "username", "userId", "signIn", "signOut"];

/**
 * Complete snippet: imports + type of the section + hook + gate + body (the calls)
 * + commented footer: the same data methods in node (pages/cliCustomState.ts), skipped when no data method is used.
 *   members - what is taken from the hook besides ready / error / signIn (always there, the gate needs them)
 */
const snippet = (o: { state: keyof typeof stateTypeCode; section: string; members: string[]; body: string[] }) => {
  const always = ["ready", "error", "signIn"];

  const members = [...always, ...o.members.filter((member) => !always.includes(member))];

  const dataMembers = o.members.filter((member) => !sessionMembers.includes(member));

  const nodeFooter = dataMembers.length
    ? [
        ``,
        `// ---- the same in node (script / cli), no React, no ready / signIn - full docs: pages/CUSTOM_STATE_CLI.md ----`,
        `// import cliCustomState from "./pages/cliCustomState.ts"; // run: node --env-file .env my-script.ts`,
        `//`,
        `// const state = await cliCustomState<${o.state}>({ section: ${JSON.stringify(o.section)} });`,
        `// try {`,
        `//   ${dataMembers.map((member) => `state.${member}(...)`).join(", ")} - identical arguments and results`,
        `// } finally {`,
        `//   await state.close(); // without it node doesn't exit`,
        `// }`,
        `// from shell: pages/databases/firebase/cli.ts (pages/databases/firebase/cli.md)`,
      ]
    : [];

  return [
    `// path from your *.entry.tsx to pages/useCustomState.ts and pages/CustomStateGate.tsx`,
    `import useCustomState from "../../useCustomState";`,
    `import CustomStateGate from "../../CustomStateGate";`,
    ``,
    stateTypeCode[o.state],
    ``,
    `// inside of a React component:`,
    `const { ${members.join(", ")} } = useCustomState<${o.state}>({ section: ${JSON.stringify(o.section)} });`,
    ``,
    `if (error || !ready) {`,
    `  return <CustomStateGate ready={ready} error={error} signIn={signIn} />;`,
    `}`,
    ``,
    `// methods work only when ready === true: event handlers, or useEffect(() => { if (ready) ... }, [ready])`,
    `// (called earlier they reject with "not authenticated yet")`,
    ...o.body,
    ...nodeFooter,
  ].join("\n");
};

// value as js code for the snippets: undefined stays undefined (JSON.stringify would return undefined, not a string)
const js = (value: any) => (value === undefined ? "undefined" : JSON.stringify(value));

// object literal without undefined fields: { limit: 5, after: "abc" }, nothing left -> {}
const literal = (o: Record<string, any>) => {
  const parts = Object.entries(o)
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => `${key}: ${JSON.stringify(value)}`);

  return parts.length ? `{ ${parts.join(", ")} }` : "{}";
};

// text of a json field for the snippets: compact json, or the raw text marked as invalid
const jsonCode = (text: string) => {
  try {
    return JSON.stringify(JSON.parse(text));
  } catch (e) {
    return `/* not valid json: */ ${JSON.stringify(text)}`;
  }
};

/**
 * Read only code block, `code` is reactive - every change updates the editor (live parameters).
 * <ace-editor> created with createElement, not JSX: no JSX typing of the custom element needed.
 * no-gcp-css: styles of gcp-css don't reach inside of the editor.
 */
const Snippet = ({ code, testid }: { code: string; testid: string }) => (
  <div className="cs-snippet no-gcp-css">
    {createElement("ace-editor", { lang: "typescript", readonly: "", value: code, "data-testid": testid })}
  </div>
);

// first tab: status + get/set/push/del + signIn/signOut
const BasicDemo = () => {
  const { ready, error, username, userId, get, set, push, del, signIn, signOut } = useCustomState<DemoState>({
    section,
  });

  /**
   * Demonstrates typing by the key (keys known in compile time) - hover over variables in the editor.
   * The form below uses keys known only in runtime, so there everything is `any`.
   */
  const typedExample = async () => {
    // data has to be DemoTodo, returns generated key
    const id = await push({ key: "todos", data: { text: "typed todo", done: false } });

    // DemoTodo | null
    const todo = await get(`todos/${id}`);

    if (todo) {
      // array form of the key, data has to be DemoTodo
      await set({ key: ["todos", id], data: { ...todo, done: !todo.done } });
    }

    // Record<string, DemoTodo> | undefined | null
    return get("todos");
  };

  const [keyText, setKeyText] = useState("todos");

  const [asArray, setAsArray] = useState(false);

  const [dataText, setDataText] = useState(presets[0].data);

  const [tree, setTree] = useState<any>(undefined);

  const [log, setLog] = useState<LogEntry[]>([]);

  /**
   * Key from the form in the shape which goes to the interface:
   * empty -> undefined (root of the section)
   * "a/b" -> "a/b" or ["a", "b"] (both forms are equal, checkbox decides which one is sent)
   */
  const buildKey = (): StateKey | undefined => {
    const trimmed = keyText.trim();

    if (trimmed === "") {
      return undefined;
    }

    if (asArray) {
      return trimmed.split("/").filter(Boolean);
    }

    return trimmed;
  };

  const addLog = (entry: Omit<LogEntry, "time">) => {
    setLog((list) => [{ time: new Date().toISOString().substring(11, 23), ...entry }, ...list]);
  };

  const refreshTree = async () => {
    setTree(await get());
  };

  /**
   * Executes one call of the interface, logs it and refreshes the tree
   */
  const run = async (call: string, fn: () => Promise<any>, refresh = true) => {
    try {
      const result = await fn();

      addLog({ call, result });
    } catch (e: any) {
      addLog({ call, error: String(e?.message || e) });
    }

    if (refresh) {
      try {
        await refreshTree();
      } catch (e: any) {
        addLog({ call: "get()", error: String(e?.message || e) });
      }
    }
  };

  /**
   * Parses "data" field of the form, returns { ok: false } when it is not valid json
   */
  const parseData = (): { ok: boolean; data?: any } => {
    try {
      return { ok: true, data: JSON.parse(dataText) };
    } catch (e: any) {
      addLog({ call: "JSON.parse(data)", error: String(e?.message || e) });

      return { ok: false };
    }
  };

  // Ready gate: touch the data only when interface says it is ready
  useEffect(() => {
    if (ready) {
      refreshTree();
    } else {
      setTree(undefined);
    }
  }, [ready]);

  const key = buildKey();

  const keyCode = key === undefined ? "" : JSON.stringify(key);

  return (
    <div className="cs-demo cs-columns gcp-css">
      {/* left column: controls */}
      <div className="cs-left">
        <section data-testid="status-panel">
          <h2>status</h2>
          <table>
            <tbody>
              <tr>
                <td>section</td>
                <td data-testid="status-section">{section}</td>
                <td>option of the hook - root of the tree for this app, all keys are relative to it</td>
              </tr>
              <tr>
                <td>ready</td>
                <td data-testid="status-ready" className={ready ? "cs-yes" : "cs-no"}>
                  {String(ready)}
                </td>
                <td>false during authentication and after signOut(), true when methods can be used</td>
              </tr>
              <tr>
                <td>username</td>
                <td data-testid="status-username">{String(username)}</td>
                <td>human readable name of the user, undefined when not ready</td>
              </tr>
              <tr>
                <td>userId</td>
                <td data-testid="status-userid">{String(userId)}</td>
                <td>stable unique id of the user, undefined when not ready</td>
              </tr>
              <tr>
                <td>error</td>
                <td data-testid="status-error" className={error ? "cs-no" : ""}>
                  <pre>{json(error)}</pre>
                </td>
                <td>false when there is no error</td>
              </tr>
            </tbody>
          </table>
          <div className="cs-buttons">
            <button type="button" onClick={() => run("signIn()", signIn, false)} data-testid="button-signin">
              signIn()
            </button>
            <button
              type="button"
              className="secondary"
              onClick={() => run("signOut()", signOut, false)}
              data-testid="button-signout"
            >
              signOut()
            </button>
          </div>
          <Snippet
            testid="snippet-status"
            code={snippet({
              state: "DemoState",
              section,
              members: ["username", "userId", "signOut"],
              body: [
                `console.log(username); // ${js(username)}`,
                `console.log(userId); // ${js(userId)}`,
                `console.log(error); // ${error ? "error object - see the table above" : "false"}`,
                ``,
                `await signOut(); // ready -> false, the gate shows "Sign in" button`,
                `await signIn(); // authentication again, ready -> true`,
              ],
            })}
          />
        </section>

        {ready ? (
          <section data-testid="operations-panel">
            <h2>operations</h2>
            <div className="cs-buttons">
              <span>presets:</span>
              {presets.map((preset, i) => (
                <button
                  type="button"
                  className="secondary"
                  key={preset.label}
                  onClick={() => {
                    setKeyText(preset.key);
                    setDataText(preset.data);
                  }}
                  data-testid={`button-preset-${i}`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
            {/* gcp-css: control first, label directly after it, placeholder must not be empty */}
            <div className="input-wrapper">
              <input
                type="text"
                id="cs-key"
                placeholder=" "
                aria-describedby="cs-key-helper"
                value={keyText}
                onChange={(e) => setKeyText(e.target.value)}
                data-testid="input-key"
              />
              <label htmlFor="cs-key">key</label>
              <div className="helper-text" id="cs-key-helper">
                segments separated with "/", empty = root of the section
              </div>
            </div>
            <div className="checkbox-wrapper">
              <input
                type="checkbox"
                id="cs-key-as-array"
                checked={asArray}
                onChange={(e) => setAsArray(e.target.checked)}
                data-testid="checkbox-key-as-array"
              />
              <label htmlFor="cs-key-as-array">send key as array</label>
              <div className="helper-text">
                the same effect, just another form: <code>{keyCode || "undefined"}</code>
              </div>
            </div>
            <div className="input-wrapper">
              <textarea
                id="cs-data"
                placeholder=" "
                aria-describedby="cs-data-helper"
                value={dataText}
                onChange={(e) => setDataText(e.target.value)}
                rows={5}
                data-testid="textarea-data"
              />
              <label htmlFor="cs-data">data (json)</label>
              <div className="helper-text" id="cs-data-helper">
                used by set and push
              </div>
            </div>
            <div className="cs-buttons">
              <button type="button" onClick={() => run(`get(${keyCode})`, () => get(key))} data-testid="button-get">
                get
              </button>
              <button
                type="button"
                onClick={() => {
                  const parsed = parseData();

                  if (parsed.ok) {
                    run(`set({ key: ${keyCode || "undefined"}, data: ${JSON.stringify(parsed.data)} })`, () =>
                      set({ key, data: parsed.data })
                    );
                  }
                }}
                data-testid="button-set"
              >
                set
              </button>
              <button
                type="button"
                onClick={() => {
                  const parsed = parseData();

                  if (parsed.ok) {
                    run(`push({ key: ${keyCode || "undefined"}, data: ${JSON.stringify(parsed.data)} })`, () =>
                      push({ key, data: parsed.data })
                    );
                  }
                }}
                data-testid="button-push"
              >
                push
              </button>
              <button
                type="button"
                className="secondary"
                onClick={() => run(`del(${keyCode})`, () => del(key))}
                data-testid="button-del"
              >
                del
              </button>
              <button
                type="button"
                className="secondary"
                onClick={() => run("typedExample() /* push + get + set + get, all typed by key */", typedExample)}
                data-testid="button-typed-example"
              >
                typed example
              </button>
            </div>
            <ul>
              <li>get - returns value or whole subtree from under the key (null when nothing there)</li>
              <li>set - overwrites everything under the key with data</li>
              <li>push - adds data as new child of the key, returns generated key of that child</li>
              <li>del - removes the key with whole subtree</li>
            </ul>
            <Snippet
              testid="snippet-operations"
              code={snippet({
                state: "DemoState",
                section,
                members: ["get", "set", "push", "del"],
                body: [
                  `// key from the form (${asArray ? "array" : "string"} form - "a/b" and ["a", "b"] mean the same)`,
                  `const key = ${keyCode || "undefined"};`,
                  ``,
                  `const value = await get(key); // null when nothing is there`,
                  `await set({ key, data: ${jsonCode(dataText)} }); // overwrites everything under the key`,
                  `const id = await push({ key, data: ${jsonCode(
                    dataText
                  )} }); // new child, returns its generated key`,
                  `await del(key); // removes the key with the whole subtree`,
                  ...(log[0] ? [``, `// last call:`, `await ${log[0].call};`] : []),
                ],
              })}
            />
          </section>
        ) : (
          <section data-testid="connecting-screen">
            <h2>not ready</h2>
            <div>
              Authentication in progress or signed out. Data methods (get, set, push, del...) reject with "not
              authenticated yet" until ready: true.
            </div>
          </section>
        )}
      </div>

      {/* right column: what there is to show */}
      <div className="cs-right">
        {ready && (
          <section data-testid="tree-panel">
            <h2 className="cs-heading">
              whole section - get()
              <button
                type="button"
                className="secondary"
                onClick={() => run("get()", () => get())}
                data-testid="button-refresh-tree"
              >
                refresh
              </button>
            </h2>
            <pre className="cs-scroll" data-testid="tree">
              {json(tree)}
            </pre>
            <Snippet
              testid="snippet-tree"
              code={snippet({
                state: "DemoState",
                section,
                members: ["get"],
                body: [`const whole = await get(); // no key = the whole section`],
              })}
            />
          </section>
        )}

        <section data-testid="log-panel">
          <h2 className="cs-heading">
            log of calls
            <button type="button" className="secondary" onClick={() => setLog([])} data-testid="button-clear-log">
              clear
            </button>
          </h2>
          {log.map((entry, i) => (
            <div key={`${entry.time}-${i}`} className="cs-log-entry" data-testid="log-entry">
              <div>
                <span>{entry.time}</span> <code>await {entry.call}</code>
              </div>
              {entry.error === undefined ? (
                <pre>returned: {entry.result === undefined ? "undefined" : json(entry.result)}</pre>
              ) : (
                <pre className="cs-no">error: {entry.error}</pre>
              )}
            </div>
          ))}
        </section>
      </div>
    </div>
  );
};

const searchSection = "search_demo";

interface Person {
  name: string;
  age: number;
  surname: string;
  man: boolean;
}

/**
 * Type of the whole tree stored in section "search_demo" - structure designed for testing search:
 * strings - flat map string -> string (searchByKey, searchByValue)
 * obj     - collection of objects (searchObjects, searchByValue against numbers and booleans)
 */
interface SearchState {
  strings?: Record<string, string>;
  obj?: Record<string, Person>;
}

type SearchMethod = "searchByKey" | "searchByValue" | "searchObjects";

type SearchFormName = "keyvalue" | "objects";

// values of one search form, each sub tab keeps its own
interface SearchFormValues {
  key: string;
  // used only by searchObjects
  field: string;
  pattern: string;
  caseSensitive: boolean;
}

/**
 * Sub tabs of "2. search", one form each:
 * keyvalue - searchByKey + searchByValue: key + pattern
 * objects  - searchObjects: key + pattern + field
 */
const searchForms: { name: SearchFormName; label: string; methods: SearchMethod[]; withField: boolean }[] = [
  {
    name: "keyvalue",
    label: "searchByKey / searchByValue",
    methods: ["searchByKey", "searchByValue"],
    withField: false,
  },
  { name: "objects", label: "searchObjects", methods: ["searchObjects"], withField: true },
];

const searchMethods: Record<SearchMethod, { testid: string; description: string }> = {
  searchByKey: {
    testid: "button-search-by-key",
    description: "paths of all nodes whose key name matches the pattern",
  },
  searchByValue: {
    testid: "button-search-by-value",
    description: "paths of all strings, numbers and booleans (compared as text) matching the pattern",
  },
  searchObjects: {
    testid: "button-search-objects",
    description: "paths of all objects whose field matches the pattern (path of the object, not the field)",
  },
};

/**
 * Examples populating the search form (key, pattern and optionally field) - they don't run anything and don't touch
 * "case sensitive" checkbox: press one of the search buttons, flip the checkbox, press again.
 * Every example returns less, but still something, when case sensitive ("off: 5, on: 3" in the hint) -
 * that is what the fixed mixed case elements of the preset data are for (see buildSearchPreset()).
 * Max 4 per sub tab. Examples with `field` land in sub tab "searchObjects", the rest in "searchByKey / searchByValue".
 */
const patternExamples: { key: string; field?: string; pattern: string; hint: string }[] = [
  { key: "strings", pattern: "great%", hint: "searchByKey: off 5, on 3 | searchByValue: off 4, on 1" },
  { key: "strings", pattern: "Great%", hint: "searchByKey: off 5, on 1 | searchByValue: off 4, on 2" },
  { key: "strings", pattern: "%tesla", hint: "searchByKey: off 2, on 1" },
  { key: "strings", pattern: "% Wu", hint: "searchByValue: off 4, on 3" },
  { key: "obj", field: "name", pattern: "qui%", hint: "searchObjects: off 5 (Quizzical + 4 x quirky), on 1" },
  { key: "obj", field: "name", pattern: "Quirky", hint: "exact - searchObjects: off 4, on 2" },
  { key: "obj", field: "surname", pattern: "%son", hint: "searchObjects: off 3, on 2" },
  { key: "obj", field: "surname", pattern: "JOHN%", hint: "searchObjects: off 3, on 1" },
];

// Mulberry32 PRNG - the same as in pages/services/generator/index.html, seeded so preset data is always the same
function mulberry32(a: number) {
  return function () {
    let t = (a += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const capitalise = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/**
 * Deterministic content of section "search_demo" (words from pages/services/generator/index.ts):
 *
 *   strings: { "focused_turing": "Brave Tesla", ... }                                      30 elements
 *   obj:     { "person_01": { name: "Happy", surname: "Curie", age: 42, man: false }, ... } 15 elements
 *
 * Generated keys are lowercase and generated values are Capitalised.
 * On top of that few fixed (not generated) elements with deliberately mixed case of the same words
 * (great / Great / GREAT, wu / Wu, quirky / Quirky / QUIRKY, johnson / Johnson / JOHNSON):
 * thanks to them the same pattern returns less, but not nothing, when search is case sensitive - see patternExamples.
 * When changing anything here verify numbers in hints of patternExamples.
 */
function buildSearchPreset(): SearchState {
  const rng = mulberry32(20261202);

  const strings: Record<string, string> = {
    focused_turing: "Brave Tesla",
    Great_Tesla: "great Wu",
    GREAT_tesla: "GREAT wu",
  };

  // 30 generated + 3 fixed
  while (Object.keys(strings).length < 33) {
    const k = getParts(rng);

    const v = getParts(rng);

    strings[`${k.l}_${k.r}`] = `${capitalise(v.l)} ${capitalise(v.r)}`;
  }

  const obj: Record<string, Person> = {
    person_00: { name: "John", surname: "Johnson", age: 25, man: true },
    person_16: { name: "QUIRKY", surname: "johnson", age: 23, man: true },
    person_17: { name: "quirky", surname: "JOHNSON", age: 30, man: false },
  };

  for (let i = 1; i <= 15; i += 1) {
    const { l, r } = getParts(rng);

    obj[`person_${String(i).padStart(2, "0")}`] = {
      name: capitalise(l),
      surname: capitalise(r),
      age: 18 + Math.floor(rng() * 60),
      man: rng() < 0.5,
    };
  }

  return { strings, obj };
}

// second tab: searchByKey / searchByValue / searchObjects against preset data + use of found path
const SearchDemo = () => {
  const { ready, error, get, set, del, fetchMultiple, searchByKey, searchByValue, searchObjects, signIn } =
    useCustomState<SearchState>({
      section: searchSection,
    });

  // open sub tab in the url (?s=)
  const { params: tabs, setParam: setTab } = useTabs();

  /**
   * Demonstrates typing of search (keys known in compile time) - hover over variables in the editor.
   * The form below uses values known only in runtime, so there `field` is just string.
   */
  const typedSearchExample = async () => {
    // field can be only "name" | "age" | "surname" | "man" - try "nam" or key "strings" (no objects there): compile error
    const [path] = await searchObjects("obj", "surname", "%a%");

    // path is relative to the section, so it is valid key
    return path === undefined ? null : get(path);
  };

  // values of both search forms (sub tabs), independent from each other
  const [forms, setForms] = useState<Record<SearchFormName, SearchFormValues>>({
    keyvalue: { key: "strings", field: "", pattern: "%tur%", caseSensitive: false },
    objects: { key: "obj", field: "name", pattern: "jo%", caseSensitive: false },
  });

  // result of the last search, undefined = nothing searched yet
  const [paths, setPaths] = useState<string[] | undefined>(undefined);

  // memorised path picked from the results ("" is valid: root of the section), undefined = nothing picked
  const [selected, setSelected] = useState<string | undefined>(undefined);

  const [valueText, setValueText] = useState("");

  // keys of the last fetchMultiple paired with returned values, undefined = nothing fetched yet
  const [rows, setRows] = useState<FetchRow[] | undefined>(undefined);

  const [tree, setTree] = useState<any>(undefined);

  const [last, setLast] = useState<Omit<LogEntry, "time"> | undefined>(undefined);

  /**
   * Executes one call of the interface, shows it in "last call" and optionally refreshes the tree.
   * Returns what the call returned, undefined on error.
   */
  const run = async (call: string, fn: () => Promise<any>, refresh = false) => {
    try {
      const result = await fn();

      setLast({ call, result });

      if (refresh) {
        setTree(await get());
      }

      return result;
    } catch (e: any) {
      setLast({ call, error: String(e?.message || e) });
    }
  };

  // Ready gate: touch the data only when interface says it is ready
  useEffect(() => {
    if (ready) {
      get().then(setTree);
    } else {
      setTree(undefined);
    }
  }, [ready]);

  if (error || !ready) {
    return <CustomStateGate ready={ready} error={error} signIn={signIn} />;
  }

  const selectedCode = selected ? JSON.stringify(selected) : "undefined";

  // always recreates everything: set() on the root overwrites whole section, whatever was changed or removed
  const createPreset = async () => {
    const data = buildSearchPreset();

    await run("set({ data: buildSearchPreset() })", () => set({ data }), true);

    setPaths(undefined);

    setSelected(undefined);

    setRows(undefined);
  };

  // runs one of the search methods with values of the form it was pressed in
  const search = async (method: SearchMethod, p: SearchFormValues) => {
    // empty -> undefined (whole section)
    const k = p.key.trim() || undefined;

    const kCode = JSON.stringify(k) || "undefined";

    const opt = p.caseSensitive ? { caseSensitive: true } : undefined;

    const optCode = p.caseSensitive ? ", { caseSensitive: true }" : "";

    if (method === "searchObjects") {
      setPaths(
        await run(`searchObjects(${kCode}, ${JSON.stringify(p.field)}, ${JSON.stringify(p.pattern)}${optCode})`, () =>
          searchObjects(k, p.field, p.pattern, opt)
        )
      );
    } else {
      setPaths(
        await run(`${method}(${kCode}, ${JSON.stringify(p.pattern)}${optCode})`, () =>
          method === "searchByKey" ? searchByKey(k, p.pattern, opt) : searchByValue(k, p.pattern, opt)
        )
      );
    }
  };

  // memorises the path and loads what is under it
  const selectPath = async (path: string, refresh = false) => {
    setSelected(path);

    const value = await run(`get(${path ? JSON.stringify(path) : ""})`, () => get(path || undefined), refresh);

    setValueText(json(value) ?? "");
  };

  const writeSelected = async () => {
    let data: any;

    try {
      data = JSON.parse(valueText);
    } catch (e: any) {
      setLast({ call: "JSON.parse(value)", error: String(e?.message || e) });

      return;
    }

    await run(
      `set({ key: ${selectedCode}, data: ${JSON.stringify(data)} })`,
      () => set({ key: selected || undefined, data }),
      true
    );
  };

  const deleteSelected = async () => {
    await run(`del(${selected ? selectedCode : ""})`, () => del(selected || undefined), true);

    setSelected(undefined);

    setPaths(undefined);
  };

  return (
    <div className="cs-demo cs-columns gcp-css">
      {/* left column: controls */}
      <div className="cs-left">
        <section data-testid="search-preset-panel">
          <h2>1. preset data</h2>
          <div className="cs-buttons">
            <button type="button" onClick={createPreset} data-testid="button-search-create-preset">
              create preset data
            </button>
            <span>
              overwrites whole section <code>{searchSection}</code> - always the same data, press again to restore
            </span>
          </div>
          <Snippet
            testid="snippet-search-preset"
            code={snippet({
              state: "SearchState",
              section: searchSection,
              members: ["set"],
              body: [
                `// buildSearchPreset() - see custom_state.entry.tsx: deterministic { strings, obj }`,
                `await set({ data: buildSearchPreset() }); // no key = overwrites the whole section`,
              ],
            })}
          />
        </section>

        <section data-testid="search-panel">
          <h2>2. search / fetchMultiple</h2>
          {/* one sub tab per form (see searchForms), ids and data-testid are suffixed with name of the form */}
          {/* controlled by the url (?s=): order of searchTabs = order of sub tabs below */}
          <Tabs
            backgroundColor="white"
            index={searchTabs.indexOf(tabs.searchTab)}
            onChange={(i) => setTab("searchTab", searchTabs[i])}
          >
            {searchForms.map((f) => {
              const v = forms[f.name];

              const update = (patch: Partial<SearchFormValues>) =>
                setForms((all) => ({ ...all, [f.name]: { ...all[f.name], ...patch } }));

              return (
                <Tab key={f.name} label={<span data-testid={`tab-search-${f.name}`}>{f.label}</span>}>
                  {/* gcp-css: control first, label directly after it, placeholder must not be empty */}
                  <div className="input-wrapper">
                    <input
                      type="text"
                      id={`cs-search-key-${f.name}`}
                      placeholder=" "
                      aria-describedby={`cs-search-key-helper-${f.name}`}
                      value={v.key}
                      onChange={(e) => update({ key: e.target.value })}
                      data-testid={`input-search-key-${f.name}`}
                    />
                    <label htmlFor={`cs-search-key-${f.name}`}>key</label>
                    <div className="helper-text" id={`cs-search-key-helper-${f.name}`}>
                      where to start, everything below it is searched (any depth), empty = whole section
                    </div>
                  </div>
                  {/* fields on the left, examples populating the form on the right */}
                  <div className="cs-pattern-row">
                    <div className="cs-pattern-fields">
                      <div className="input-wrapper">
                        <input
                          type="text"
                          id={`cs-search-pattern-${f.name}`}
                          placeholder=" "
                          aria-describedby={`cs-search-pattern-helper-${f.name}`}
                          value={v.pattern}
                          onChange={(e) => update({ pattern: e.target.value })}
                          data-testid={`input-search-pattern-${f.name}`}
                        />
                        <label htmlFor={`cs-search-pattern-${f.name}`}>pattern</label>
                        <div className="helper-text" id={`cs-search-pattern-helper-${f.name}`}>
                          % = anything: %abc% anywhere, abc% prefix, %abc suffix, abc exact
                        </div>
                      </div>
                      {f.withField && (
                        <div className="input-wrapper">
                          <input
                            type="text"
                            id="cs-search-field"
                            placeholder=" "
                            aria-describedby="cs-search-field-helper"
                            value={v.field}
                            onChange={(e) => update({ field: e.target.value })}
                            data-testid="input-search-field"
                          />
                          <label htmlFor="cs-search-field">field</label>
                          <div className="helper-text" id="cs-search-field-helper">
                            name of the field of the object: name, surname, age, man
                          </div>
                        </div>
                      )}
                    </div>
                    <div className="cs-pattern-examples" data-testid={`search-pattern-examples-${f.name}`}>
                      {patternExamples
                        .filter((example) => Boolean(example.field) === f.withField)
                        .map((example, i) => (
                          <div key={i}>
                            <button
                              type="button"
                              className="secondary"
                              onClick={() =>
                                update({
                                  key: example.key,
                                  pattern: example.pattern,
                                  field: example.field || "",
                                })
                              }
                              data-testid={`button-search-pattern-example-${f.name}-${i}`}
                            >
                              {example.pattern}
                            </button>
                            <span>
                              key: {example.key || "(whole section)"}
                              {example.field ? `, field: ${example.field}` : ""} - case sensitive {example.hint}
                            </span>
                          </div>
                        ))}
                    </div>
                  </div>
                  <div className="checkbox-wrapper">
                    <input
                      type="checkbox"
                      id={`cs-search-case-${f.name}`}
                      checked={v.caseSensitive}
                      onChange={(e) => update({ caseSensitive: e.target.checked })}
                      data-testid={`checkbox-search-case-sensitive-${f.name}`}
                    />
                    <label htmlFor={`cs-search-case-${f.name}`}>case sensitive</label>
                  </div>
                  <div className="cs-buttons">
                    {f.methods.map((method) => (
                      <button
                        type="button"
                        key={method}
                        onClick={() => search(method, v)}
                        data-testid={searchMethods[method].testid}
                      >
                        {method}
                      </button>
                    ))}
                    {f.withField && (
                      <button
                        type="button"
                        className="secondary"
                        onClick={async () =>
                          setValueText(
                            json(await run("typedSearchExample() /* searchObjects + get */", typedSearchExample)) ?? ""
                          )
                        }
                        data-testid="button-search-typed-example"
                      >
                        typed example
                      </button>
                    )}
                  </div>
                  <ul>
                    {f.methods.map((method) => (
                      <li key={method}>
                        {method} - {searchMethods[method].description}
                      </li>
                    ))}
                  </ul>
                  {/* live: values of this form (key, pattern, field, case sensitive) + last call */}
                  <Snippet
                    testid={`snippet-search-${f.name}`}
                    code={snippet({
                      state: "SearchState",
                      section: searchSection,
                      members: f.withField
                        ? ["searchObjects", "fetchMultiple"]
                        : ["searchByKey", "searchByValue", "fetchMultiple"],
                      body: [
                        ...(f.withField
                          ? [
                              `const paths = await searchObjects(${js(v.key.trim() || undefined)}, ${js(v.field)}, ${js(
                                v.pattern
                              )}${v.caseSensitive ? ", { caseSensitive: true }" : ""});`,
                              `// -> ["obj/person_01", ...] paths of the objects (not of the field), relative to the section`,
                              ``,
                              `const people = await fetchMultiple(paths); // Person | null for each path, same order`,
                            ]
                          : [
                              `const keyPaths = await searchByKey(${js(v.key.trim() || undefined)}, ${js(v.pattern)}${
                                v.caseSensitive ? ", { caseSensitive: true }" : ""
                              });`,
                              `const valuePaths = await searchByValue(${js(v.key.trim() || undefined)}, ${js(
                                v.pattern
                              )}${v.caseSensitive ? ", { caseSensitive: true }" : ""});`,
                              `// -> ["strings/...", ...] paths relative to the section - valid keys for get / set / del`,
                              ``,
                              `const values = await fetchMultiple(valuePaths); // same order as the paths`,
                            ]),
                        ...(last ? [``, `// last call:`, `await ${last.call};`] : []),
                      ],
                    })}
                  />
                </Tab>
              );
            })}
            <Tab label={<span data-testid="tab-search-fetch-multiple">fetchMultiple</span>}>
              <FetchMultipleForm
                fetchMultiple={fetchMultiple}
                searchObjects={searchObjects}
                run={run}
                paths={paths}
                setRows={setRows}
              />
            </Tab>
          </Tabs>
        </section>

        <section data-testid="search-use-path-panel">
          <h2>3. use memorised path as key</h2>
          {selected === undefined ? (
            <div>nothing memorised yet - search and click one of found paths on the right</div>
          ) : (
            <>
              <div>
                memorised path: <code data-testid="search-selected-path">{selected || "(root of the section)"}</code>
              </div>
              <div className="input-wrapper">
                <textarea
                  id="cs-search-value"
                  placeholder=" "
                  aria-describedby="cs-search-value-helper"
                  value={valueText}
                  onChange={(e) => setValueText(e.target.value)}
                  rows={6}
                  data-testid="textarea-search-value"
                />
                <label htmlFor="cs-search-value">value (json)</label>
                <div className="helper-text" id="cs-search-value-helper">
                  loaded with get(path), edit it and press set to write it back under the same path
                </div>
              </div>
              <div className="cs-buttons">
                <button type="button" onClick={() => selectPath(selected)} data-testid="button-search-path-get">
                  get
                </button>
                <button type="button" onClick={writeSelected} data-testid="button-search-path-set">
                  set
                </button>
                <button
                  type="button"
                  className="secondary"
                  onClick={deleteSelected}
                  data-testid="button-search-path-del"
                >
                  del
                </button>
              </div>
              <Snippet
                testid="snippet-search-path"
                code={snippet({
                  state: "SearchState",
                  section: searchSection,
                  members: ["get", "set", "del"],
                  body: [
                    `const path = ${selectedCode}; // returned by one of the search methods`,
                    ``,
                    `const value = await get(path);`,
                    `await set({ key: path, data: ${jsonCode(valueText)} });`,
                    `await del(path);`,
                  ],
                })}
              />
            </>
          )}
        </section>
      </div>

      {/* right column: what there is to show */}
      <div className="cs-right">
        <section data-testid="search-results-panel">
          <h2>found paths {paths ? `(${paths.length})` : ""}</h2>
          <div data-testid="search-results-info">
            {paths === undefined
              ? "nothing searched yet"
              : paths.length
              ? "click a path to memorise it and load its value"
              : "nothing found - no key / value matches the pattern (is preset data created? see the tree below)"}
          </div>
          <div className="cs-paths">
            {(paths || []).map((path, i) => (
              <button
                type="button"
                className={path === selected ? "secondary cs-selected" : "secondary"}
                key={path}
                onClick={() => selectPath(path)}
                data-testid={`button-search-result-${i}`}
              >
                {path || "(root of the section)"}
              </button>
            ))}
          </div>
        </section>

        <section data-testid="fetch-result-panel">
          <h2>fetchMultiple result {rows ? `(${rows.length})` : ""}</h2>
          {rows === undefined ? (
            <div>nothing fetched yet - sub tab "fetchMultiple" on the left</div>
          ) : (
            <table>
              <tbody>
                {rows.map((row, i) => (
                  <tr key={i} data-testid={`fetch-result-row-${i}`}>
                    <td>{i}</td>
                    <td>
                      <code>{row.key}</code>
                    </td>
                    <td>
                      <pre>{json(row.value)}</pre>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        <section data-testid="search-last-call-panel">
          <h2>last call</h2>
          {last && (
            <div className="cs-log-entry" data-testid="search-last-call">
              <div>
                <code>await {last.call}</code>
              </div>
              {last.error === undefined ? (
                <pre className="cs-scroll">returned: {last.result === undefined ? "undefined" : json(last.result)}</pre>
              ) : (
                <pre className="cs-no">error: {last.error}</pre>
              )}
            </div>
          )}
        </section>

        <section data-testid="search-tree-panel">
          <h2 className="cs-heading">
            whole section - get()
            <button
              type="button"
              className="secondary"
              onClick={() => run("get()", () => get(), true)}
              data-testid="button-search-refresh-tree"
            >
              refresh
            </button>
          </h2>
          <pre className="cs-scroll" data-testid="search-tree">
            {json(tree)}
          </pre>
        </section>
      </div>
    </div>
  );
};

/**
 * Examples populating list of keys of fetchMultiple, picked against the preset data (buildSearchPreset()).
 * `search` - keys are not fixed: they are result of that search (shows how search and fetchMultiple work together).
 */
const fetchExamples: { label: string; keys?: string[]; search?: { field: "name" | "surname"; pattern: string } }[] = [
  { label: "two strings", keys: ["strings/focused_turing", "strings/Great_Tesla"] },
  { label: "object + single fields", keys: ["obj/person_00", "obj/person_16/name", "obj/person_17/age"] },
  { label: "existing + missing (null)", keys: ["strings/focused_turing", "strings/not_existing", "nothing/here"] },
  { label: `paths from searchObjects("obj", "name", "qui%")`, search: { field: "name", pattern: "qui%" } },
];

type SearchApi = UseCustomStateReturn<SearchState>;

// key passed to fetchMultiple paired with the value returned for it
interface FetchRow {
  key: string;
  value: any;
}

/**
 * Content of sub tab "fetchMultiple" of tab "search" (only controls - result is rendered by SearchDemo on the right).
 * Works on the same data and the same instance of useCustomState as the search forms, so everything comes in props:
 * run     - executes a call and shows it in "last call" of SearchDemo
 * paths   - result of the last search, can be loaded as keys with one button
 * setRows - where to put the result
 */
const FetchMultipleForm = ({
  fetchMultiple,
  searchObjects,
  run,
  paths,
  setRows,
}: {
  fetchMultiple: SearchApi["fetchMultiple"];
  searchObjects: SearchApi["searchObjects"];
  run: (call: string, fn: () => Promise<any>) => Promise<any>;
  paths: string[] | undefined;
  setRows: (rows: FetchRow[] | undefined) => void;
}) => {
  /**
   * Demonstrates typing of fetchMultiple (keys known in compile time) - hover over variables in the editor.
   * The form below uses keys known only in runtime, so there values are `any`.
   */
  const typedFetchExample = async () => {
    // string | null, Person | null - position in the result = position of the key
    const [text, person] = await fetchMultiple(["strings/focused_turing", "obj/person_00"]);

    return { text, surname: person?.surname };
  };

  // one key per line
  const [keysText, setKeysText] = useState((fetchExamples[0].keys || []).join("\n"));

  const keys = keysText
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

  const fetch = async () => {
    const values = await run(`fetchMultiple(${JSON.stringify(keys)})`, () => fetchMultiple(keys));

    setRows(values ? keys.map((key, i) => ({ key, value: values[i] })) : undefined);
  };

  const applyExample = async (example: (typeof fetchExamples)[number]) => {
    if (example.search) {
      const { field, pattern } = example.search;

      const found = await run(`searchObjects("obj", "${field}", "${pattern}")`, () =>
        searchObjects("obj", field, pattern)
      );

      setKeysText((found || []).join("\n"));
    } else {
      setKeysText((example.keys || []).join("\n"));
    }
  };

  return (
    <>
      {/* fields on the left, examples populating the form on the right */}
      <div className="cs-pattern-row">
        <div className="cs-pattern-fields cs-fetch-keys">
          {/* gcp-css: control first, label directly after it, placeholder must not be empty */}
          <div className="input-wrapper">
            <textarea
              id="cs-fetch-keys"
              placeholder=" "
              aria-describedby="cs-fetch-keys-helper"
              value={keysText}
              onChange={(e) => setKeysText(e.target.value)}
              rows={8}
              data-testid="textarea-fetch-keys"
            />
            <label htmlFor="cs-fetch-keys">keys</label>
            <div className="helper-text" id="cs-fetch-keys-helper">
              one key per line, segments separated with "/", empty lines are ignored
            </div>
          </div>
        </div>
        <div className="cs-pattern-examples" data-testid="fetch-examples">
          {fetchExamples.map((example, i) => (
            <div key={i}>
              <button
                type="button"
                className="secondary"
                onClick={() => applyExample(example)}
                data-testid={`button-fetch-example-${i}`}
              >
                {example.label}
              </button>
            </div>
          ))}
        </div>
      </div>
      <div className="cs-buttons">
        <button type="button" onClick={fetch} data-testid="button-fetch-multiple">
          fetchMultiple ({keys.length})
        </button>
        <button
          type="button"
          className="secondary"
          disabled={!paths?.length}
          onClick={() => setKeysText((paths || []).join("\n"))}
          data-testid="button-fetch-use-found-paths"
        >
          load found paths ({paths?.length || 0}) as keys
        </button>
        <button
          type="button"
          className="secondary"
          onClick={() => run("typedFetchExample() /* fetchMultiple typed by keys */", typedFetchExample)}
          data-testid="button-fetch-typed-example"
        >
          typed example
        </button>
      </div>
      <ul>
        <li>fetchMultiple - reads all given keys in one call, returns array of values in the same order as keys</li>
        <li>null in the result - nothing under that key</li>
      </ul>
      {/* live: keys from the textarea */}
      <Snippet
        testid="snippet-fetch-multiple"
        code={snippet({
          state: "SearchState",
          section: searchSection,
          members: ["fetchMultiple"],
          body: [
            `const keys = ${JSON.stringify(keys)};`,
            ``,
            `const values = await fetchMultiple(keys); // same order as keys, null where nothing is there`,
            ``,
            `// keys can come from search: fetchMultiple(await searchObjects("obj", "name", "qui%"))`,
          ],
        })}
      />
    </>
  );
};

/**
 * Examples populating the form of sub tab "list (pagination)" - against the preset data (buildSearchPreset()).
 * Keys are ordered by key: person_00 ... person_17, strings alphabetically.
 */
const listExamples: { key: string; limit: string; reverse: boolean; hint: string }[] = [
  { key: "strings", limit: "5", reverse: false, hint: "33 children - 7 pages, the last one with 3 items" },
  { key: "obj", limit: "4", reverse: true, hint: "18 persons from person_17 down - 5 pages" },
  { key: "obj", limit: "1", reverse: true, hint: "only the last child (highest key - e.g. last numeric id)" },
  { key: "obj/person_00", limit: "2", reverse: false, hint: "fields of one object - 2 pages" },
  { key: "nothing/here", limit: "5", reverse: false, hint: "nothing there - empty page, no cursors" },
];

// examples populating the form of sub tab "count"
const countExamples: { key: string; hint: string }[] = [
  { key: "strings", hint: "33" },
  { key: "obj", hint: "18" },
  { key: "obj/person_00", hint: "4 - fields of the object" },
  { key: "strings/focused_turing", hint: "0 - a primitive has no children" },
  { key: "", hint: "2 - root of the section: strings, obj" },
];

// third tab: list (cursor pagination) and count against the preset data of tab "search"
const ListDemo = () => {
  const { ready, error, set, list, count, signIn } = useCustomState<SearchState>({
    section: searchSection,
  });

  // open sub tab in the url (?l=)
  const { params: tabs, setParam: setTab } = useTabs();

  const [keyText, setKeyText] = useState("strings");

  // text of <input type="number">, "" = no limit (all children)
  const [limitText, setLimitText] = useState("5");

  const [reverse, setReverse] = useState(false);

  // last loaded page, undefined = nothing loaded yet
  const [page, setPage] = useState<ListResult | undefined>(undefined);

  // number of the page shown, counted by the buttons (cursor pagination itself has no page numbers)
  const [pageNo, setPageNo] = useState(0);

  // count() of the listed key, loaded together with the first page
  const [total, setTotal] = useState<number | undefined>(undefined);

  const [countKey, setCountKey] = useState("strings");

  const [counted, setCounted] = useState<{ key: string; value: number } | undefined>(undefined);

  const [last, setLast] = useState<Omit<LogEntry, "time"> | undefined>(undefined);

  // key + options of the last successful list() - for the live snippet (next / previous calls are built from it)
  const [lastList, setLastList] = useState<{ key?: string; opt: ListOptions } | undefined>(undefined);

  if (error || !ready) {
    return <CustomStateGate ready={ready} error={error} signIn={signIn} />;
  }

  /**
   * Executes one call of the interface and shows it in "last call". Returns what the call returned, undefined on error.
   */
  const run = async (call: string, fn: () => Promise<any>) => {
    try {
      const result = await fn();

      setLast({ call, result });

      return result;
    } catch (e: any) {
      setLast({ call, error: String(e?.message || e) });
    }
  };

  const keyCode = (k?: string) => (k === undefined ? "undefined" : JSON.stringify(k));

  const resetResults = () => {
    setPage(undefined);

    setPageNo(0);

    setTotal(undefined);
  };

  // the same data as tab "search" - recreated here so this tab can be explored on its own
  const createPreset = async () => {
    await run("set({ data: buildSearchPreset() })", () => set({ data: buildSearchPreset() }));

    resetResults();

    setCounted(undefined);
  };

  /**
   * Loads a page with values of the form + given cursor.
   * withCount: first page - count() too, for "page x of y"
   */
  const load = async (cursor: Pick<ListOptions, "after" | "before">, nextPageNo: number, withCount = false) => {
    const key = keyText.trim() || undefined;

    const limit = limitText.trim() === "" ? undefined : Number(limitText);

    // undefined fields are dropped by JSON.stringify, so the logged call shows only what was given
    const opt: ListOptions = { limit, reverse: reverse || undefined, ...cursor };

    if (withCount) {
      setTotal(await run(`count(${keyCode(key)})`, () => count(key)));
    }

    const result: ListResult | undefined = await run(`list(${keyCode(key)}, ${JSON.stringify(opt)})`, () =>
      list(key, opt)
    );

    if (result) {
      setPage(result);

      setPageNo(nextPageNo);

      setLastList({ key, opt });
    }
  };

  /**
   * Body of the live snippet of sub tab "list (pagination)":
   * first page from the values of the form, then (after a call) the executed call with its cursors
   * and the exact calls "next" / "previous" would run
   */
  const listSnippetBody = () => {
    const formKey = keyText.trim() || undefined;

    const formLimit = limitText.trim() === "" ? undefined : Number(limitText);

    const lines = [
      `// first page (values of the form)`,
      `const first = await list(${js(formKey)}, ${literal({ limit: formLimit, reverse: reverse || undefined })});`,
      `const total = await count(${js(formKey)}); // for "page x of y": Math.ceil(total / limit)`,
    ];

    if (lastList && page) {
      const base = { limit: lastList.opt.limit, reverse: lastList.opt.reverse };

      lines.push(
        ``,
        `// last call - page ${pageNo}:`,
        `const page = await list(${js(lastList.key)}, ${literal(lastList.opt)});`,
        `// page.items: ${page.items.length} item(s), page.prev: ${js(page.prev)}, page.next: ${js(page.next)}`,
        ``,
        ...(page.next
          ? [
              `// "next ›":`,
              `await list(${js(lastList.key)}, ${literal({ ...base, after: page.next })}); // after: page.next`,
            ]
          : [`// no next page - page.next is undefined`]),
        ...(page.prev
          ? [
              `// "‹ previous":`,
              `await list(${js(lastList.key)}, ${literal({ ...base, before: page.prev })}); // before: page.prev`,
            ]
          : [`// no previous page - page.prev is undefined`])
      );
    }

    return lines;
  };

  const runCount = async () => {
    const key = countKey.trim() || undefined;

    const value = await run(`count(${keyCode(key)})`, () => count(key));

    if (typeof value === "number") {
      setCounted({ key: key ?? "(root of the section)", value });
    }
  };

  const limitNumber = Number(limitText);

  const pages =
    total !== undefined && Number.isInteger(limitNumber) && limitNumber > 0
      ? Math.max(1, Math.ceil(total / limitNumber))
      : undefined;

  return (
    <div className="cs-demo cs-columns gcp-css">
      {/* left column: controls */}
      <div className="cs-left">
        <section data-testid="list-preset-panel">
          <h2>1. preset data</h2>
          <div className="cs-buttons">
            <button type="button" onClick={createPreset} data-testid="button-list-create-preset">
              create preset data
            </button>
            <span>
              the same data as in tab "search" (section <code>{searchSection}</code>)
            </span>
          </div>
          <Snippet
            testid="snippet-list-preset"
            code={snippet({
              state: "SearchState",
              section: searchSection,
              members: ["set"],
              body: [
                `// buildSearchPreset() - see custom_state.entry.tsx: deterministic { strings, obj }`,
                `await set({ data: buildSearchPreset() }); // no key = overwrites the whole section`,
              ],
            })}
          />
        </section>

        <section data-testid="list-panel">
          <h2>2. list / count</h2>
          {/* controlled by the url (?l=): order of listTabs = order of sub tabs below */}
          <Tabs
            backgroundColor="white"
            index={listTabs.indexOf(tabs.listTab)}
            onChange={(i) => setTab("listTab", listTabs[i])}
          >
            <Tab label={<span data-testid="tab-list-pagination">list (pagination)</span>}>
              {/* fields on the left, examples populating the form on the right */}
              <div className="cs-pattern-row">
                <div className="cs-pattern-fields">
                  {/* gcp-css: control first, label directly after it, placeholder must not be empty */}
                  <div className="input-wrapper">
                    <input
                      type="text"
                      id="cs-list-key"
                      placeholder=" "
                      aria-describedby="cs-list-key-helper"
                      value={keyText}
                      onChange={(e) => setKeyText(e.target.value)}
                      data-testid="input-list-key"
                    />
                    <label htmlFor="cs-list-key">key</label>
                    <div className="helper-text" id="cs-list-key-helper">
                      its direct children are listed, empty = root of the section
                    </div>
                  </div>
                  <div className="input-wrapper">
                    <input
                      type="number"
                      id="cs-list-limit"
                      placeholder=" "
                      min={1}
                      aria-describedby="cs-list-limit-helper"
                      value={limitText}
                      onChange={(e) => setLimitText(e.target.value)}
                      data-testid="input-list-limit"
                    />
                    <label htmlFor="cs-list-limit">limit</label>
                    <div className="helper-text" id="cs-list-limit-helper">
                      page size, empty = all children
                    </div>
                  </div>
                </div>
                <div className="cs-pattern-examples" data-testid="list-examples">
                  {listExamples.map((example, i) => (
                    <div key={i}>
                      <button
                        type="button"
                        className="secondary"
                        onClick={() => {
                          setKeyText(example.key);

                          setLimitText(example.limit);

                          setReverse(example.reverse);

                          resetResults();
                        }}
                        data-testid={`button-list-example-${i}`}
                      >
                        {example.key}
                      </button>
                      <span>
                        limit {example.limit}
                        {example.reverse ? ", reverse" : ""} - {example.hint}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
              <div className="checkbox-wrapper">
                <input
                  type="checkbox"
                  id="cs-list-reverse"
                  checked={reverse}
                  onChange={(e) => setReverse(e.target.checked)}
                  data-testid="checkbox-list-reverse"
                />
                <label htmlFor="cs-list-reverse">reverse</label>
                <div className="helper-text">from the last key backwards - next / previous work the same way</div>
              </div>
              <div className="cs-buttons">
                <button type="button" onClick={() => load({}, 1, true)} data-testid="button-list-first">
                  first page
                </button>
                <button
                  type="button"
                  className="secondary"
                  disabled={!page?.prev}
                  onClick={() => load({ before: page?.prev }, pageNo - 1)}
                  data-testid="button-list-prev"
                >
                  ‹ previous
                </button>
                <button
                  type="button"
                  className="secondary"
                  disabled={!page?.next}
                  onClick={() => load({ after: page?.next }, pageNo + 1)}
                  data-testid="button-list-next"
                >
                  next ›
                </button>
              </div>
              <ul>
                <li>
                  list - direct children of the key, ordered by key (integer-like keys numerically, then the rest)
                </li>
                <li>
                  next page: <code>list(key, {"{ limit, after: page.next }"})</code>, previous:{" "}
                  <code>list(key, {"{ limit, before: page.prev }"})</code> - undefined cursor = no such page
                </li>
                <li>
                  no page numbers in the interface (not every storage can skip N items) - "page x of y" here is counted
                  by the buttons + count()
                </li>
              </ul>
              {/* live: values of the form, after a call the executed call + exact next / previous calls */}
              <Snippet
                testid="snippet-list"
                code={snippet({
                  state: "SearchState",
                  section: searchSection,
                  members: ["list", "count"],
                  body: listSnippetBody(),
                })}
              />
            </Tab>
            <Tab label={<span data-testid="tab-list-count">count</span>}>
              <div className="cs-pattern-row">
                <div className="cs-pattern-fields">
                  <div className="input-wrapper">
                    <input
                      type="text"
                      id="cs-count-key"
                      placeholder=" "
                      aria-describedby="cs-count-key-helper"
                      value={countKey}
                      onChange={(e) => setCountKey(e.target.value)}
                      data-testid="input-count-key"
                    />
                    <label htmlFor="cs-count-key">key</label>
                    <div className="helper-text" id="cs-count-key-helper">
                      its direct children are counted, empty = root of the section
                    </div>
                  </div>
                </div>
                <div className="cs-pattern-examples" data-testid="count-examples">
                  {countExamples.map((example, i) => (
                    <div key={i}>
                      <button
                        type="button"
                        className="secondary"
                        onClick={() => setCountKey(example.key)}
                        data-testid={`button-count-example-${i}`}
                      >
                        {example.key || "(root)"}
                      </button>
                      <span>{example.hint}</span>
                    </div>
                  ))}
                </div>
              </div>
              <div className="cs-buttons">
                <button type="button" onClick={runCount} data-testid="button-count">
                  count
                </button>
              </div>
              <ul>
                <li>count - number of direct children of the key, 0 when nothing or a primitive is there</li>
              </ul>
              {/* live: key of the form + last result */}
              <Snippet
                testid="snippet-count"
                code={snippet({
                  state: "SearchState",
                  section: searchSection,
                  members: ["count"],
                  body: [
                    `const n = await count(${js(countKey.trim() || undefined)}); // number of direct children`,
                    ...(counted ? [``, `// last result for ${counted.key}: ${counted.value}`] : []),
                  ],
                })}
              />
            </Tab>
          </Tabs>
        </section>
      </div>

      {/* right column: what there is to show */}
      <div className="cs-right">
        <section data-testid="list-result-panel">
          <h2>
            page {page ? pageNo : "-"}
            {pages === undefined ? "" : ` of ${pages}`} {total === undefined ? "" : `(count: ${total})`}
          </h2>
          {page === undefined ? (
            <div data-testid="list-result-info">nothing loaded yet - "first page" on the left</div>
          ) : (
            <>
              <div data-testid="list-cursors">
                prev: <code>{JSON.stringify(page.prev) ?? "undefined"}</code>, next:{" "}
                <code>{JSON.stringify(page.next) ?? "undefined"}</code>
              </div>
              <table>
                <tbody>
                  {page.items.map((item, i) => (
                    <tr key={item.key} data-testid={`list-item-${i}`}>
                      <td>{item.key}</td>
                      <td>
                        <pre>{json(item.value)}</pre>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
        </section>

        <section data-testid="count-result-panel">
          <h2>count result</h2>
          {counted === undefined ? (
            <div>nothing counted yet - sub tab "count" on the left</div>
          ) : (
            <div data-testid="count-result">
              <code>{counted.key}</code>: <strong>{counted.value}</strong>
            </div>
          )}
        </section>

        <section data-testid="list-last-call-panel">
          <h2>last call</h2>
          {last && (
            <div className="cs-log-entry" data-testid="list-last-call">
              <div>
                <code>await {last.call}</code>
              </div>
              {last.error === undefined ? (
                <pre className="cs-scroll">returned: {last.result === undefined ? "undefined" : json(last.result)}</pre>
              ) : (
                <pre className="cs-no">error: {last.error}</pre>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};

/**
 * Tabs are outside of .gcp-css on purpose, so gcp-css doesn't style buttons of the tabs.
 * data-testid of a tab button is on the span inside the label (click on nested element works).
 * Open tab is in the url (?t=), order of mainTabs = order of tabs below.
 */
const Main = () => {
  const { params, setParam } = useTabs();

  return (
    <>
      <h1>useCustomState demo</h1>
      <Tabs backgroundColor="white" index={mainTabs.indexOf(params.tab)} onChange={(i) => setParam("tab", mainTabs[i])}>
        <Tab label={<span data-testid="tab-basic">basic interface</span>} data-testid="tab-panel-basic">
          <BasicDemo />
        </Tab>
        <Tab label={<span data-testid="tab-search">search</span>} lazy data-testid="tab-panel-search">
          <SearchDemo />
        </Tab>
        <Tab label={<span data-testid="tab-list">list / count</span>} lazy data-testid="tab-panel-list">
          <ListDemo />
        </Tab>
      </Tabs>
    </>
  );
};

createRoot(document.getElementById("root") as HTMLElement).render(<Main />);
