/**
 * Universal "custom state" interface: storage of tree like structure, scoped per user and per section.
 *
 * This file is only the contract (interfaces below) + one line choosing the implementation.
 * Components should import only this file and should never call anything specific to the underlying storage.
 *
 * Current implementation: pages/databases/firebase/useFirebase.ts
 *
 * To change the underlying storage:
 * 1. write hook with signature CustomStateImplementation (so it returns UseCustomStateReturn)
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
 * More about patterns: pages/customStateSearch.ts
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

/**
 * Options for useCustomState hook
 */
export interface UseCustomStateOptions {
  // root of the tree for given project - all keys passed to get/set/push/del are relative to it
  section: string;
}

/**
 * Path in the tree relative to the section: "todos/abc" or ["todos", "abc"].
 * Not specified means the root of the section.
 */
export type StateKey = string | readonly (string | number)[];

/**
 * Options of the search methods (searchByKey, searchByValue, searchObjects)
 */
export interface SearchOptions {
  // default false: "ABC" matches "abc"
  caseSensitive?: boolean;
}

/**
 * Options of list() - cursor pagination over direct children of a key.
 * `after` / `before` / `reverse` are all relative to the direction of the list, so code of "next" and "previous"
 * buttons is the same for both directions:
 *
 *   list(key, { limit: 10 })                          first page, keys ascending
 *   list(key, { limit: 10, after: page.next })        next page
 *   list(key, { limit: 10, before: page.prev })       previous page
 *   list(key, { limit: 10, reverse: true })           first page, keys descending (starts from the last key)
 *   list(key, { limit: 10, reverse: true, after: page.next })   next page of the descending list (lower keys)
 *
 * There is no offset / page number on purpose: not every storage can do it (firebase can't), cursor can be done anywhere.
 */
export interface ListOptions {
  // max number of items, positive integer. Not specified: all children
  limit?: number;
  // cursor: continue after this child key (value of `next` from the previous call). Can't be combined with `before`
  after?: string;
  // cursor: go back before this child key (value of `prev` from the previous call). Can't be combined with `after`
  before?: string;
  // default false: keys ascending. true: descending (from the last key to the first)
  reverse?: boolean;
}

// one direct child of the listed key
export interface ListItem<T = any> {
  // key of the child, relative to the listed key - use it like `${key}/${item.key}`
  key: string;
  value: T;
}

/**
 * What list() returns. Array (not object) on purpose: it keeps the order, and it hides storages which
 * return collections with numeric keys as arrays with holes (firebase).
 */
export interface ListResult<T = any> {
  // in the direction of the list (ascending, or descending when reverse: true)
  items: ListItem<T>[];
  // pass as `after` to get the next page. undefined: there is no next page
  next?: string;
  // pass as `before` to get the previous page. undefined: there is no previous page
  prev?: string;
}

/**
 * Common payload structure for set/push operations
 */
export interface StateMutationOptions<T = any> {
  key?: StateKey;
  data?: T;
}

// resolves type under the key given as string: StateValueByString<S, "a/b"> -> S["a"]["b"], unknown path -> any
type StateValueByString<S, K extends string> = K extends `${infer H}/${infer R}`
  ? H extends keyof NonNullable<S>
    ? StateValueByString<NonNullable<S>[H], R>
    : any
  : K extends keyof NonNullable<S>
  ? NonNullable<S>[K]
  : any;

// resolves type under the key given as array: StateValueByArray<S, ["a", "b"]> -> S["a"]["b"], unknown path -> any
type StateValueByArray<S, K extends readonly unknown[]> = K extends readonly []
  ? S
  : K extends readonly [infer H, ...infer R]
  ? H extends keyof NonNullable<S>
    ? StateValueByArray<NonNullable<S>[H], R>
    : any
  : any;

/**
 * Type of the value stored under key K in the tree of type S.
 * No key -> S (whole section). Key not known in compile time -> any.
 */
export type StateValue<S, K> = [K] extends [undefined]
  ? S
  : K extends string
  ? StateValueByString<S, K>
  : K extends readonly unknown[]
  ? StateValueByArray<S, K>
  : any;

/**
 * Type of single element of the collection stored under key K - that is what push() adds.
 */
export type StateItem<S, K> = NonNullable<StateValue<S, K>> extends Record<string, infer V> ? V : any;

/**
 * Union of field names of all objects (any depth) in T.
 * Keys of collections (Record<string, ...>) are skipped - those are ids, not fields.
 * `any` somewhere in the tree -> string (nothing is known, so everything is allowed).
 */
type DeepFieldNames<T> = 0 extends 1 & T
  ? string
  : T extends readonly (infer E)[]
  ? DeepFieldNames<E>
  : T extends object
  ? string extends keyof T
    ? DeepFieldNames<T[keyof T]>
    : (keyof T & string) | DeepFieldNames<T[keyof T]>
  : never;

