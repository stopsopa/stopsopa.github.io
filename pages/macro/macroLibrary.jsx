/**
 * Storage of saved macros ("library") for the debug panel of the macro (MacroDebug.jsx): list of records
 * { id, title, steps } which survive reload of the page, so a recorded macro can be kept, named and used later.
 *
 * Two storages with the same interface, the page picks one (prop "storage" of MacroControls.jsx):
 *   "customState" - universal custom state of the project (pages/useCustomState.ts, docs: pages/CUSTOM_STATE.md),
 *                   section "macro_library": macros follow the user between browsers.
 *                   Needs the firebase bridge in the html of the page and signed in user (003next has both).
 *   "local"       - localStorage of the browser (key "macro_library"), for pages without login (002multi_tabs).
 *                   Also the one end to end tests work with: there is no user to sign in there.
 *
 * Both are components with a function as children (not hooks), because useCustomState starts authentication
 * when it is mounted - it has to be mounted only where and when the library is really needed
 * (views "saved" and the form of the debug panel), not with every page using the macro buttons.
 *
 * Interface given to the children ("library"):
 *   ready, error, signIn      - session, the same meaning as in useCustomState ("local": always ready)
 *   list()                    -> Promise<[{ id, title, steps, updated }, ...]> sorted by title
 *   create({ title, steps })  -> Promise<id>
 *   update(id, { title, steps })
 *   remove(id)
 *
 * Steps are stored as one json string: empty arrays / objects don't survive in the tree of firebase
 * (they mean "removed" there), and order with shapes of the steps have to come back exactly as saved.
 *
 * Usage:
 *   <CustomStateMacroLibrary>{(library) => <MacroSaved library={library} />}</CustomStateMacroLibrary>
 *   <LocalMacroLibrary>{(library) => <MacroSaved library={library} />}</LocalMacroLibrary>
 */
import useCustomState from "../useCustomState.ts";

const section = "macro_library";

const localKey = "macro_library";

/**
 * Type of the whole tree stored in section "macro_library" (S of useCustomState<S>, see pages/useCustomState.ts).
 * @typedef {{ title: string, steps: string, updated: number }} StoredMacro   steps: json of the array of steps
 * @typedef {{ macros?: Record<string, StoredMacro> }} MacroLibraryState
 */

function toRecord(id, raw) {
  let steps = [];

  try {
    const parsed = JSON.parse(raw.steps);

    if (Array.isArray(parsed)) {
      steps = parsed;
    }
  } catch (e) {}

  return {
    id,
    title: typeof raw.title === "string" ? raw.title : "",
    steps,
    updated: raw.updated || 0,
  };
}

function toRaw({ title, steps }) {
  return {
    title,
    steps: JSON.stringify(steps),
    updated: Date.now(),
  };
}

function toSortedRecords(data) {
  const records = Object.entries(data || {})
    .filter(([id, raw]) => raw && typeof raw === "object")
    .map(([id, raw]) => toRecord(id, raw));

  records.sort((a, b) => a.title.localeCompare(b.title));

  return records;
}

function readLocal() {
  try {
    const data = JSON.parse(localStorage.getItem(localKey));

    if (data && typeof data === "object" && !Array.isArray(data)) {
      return data;
    }
  } catch (e) {}

  return {};
}

function writeLocal(data) {
  localStorage.setItem(localKey, JSON.stringify(data));
}

const localLibrary = {
  ready: true,
  error: false,
  signIn: async () => {},
  list: async () => toSortedRecords(readLocal()),
  create: async (record) => {
    const data = readLocal();

    const random = Math.random().toString(36).slice(2, 8);

    const id = `m${Date.now().toString(36)}${random}`;

    data[id] = toRaw(record);

    writeLocal(data);

    return id;
  },
  update: async (id, record) => {
    const data = readLocal();

    data[id] = toRaw(record);

    writeLocal(data);
  },
  remove: async (id) => {
    const data = readLocal();

    delete data[id];

    writeLocal(data);
  },
};

export function LocalMacroLibrary({ children }) {
  return children(localLibrary);
}

export function CustomStateMacroLibrary({ children }) {
  /** @type {import("../useCustomState.ts").UseCustomStateReturn<MacroLibraryState>} */
  const { ready, error, signIn, get, set, push, del } = useCustomState({ section });

  const library = {
    ready,
    error,
    signIn,
    list: async () => {
      const data = await get("macros");

      return toSortedRecords(data);
    },
    create: (record) => push({ key: "macros", data: toRaw(record) }),
    update: (id, record) => set({ key: ["macros", id], data: toRaw(record) }),
    remove: (id) => del(["macros", id]),
  };

  return children(library);
}
