/**
 * Universal "custom state" interface: storage of tree like structure, scoped per user and per section.
 *
 * This file is the PORT of THE INTERFACE for react: a hook + one line choosing the implementation (plugin).
 * The contract itself (CustomState<S> and all types) lives in pages/customState/interface.ts and is re-exported here.
 * Port for node (cli, scripts) with the same methods: pages/cliCustomState.ts
 * Components should import only this file and should never call anything specific to the underlying storage.
 * Docs: pages/CUSTOM_STATE_REACT.md (usage), pages/CUSTOM_STATE_DESIGN.md (how it is built)
 *
 * Current implementation: pages/databases/firebase/useFirebase.ts
 *
 * To change the underlying storage:
 * 1. write hook with signature CustomStateReactPlugin (so it returns UseCustomStateReturn)
 * 2. assign it to `implementation` below
 * No component using useCustomState should require any change.
 *
 * Lifecycle:
 * 1. hook is mounted -> implementation drives authentication on its own (popups, tokens, whatever it needs)
 * 2. ready: true -> all methods are ready to use, username and userId are defined
 * 3. signOut() -> session destroyed, ready: false
 * 4. signIn() -> go to 1
 *
 * Typing: pass type of the whole tree stored in the section - useCustomState<MyState>().
 * Then get/set/push are typed by the key ("a/b" and ["a", "b"] forms both work):
 *
 *   get()                                 -> MyState | null
 *   get("todos")                          -> Record<string, Todo> | undefined | null
 *   get(`todos/${id}`)                    -> Todo | null
 *   set({ key: ["todos", id], data })     -> data has to be Todo
 *   push({ key: "todos", data })          -> data has to be Todo (element of the collection)
 *
 * When key is not known in compile time (plain `string` variable) types fall back to `any`.
 * Without <MyState> everything is `any`. In *.jsx files describe the type with JSDoc (see pages/portsregistry/portsregistry.entry.jsx).
 *
 * Many keys at once (values in the same order as keys, null where nothing is there):
 *
 *   fetchMultiple(["todos/abc", "todos/def"])    -> [Todo | null, Todo | null]
 *   fetchMultiple(await searchByKey("todos", "-Nxi%"))   -> values of everything what was found
 *
 * Search (any depth below the key, pattern in SQL LIKE style where "%" means anything, case insensitive by default):
 *
 *   searchByKey("strings", "%turing%")           -> ["strings/happy_turing"]     paths of matching key names
 *   searchByValue(undefined, "%tesla")           -> ["strings/happy_turing"]     paths of matching primitive values
 *   searchObjects("obj", "name", "jo%")          -> ["obj/-Nxi98"]               paths of objects with matching field
 *   searchObjects("obj", "name", "Jo%", { caseSensitive: true })
 *
 * Returned paths are relative to the section, so they can be passed as key to get/set/del.
 * More about patterns: pages/customState/search.ts
 *
 * Direct children of a key, page by page (cursor pagination) and their number:
 *
 *   const page = await list("todos", { limit: 20 });                        -> { items: [{ key, value }, ...], next?, prev? }
 *   await list("todos", { limit: 20, after: page.next });                   -> next page (page.next undefined: no more)
 *   await list("todos", { limit: 20, before: page.prev });                  -> previous page (page.prev undefined: first page)
 *   await list("todos", { limit: 20, reverse: true });                      -> from the last key backwards, cursors work the same
 *   await list("todos", { limit: 1, reverse: true });                       -> the last child (e.g. highest numeric id)
 *   await count("todos");                                                   -> 134
 *
 * Order of list() is always by key: keys looking like integers first (numerically), then the rest (as text).
 *
 * Example:
 *
 *   interface Todo {
 *     text: string;
 *     done: boolean;
 *   }
 *
 *   interface MyState {
 *     todos?: Record<string, Todo>;
 *   }
 *
 *   const { ready, error, username, userId, get, set, push, del, signIn, signOut } = useCustomState<MyState>({
 *     section: "my_namespace", // unique for each page/service
 *   });
 *
 *   useEffect(() => {
 *     if (ready) {
 *       loadData();
 *     }
 *   }, [ready]);
 *
 *   // shared screen for "signing in / signed out / error" with "Sign in" button: pages/CustomStateGate.tsx
 *   if (error || !ready) return <CustomStateGate ready={ready} error={error} signIn={signIn} />;
 */
import useFirebase from "./databases/firebase/useFirebase.ts";

import type { CustomState, CustomStateSession, CustomStateReactPlugin } from "./customState/interface.ts";

// everything a component might need to type its code - one import from this file is enough
export type {
  CustomState,
  CustomStateSession,
  CustomStateReactPlugin,
  CustomStateDriver,
  StateKey,
  SearchOptions,
  ListOptions,
  ListItem,
  ListResult,
  StateMutationOptions,
  StateValue,
  StateItem,
  StateFieldName,
} from "./customState/interface.ts";

/**
 * Options for useCustomState hook
 */
export interface UseCustomStateOptions {
  // root of the tree for given project - all keys passed to get/set/push/del are relative to it
  section: string;
}

/**
 * Return type of useCustomState hook: THE INTERFACE (data methods, pages/customState/interface.ts)
 * + session of the user (ready, error, username, userId, signIn, signOut).
 * S is the type of the whole tree stored in the section.
 */
export type UseCustomStateReturn<S = any> = CustomState<S> & CustomStateSession;

/**
 * Signature every implementation of the custom state has to have.
 * Old name kept for existing code - the same as CustomStateReactPlugin.
 */
export type CustomStateImplementation = CustomStateReactPlugin;

// the only place which decides what storage is used
const implementation: CustomStateReactPlugin = useFirebase;

/**
 * This represents universal custom state interface which at the moment is based on firebase
 * but it might be based on anything really what is able to store tree like structures
 * as long as it provides basic methods:
 * set, get, del, push, fetchMultiple, searchByKey, searchByValue, searchObjects, list, count
 *
 * S - type of the whole tree stored in the section, every page/service should define and pass its own
 */
export default function useCustomState<S = any>({ section }: UseCustomStateOptions): UseCustomStateReturn<S> {
  if (typeof section !== "string") {
    throw new Error(`useCustomState error: section is not a string`);
  }

  return implementation<S>({ section });
}