/**
 * Field names searchObjects() is able to work with below key K in the tree of type S:
 *
 *   StateFieldName<{ obj?: Record<string, { name: string; age: number }> }, "obj">   -> "name" | "age"
 *   StateFieldName<{ strings?: Record<string, string> }, "strings">                  -> never (no objects there, nothing to search)
 *   key not known in compile time or no <MyState>                                    -> string
 */
export type StateFieldName<S, K> = DeepFieldNames<NonNullable<StateValue<S, K>>>;

/**
 * Return type of useCustomState hook - the complete contract every implementation has to fulfil.
 * S is the type of the whole tree stored in the section.
 */
export interface UseCustomStateReturn<S = any> {
  // false until authentication is finished, true when all methods below are ready to interact with
  ready: boolean;
  // false when there is no error
  error: any;
  // human readable name of authenticated user (in firebase implementation: email), undefined when not ready
  username: string | undefined;
  // stable unique identifier of authenticated user, undefined when not ready
  userId: string | undefined;
  // write (overwrite) data under the key
  set: <const K extends StateKey | undefined = undefined>(opt?: { key?: K; data?: StateValue<S, K> }) => Promise<void>;
  // read data (single value or whole subtree) from under the key, null when nothing is there
  get: <const K extends StateKey | undefined = undefined>(key?: K) => Promise<StateValue<S, K> | null>;
  // remove the key with the whole subtree
  del: (key?: StateKey) => Promise<void>;
  // add data as new child of the key, returns generated key of that child (use it like `${key}/${returned}`)
  push: <const K extends StateKey | undefined = undefined>(opt?: {
    key?: K;
    data?: StateItem<S, K>;
  }) => Promise<string>;
  /**
   * Read many keys in one call. Returns array of values in the same order as keys (null where nothing is there),
   * typed per key like get(): fetchMultiple(["todos/abc", "settings"]) -> [Todo | null, Settings | null].
   * Pairs with search: fetchMultiple(await searchObjects("todos", "text", "%bread%"))
   */
  fetchMultiple: <const K extends readonly StateKey[]>(
    keys: K
  ) => Promise<{ -readonly [I in keyof K]: StateValue<S, K[I]> | null }>;
  /**
   * Search methods: look through the whole subtree below the key (any depth, no key = whole section).
   * pattern: SQL LIKE style, "%" = anything: "%abc%" anywhere, "abc%" prefix, "%abc" suffix, "abc" exact.
   * Case insensitive unless { caseSensitive: true }.
   * Return paths relative to the section ("todos/abc/text") - usable as key in get/set/del. Nothing found -> [].
   */
  // paths of all nodes whose key name matches the pattern
  searchByKey: (key: StateKey | undefined, pattern: string, opt?: SearchOptions) => Promise<string[]>;
  // paths of all primitive values (string, number, boolean - compared as text) matching the pattern
  searchByValue: (key: StateKey | undefined, pattern: string, opt?: SearchOptions) => Promise<string[]>;
  // paths of all objects having direct primitive field `field` with value matching the pattern (path of the object, not of the field)
  // `field` is limited to names of fields really existing in objects below the key (see StateFieldName)
  searchObjects: <const K extends StateKey | undefined = undefined>(
    key: K,
    field: StateFieldName<S, K>,
    pattern: string,
    opt?: SearchOptions
  ) => Promise<string[]>;
  /**
   * Direct children of the key (no key = root of the section), one page at a time - see ListOptions.
   * Ordered by key: keys looking like integers first (numerically), then the rest (as text) - every implementation
   * has to keep that order. Keys generated by push() are expected to sort by time of creation.
   * value of items is typed by the key like in push(): list("todos") -> items: { key: string; value: Todo }[]
   * Nothing under the key (or a primitive there) -> { items: [] }
   */
  list: <const K extends StateKey | undefined = undefined>(
    key?: K,
    opt?: ListOptions
  ) => Promise<ListResult<StateItem<S, K>>>;
  // number of direct children of the key (no key = root of the section), 0 when nothing (or a primitive) is there
  count: (key?: StateKey) => Promise<number>;
  // start authentication again (after signOut or after error), flips ready to true when done
  signIn: () => Promise<void>;
  // destroy the session, flips ready to false
  signOut: () => Promise<void>;
}

/**
 * Signature every implementation of the custom state has to have
 */
export type CustomStateImplementation = <S = any>(opt: UseCustomStateOptions) => UseCustomStateReturn<S>;

// the only place which decides what storage is used
const implementation: CustomStateImplementation = useFirebase;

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
