/**
 * Playground demonstrating every part of the universal interface from pages/useCustomState.ts:
 *
 *   ready, error, username, userId, get, set, push, del, signIn, signOut   (+ `section` option)
 *   searchByKey, searchByValue, searchObjects                              (tab "search")
 *   fetchMultiple                                                          (tab "search", sub tab "fetchMultiple": list of
 *                                                                           keys, one per line + examples, the same data)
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
 * Tabs: pages/tabs/Tabs.tsx (React mode of vanilla-tabs skill). Each tab uses its own section = its own useCustomState().
 * Second tab is lazy, so its hook is mounted when the tab is opened (authentication is already done by the first one).
 */
import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import useCustomState from "../../useCustomState";
import type { StateKey, UseCustomStateReturn } from "../../useCustomState";
import CustomStateGate from "../../CustomStateGate";
import { Tabs, Tab } from "../../tabs/Tabs";
import { getParts } from "../generator/index";
import "../../tabs/vanilla-tabs.css";
import "./custom_state.entry.css";

const section = "custom_state_demo";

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
          </section>
        ) : (
          <section data-testid="connecting-screen">
            <h2>not ready</h2>
            <div>Authentication in progress or signed out. Methods get/set/push/del are locked until ready: true.</div>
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
        </section>

        <section data-testid="search-panel">
          <h2>2. search / fetchMultiple</h2>
          {/* one sub tab per form (see searchForms), ids and data-testid are suffixed with name of the form */}
          <Tabs backgroundColor="white">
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
    </>
  );
};

/**
 * Tabs are outside of .gcp-css on purpose, so gcp-css doesn't style buttons of the tabs.
 * data-testid of a tab button is on the span inside the label (click on nested element works).
 */
const Main = () => (
  <>
    <h1>useCustomState demo</h1>
    <Tabs backgroundColor="white">
      <Tab label={<span data-testid="tab-basic">basic interface</span>} data-testid="tab-panel-basic">
        <BasicDemo />
      </Tab>
      <Tab label={<span data-testid="tab-search">search</span>} lazy data-testid="tab-panel-search">
        <SearchDemo />
      </Tab>
    </Tabs>
  </>
);

createRoot(document.getElementById("root") as HTMLElement).render(<Main />);
