/**
 * THE INTERFACE of the "custom state": storage of tree like structure, scoped per user and per section.
 * Source of truth for everything else - types only, no runtime code.
 *
 * Nothing here knows about any particular storage (firebase), react or node.
 *
 * Layers (imports go only downwards):
 *
 *   ports:    pages/useCustomState.ts (react hook) | pages/cliCustomState.ts (node library)
 *   plugins:  pages/databases/<storage>/use*.ts    | pages/databases/<storage>/cli*.ts
 *   core:     pages/customState/createCustomState.ts - all logic written once on top of CustomStateDriver
 *   contract: this file
 *
 * What is here:
 * 1. CustomState<S>      - the fundamental operations (get, set, del, push, fetchMultiple, search*, list, count).
 *                          Every port exposes exactly this.
 * 2. CustomStateDriver   - 5 raw primitives a storage has to provide to get all of the above from createCustomState()
 * 3. CustomStateSession  - what a port with interactive authentication adds (react)
 * 4. CustomStateReactPlugin / CustomStateCliPlugin - signatures of the entries of a plugin
 *
 * New storage = new plugin: driver (see pages/customState/memoryDriver.ts as the smallest example)
 * + session handling + createCustomState({ driver, root }). More: pages/CUSTOM_STATE_DESIGN.md
 * How to use it: pages/CUSTOM_STATE_REACT.md (component), pages/CUSTOM_STATE_CLI.md (node script, shell)
 *
 * Typing: S is the type of the whole tree stored in the section.
 * Then get/set/push are typed by the key ("a/b" and ["a", "b"] forms both work):
 *
 *   get()                                 -> MyState | null
 *   get("todos")                          -> Record<string, Todo> | undefined | null
 *   get(`todos/${id}`)                    -> Todo | null
 *   set({ key: ["todos", id], data })     -> data has to be Todo
 *   push({ key: "todos", data })          -> data has to be Todo (element of the collection)
 *
 * When key is not known in compile time (plain `string` variable) types fall back to `any`.
 * Without <MyState> everything is `any`.
 */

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
 * THE INTERFACE: fundamental operations on the tree stored in one section.
 * Every port (react, cli, ...) exposes exactly this, every plugin has to fulfil it.
 * S is the type of the whole tree stored in the section.
 */
export interface CustomState<S = any> {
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
}

/**
 * Query of CustomStateDriver.children()
 */
export interface DriverChildrenQuery {
  // direction of travel: true = from lower keys to higher, false = from higher to lower
  ascending: boolean;
  // exclusive start of the travel. Not specified: from the first key (ascending) or from the last key
  cursor?: string;
  // max number of children. Not specified: all
  limit?: number;
}

/**
 * Raw primitives of a storage - everything createCustomState() needs to build the whole CustomState<S>.
 * Paths are absolute, segments joined with "/" ("users/john,doe@gmail,com/my_section/todos/abc").
 * Driver knows nothing about users, sections, patterns nor pagination.
 *
 *   get = read, set = write, del = remove, push = newKey + write, list = children,
 *   fetchMultiple / search* / count = read + code in createCustomState.ts
 *
 * Smallest example: pages/customState/memoryDriver.ts
 */
export interface CustomStateDriver {
  // value / subtree, null when nothing is there
  read: (path: string) => Promise<any>;
  // overwrite
  write: (path: string, data: any) => Promise<void>;
  // remove with the whole subtree
  remove: (path: string) => Promise<void>;
  // new unique key for a child of the path, sortable by time of creation. Doesn't write anything
  newKey: (path: string) => string | Promise<string>;
  /**
   * Direct children of the path ordered by key (integer-looking keys first numerically, then the rest as text),
   * returned in the order of travel (see DriverChildrenQuery): ascending -> lowest key first, otherwise highest first.
   * Nothing under the path (or a primitive there) -> []
   */
  children: (path: string, query: DriverChildrenQuery) => Promise<ListItem[]>;
}

/**
 * What a port with interactive authentication (react) adds next to CustomState<S>.
 *
 * Lifecycle:
 * 1. mounted -> plugin drives authentication on its own (popups, tokens, whatever it needs)
 * 2. ready: true -> all methods are ready to use, username and userId are defined
 * 3. signOut() -> session destroyed, ready: false
 * 4. signIn() -> go to 1
 */
export interface CustomStateSession {
  // false until authentication is finished, true when all methods of CustomState are ready to interact with
  ready: boolean;
  // false when there is no error
  error: any;
  // human readable name of authenticated user (in firebase implementation: email), undefined when not ready
  username: string | undefined;
  // stable unique identifier of authenticated user, undefined when not ready
  userId: string | undefined;
  // start authentication again (after signOut or after error), flips ready to true when done
  signIn: () => Promise<void>;
  // destroy the session, flips ready to false
  signOut: () => Promise<void>;
}

/**
 * Entry of a plugin for react: a hook. Example: pages/databases/firebase/useFirebase.ts
 */
export type CustomStateReactPlugin = <S = any>(opt: { section: string }) => CustomState<S> & CustomStateSession;

/**
 * Options of pages/cliCustomState.ts
 */
export interface CliCustomStateOptions {
  // root of the tree for given project - all keys are relative to it
  section: string;
  // whose data. Not specified: default of the plugin (firebase: FB_EMAIL env var)
  user?: string;
}

/**
 * What node port returns: CustomState<S> ready to use immediately (no interactive session) + housekeeping
 */
export type CliCustomState<S = any> = CustomState<S> & {
  // stable unique identifier of the user the data belongs to
  userId: string;
  // release connections (firebase: deleteApp) - without it node process doesn't exit
  close: () => Promise<void>;
};

/**
 * Entry of a plugin for node: plain async factory. Example: pages/databases/firebase/cliFirebase.ts
 */
export type CustomStateCliPlugin = <S = any>(opt: CliCustomStateOptions) => Promise<CliCustomState<S>>;
