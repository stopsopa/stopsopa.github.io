# Redesign: one custom state INTERFACE, ports for react and cli

Paths relative to the project root.

## 0. Status

Implemented: steps 1-6 from section 7, with the structure from section 10. Not executed by anybody yet - to verify:

1. `npx tsc` (types of everything)
2. `/bin/bash test.sh tests/customState` (contract against the in-memory driver)
3. playground `pages/services/custom_state/index.html` by hand: every method, sign out / sign in
4. `cli.ts`: every method from `pages/databases/firebase/cli.md`

Differences from the plan below:

- `newKey` of the driver may return a promise (the browser driver has to await `window.firebaseCoreEntry()`)
- `root` of `createCustomState()` may be a function (react: user is not known before authentication is finished)
- `pages/customStateSearch.ts` is left as one line forwarding to `pages/customState/search.ts` - remove it when
  a search for `customStateSearch` shows no other importer
- `lib.ts` is untouched (step 7 not done): old api `getSection` / `getPath` / ... still there, `cliFirebase.ts` uses
  only `getFirebase()` from it

Decisions from section 8 were not answered, so everywhere **the current behaviour was kept**:

1. cli `push` still prints the absolute path (also `set` / `del`) - computed in `cli.ts`, the interface returns the key
2. dots in keys: node driver (`driverAdmin.ts`) still replaces them with commas, browser driver doesn't
3. `set()` / `push()` without `data` still write `{}`; `cli.ts` still demands data on stdin
4. old api of `lib.ts` kept
5. `getroot` kept in `cli.ts` (uses `path.ts`)

Behaviour which did change in the browser:

- a method called before `ready: true` rejects with "not authenticated yet" (before: request to `users/undefined/...`,
  then popup)
- `get` rejects on firebase error like permission denied (before: `onValue` had no error callback, the promise never
  settled), so re-authentication works for reads too
- after re-authentication the retry waits 1 second in every method (before: only `set`)
- logging: successful operations are not dumped to the console anymore, errors are (in `withReauth`)

## 1. Diagnosis (state today)

- `pages/useCustomState.ts` - the contract (`UseCustomStateReturn`) is good, but it exists only as a return type of
  a **react hook**. Data operations (`get`, `set`, `list`...) and session (`ready`, `error`, `signIn`...) are one type.
- `pages/databases/firebase/useFirebase.ts` - here is the real binding. All of this lives inside one hook body:
  1. authentication (popup, tokens in `localStorage`, `useState`)
  2. building of the path `users/<user>/<section>/<key>`
  3. calls of firebase web sdk
  4. re-authentication + retry, copy pasted in every method
  5. logic which is not firebase specific at all: algorithm of `list()` cursors, `count`, `fetchMultiple`, search
- `pages/databases/firebase/lib.ts` - second, independent implementation for node (firebase-admin). Own interface
  (`FirebaseSection`), only `get/set/push/del`, and it already drifted from the contract:
  - `push` returns the full path (contract: only the generated key)
  - dots in keys are replaced with commas (web doesn't do it)
  - no `fetchMultiple`, `search*`, `list`, `count`

So the answer to "is `useCustomState.ts` too bound to react or is the problem in `useFirebase.ts`": both a bit.
The contract is fine, but it is typed as a hook, and the only implementation mixes 5 concerns in one hook,
so nothing of it can be reused from node.

## 2. The idea

The fear: "firebase for cli and firebase for web will look completely different".
After reading both implementations: they differ only in two things:

1. **session** - web: popup + tokens + react state. cli: service account, ready immediately.
2. **syntax of 5 primitive calls** - `set(ref(db, path), data)` vs `db.ref(path).set(data)`.

Everything else (10 methods of the contract, validation, paths, cursors, search) is identical and not even firebase
specific. So:

- session stays outside of the INTERFACE - each port handles it its own way
- the 5 primitives become a tiny **driver** - the only thing written twice (about 40 lines each)
- everything else is written **once**, in plain typescript, on top of the driver

```text
            pages/customState.ts            THE INTERFACE: CustomState<S> (10 data methods) + CustomStateDriver
                     |
            pages/createCustomState.ts      all logic, written once: createCustomState({ driver, root }) -> CustomState<S>
                     |                      no react, no window, no firebase, no process
        +------------+-------------+
        |                          |
 firebase/driverWeb.ts      firebase/driverAdmin.ts     5 primitives each, firebase is only here
        |                          |
 firebase/useFirebase.ts    firebase/lib.ts             session: popup + react state | service account
        |                          |
 pages/useCustomState.ts    firebase/cli.ts             ports: react hook | command line
```

Another storage later = another driver. Another port later (vanilla js page, http server) = `createCustomState()`
with existing driver + own session handling.

## 3. Layer 1 - THE INTERFACE: `pages/customState.ts`

Types only, no runtime code. Moved from `pages/useCustomState.ts` without changes: `StateKey`, `SearchOptions`,
`ListOptions`, `ListItem`, `ListResult`, `StateValue`, `StateItem`, `StateFieldName` and the header documentation.

`UseCustomStateReturn` is split in two:

```ts
/**
 * Source of truth: fundamental operations on the tree stored in one section.
 * Every port (react, cli, ...) exposes exactly this.
 */
export interface CustomState<S = any> {
  get;
  set;
  del;
  push;
  fetchMultiple;
  searchByKey;
  searchByValue;
  searchObjects;
  list;
  count;
  // signatures exactly as in UseCustomStateReturn today
}
```

and in `pages/useCustomState.ts` (react port) stays only what is react/session specific:

```ts
export interface CustomStateSession {
  ready: boolean;
  error: any;
  username: string | undefined;
  userId: string | undefined;
  signIn: () => Promise<void>;
  signOut: () => Promise<void>;
}

export type UseCustomStateReturn<S = any> = CustomState<S> & CustomStateSession;
```

Result for components: `UseCustomStateReturn` has the same shape as today - no page changes.
`pages/useCustomState.ts` re-exports all types from `pages/customState.ts`, so existing imports keep working.

The driver - what a storage has to provide:

```ts
/**
 * Raw primitives of the storage. Paths are absolute ("users/john,doe@gmail,com/my_section/todos/abc"),
 * driver knows nothing about users, sections, patterns nor pagination.
 */
export interface CustomStateDriver {
  // value / subtree, null when nothing is there
  read(path: string): Promise<any>;
  // overwrite
  write(path: string, data: any): Promise<void>;
  remove(path: string): Promise<void>;
  // new unique key for a child of the path, sortable by time of creation. Doesn't write anything
  newKey(path: string): string;
  /**
   * Direct children ordered by key (integer-looking keys first numerically, then the rest as text).
   * Returned in the order of travel: ascending from the cursor up, otherwise from the cursor down.
   * No cursor: from the first (ascending) or from the last key.
   */
  children(path: string, q: { ascending: boolean; cursor?: string; limit?: number }): Promise<ListItem[]>;
}
```

Why these 5: `get`=read, `set`=write, `del`=remove, `push`=newKey+write, `list`=children,
`fetchMultiple`/`search*`/`count`=read + code. Nothing else is needed today.
Later, if `count` gets slow: optional `count?(path)` in the driver, core uses it when present. Not now.

## 4. Layer 2 - logic written once: `pages/createCustomState.ts`

```ts
export default function createCustomState<S = any>(opt: {
  driver: CustomStateDriver;
  // absolute path of the section, e.g. "users/john,doe@gmail,com/my_section"
  root: string;
}): CustomState<S>;
```

Moved here from `useFirebase.ts` (logic unchanged, only firebase calls replaced by driver calls):

- key -> path (`keyToPath` from `pages/customStateSearch.ts`) and `root + path`
- validation of arguments (`list`: `after` + `before`, `limit`; `fetchMultiple`: array)
- `push`: `newKey` + `write`, returns only the key
- `list`: the whole cursor algorithm (`ascending = reverse === Boolean(before)`, limit + 1, `next` / `prev`, flip)
- `count`, `fetchMultiple`, `searchByKey`, `searchByValue`, `searchObjects` (uses `pages/customStateSearch.ts` as today)

Rules for this file and for `pages/customState.ts`, `pages/customStateSearch.ts`:

- no import of react, firebase, `inspc`, no `window`, `localStorage`, `process`
- only erasable typescript (no enums, no parameter properties), `import type` for types, `.ts` in import paths -
  because `cli.ts` is executed by node directly, without a bundler

Bonus: with in-memory driver (30 lines, `Map` or plain object) the whole contract is testable in vitest without
firebase. The same test file can later run against any new driver.

## 5. Layer 3 - firebase drivers (the only code written twice)

`pages/databases/firebase/driverWeb.ts` - `createFirebaseWebDriver(getCore)` where `getCore` is
`window.firebaseCoreEntry`. Modular sdk: `ref`, `set`, `remove`, `push().key`, `onValue(..., { onlyOnce: true })`,
`query` + `orderByKey` + `startAfter` / `endBefore` + `limitToFirst` / `limitToLast`.

`pages/databases/firebase/driverAdmin.ts` - `createFirebaseAdminDriver(db)`. Chained sdk: `db.ref(path).get()`,
`.set()`, `.remove()`, `.push().key`, `.orderByKey().startAfter().limitToFirst()`.

Mapping of `children()` in both: ascending -> `startAfter(cursor)` + `limitToFirst(limit)`, otherwise
`endBefore(cursor)` + `limitToLast(limit)` and reverse the result. Read with `snapshot.forEach` (keeps the order).

`pages/databases/firebase/firebasePath.ts` - shared by both sides, pure:
`userId(email)` (dots -> commas) and `sectionRoot(email, section)` -> `users/<userId>/<section>`.
Today this is duplicated in `useFirebase.ts` and `lib.ts`.

## 6. Layer 4 - ports

### react: `useFirebase.ts` + `pages/useCustomState.ts`

`useFirebase.ts` shrinks to session only:

1. authentication exactly as today (`reCreateSession`, tokens, `signOut`, `window.expirationData`)
2. data methods:

```ts
const state = useMemo(
  () => createCustomState<S>({ driver: withReauth(webDriver, reCreateSession), root: sectionRoot(username, section) }),
  [user, section]
);

return { ready: Boolean(user), error, username, userId: user, signIn, signOut, ...state };
```

3. `withReauth(driver, reauth)` - small decorator in `useFirebase.ts`: wraps each of the 5 primitives with what is
   today copy pasted in every method (on error: `setUser(undefined)`, once `reCreateSession()`, retry, flag
   `autoTryToReAuthenticate`). Written once instead of 5 times.

`pages/useCustomState.ts` stays the entry point for components, same signature, same "one line choosing the
implementation". Components and `pages/CustomStateGate.tsx` don't change.

Side effect to verify on the playground: methods get stable identity between renders (today they are recreated on
every render).

### cli: `lib.ts` + `cli.ts`

`lib.ts`: `getFirebase()` keeps creating the admin app (credentials from env). New in the returned object:

```ts
// CustomState of the section - the same interface as in react
getCustomState: <S = any>(section: string, email?: string) => CustomState<S>;
// = createCustomState({ driver: createFirebaseAdminDriver(db), root: sectionRoot(email ?? FB_EMAIL, section) })
```

Session on this side = service account, so no `ready` / `signIn` - `getCustomState()` is usable immediately.
"Other user" (`user` option of the old api) is just another `root`.

`cli.ts` becomes a thin dispatcher over `CustomState`: positional `[method] [key]`, the rest of arguments from stdin
json as today, extended with fields for the new methods:

| method          | stdin json (besides optional `section`)       |
| --------------- | --------------------------------------------- |
| `get`, `del`    | -                                             |
| `set`, `push`   | `data`                                        |
| `fetchMultiple` | `keys`                                        |
| `searchByKey`   | `pattern`, `opt`                              |
| `searchByValue` | `pattern`, `opt`                              |
| `searchObjects` | `field`, `pattern`, `opt`                     |
| `list`          | `opt` (`limit`, `after`, `before`, `reverse`) |
| `count`         | -                                             |
| `getroot`       | - (cli only extra, not part of the INTERFACE) |

Output: json of what the method returned. This is the original task (reflect the extended interface in `cli.ts`
and `cli.md`) - after the redesign it is a `switch` with one line per method and can't drift again, because
`cli.ts` is typed against `CustomState`.

## 7. Steps (each one leaves the project working)

1. `pages/customState.ts`: move types, split `CustomState` / `CustomStateSession`, add `CustomStateDriver`.
   `pages/useCustomState.ts` re-exports. No behaviour change.
2. `pages/createCustomState.ts` + in-memory driver + vitest tests of the contract in `tests/`.
3. `firebasePath.ts`, `driverWeb.ts`, refactor of `useFirebase.ts`. Check by hand on the playground
   `pages/services/custom_state/index.html` (every method, sign out / sign in, expired token).
4. `driverAdmin.ts`, `getCustomState()` in `lib.ts`.
5. `cli.ts` on `CustomState` + all methods, `cli.md` updated.
6. Docs: `pages/databases/firebase/USAGE.md` (point to `pages/customState.ts` as the contract, mention cli port),
   header comments of `useCustomState.ts` / `useFirebase.ts` / `lib.ts`.
7. Old api of `lib.ts` (`getSection`, `getPath`, `setPath`, `pushPath`, `delPath`): find usages, migrate, remove.

## 8. Decisions needed before implementation

1. **`push` in cli prints the full path today** (`users/<user>/<section>/todos/-Nxi...`), contract returns only the key.
   Recommendation: print only the key (same as web). Breaks scripts which parse the current output.
2. **Dots in keys.** `lib.ts` replaces `.` with `,` in every key, web doesn't (firebase throws on a key with a dot).
   One behaviour has to win, and it belongs to both firebase drivers (firebase limitation, not part of the INTERFACE).
   Recommendation: no silent replace - let it throw in both, caller decides how to encode. Check first whether
   existing data written by cli depends on it.
3. **`set()` without `data`.** Web writes `{}` (which in firebase removes the node), cli throws.
   Recommendation: throw in `createCustomState` - but it changes web behaviour for a page calling `set({ key })`
   to clear something. Needs a search through pages using `set(` before deciding.
4. **Old api of `lib.ts`** (step 7): remove, or keep as thin wrappers over `getCustomState()`? Depends on who uses it -
   I need permission to search the project for `getSection(` / `getPath(` / `setPath(` / `pushPath(` / `delPath(`.
5. ~~Location of files~~ - decided, see section 10.
6. **`getroot` in cli** is firebase specific (prints `users/<user>/<section>/<key>`), so it can't go through
   `pages/cliCustomState.ts`. Recommendation: `cli.ts` stays in `pages/databases/firebase/` and imports `sectionRoot`
   from `path.ts` only for this one command. Alternative: drop `getroot`.

## 9. Not in scope

- realtime subscriptions (`onValue` without `onlyOnce`) - not in the contract today
- extracting web authentication from the hook to plain js (session usable without react). Becomes easy after this
  redesign (driver and core are already plain), do it when the first non-react page needs it.
- transactions / atomic multi path update

## 10. Directory structure and plugins

This section **overrides file locations** used in sections 2-7 (the layers and their responsibilities stay the same).

### Structure

```text
pages/
  useCustomState.ts            PORT react  - final api for components (stays where it is)
  cliCustomState.ts            PORT node   - esm library for cli / scripts (new, native type stripping, no build)
  CustomStateGate.tsx          react only helper (stays)

  customState/                 STORAGE AGNOSTIC - nothing here knows about firebase, react or node
    interface.ts               THE INTERFACE: CustomState<S>, CustomStateDriver, all key / list / search types,
                               signatures of plugins (below)
    createCustomState.ts       all logic written once on top of a driver
    search.ts                  today pages/customStateSearch.ts (moved)
    memoryDriver.ts            in-memory driver: for vitest and as the reference "how to write a driver"

  databases/firebase/          PLUGIN firebase - the only place importing firebase
    path.ts                    userId(email), sectionRoot(email, section)
    driverWeb.ts               5 primitives, firebase web sdk
    driverAdmin.ts             5 primitives, firebase-admin
    useFirebase.ts             entry of the plugin for react: session (popup, tokens) + driverWeb
    cliFirebase.ts             entry of the plugin for node: service account + driverAdmin
    lib.ts                     creation of firebase-admin app from env (used by cliFirebase.ts)
    cli.ts                     command line tool, uses pages/cliCustomState.ts
    cli.md, USAGE.md
```

Direction of imports (never the other way):

```text
ports (pages/*.ts)  ->  plugin entry (databases/<storage>/use*.ts | cli*.ts)  ->  customState/
```

- `customState/` imports nothing from outside of itself
- a plugin imports `customState/` and its own sdk, never the ports (only `import type` from `interface.ts`)
- components import only `pages/useCustomState.ts`, scripts only `pages/cliCustomState.ts`

### Why two ports and two entries per plugin

One file can't serve both: the browser bundle must never reach `firebase-admin` (node only) and node must never reach
react / `window`. So the split by environment goes through the whole stack, and what is shared between the two sides
is exactly `customState/` (+ pure helpers of the plugin like `path.ts`).

### What a plugin is

A plugin = implementation of THE INTERFACE for one storage. It provides up to two entries, signatures defined in
`customState/interface.ts`:

```ts
// react flavour - a hook (exists today as CustomStateImplementation)
export type CustomStateReactPlugin = <S = any>(opt: { section: string }) => CustomState<S> & CustomStateSession;

// node flavour - plain async factory
export type CustomStateCliPlugin = <S = any>(opt: { section: string; user?: string }) => Promise<CliCustomState<S>>;

export type CliCustomState<S = any> = CustomState<S> & {
  // stable id of the user the data belongs to
  userId: string;
  // release connections (firebase: deleteApp) - without it node process doesn't exit
  close: () => Promise<void>;
};
```

Normally a plugin is: driver (5 primitives) + session handling + `createCustomState({ driver, root })`.
But the ports depend only on the two signatures above - a plugin which can do something better natively
(e.g. sql storage with real `count` / search) can implement `CustomState<S>` directly without the driver.

New storage (e.g. `pages/databases/sqlite/`): `driver*.ts`, `useSqlite.ts` and / or `cliSqlite.ts`. Only the side
which makes sense has to exist (sqlite: cli only, `localStorage`: react only).

### Ports: method by method, swap by one import

`pages/useCustomState.ts` (as today, only the type comes from `customState/interface.ts`):

```ts
import useFirebase from "./databases/firebase/useFirebase.ts";

// the only place which decides what storage is used
const implementation: CustomStateReactPlugin = useFirebase;

export default function useCustomState<S = any>({ section }: UseCustomStateOptions): UseCustomStateReturn<S> {
  return implementation<S>({ section });
}
```

`pages/cliCustomState.ts` (new):

```ts
import cliFirebase from "./databases/firebase/cliFirebase.ts";

// the only place which decides what storage is used
const implementation: CustomStateCliPlugin = cliFirebase;

/**
 *   const state = await cliCustomState<MyState>({ section: "my_namespace" });
 *   try {
 *     const page = await state.list("todos", { limit: 20 });
 *   } finally {
 *     await state.close();
 *   }
 */
export default function cliCustomState<S = any>(opt: CliCustomStateOptions): Promise<CliCustomState<S>> {
  return implementation<S>(opt);
}
```

Both ports also re-export the types from `customState/interface.ts`, so a consumer needs one import.
Swapping the storage = change of the import line in these two files.

### Later: choice of the plugin by name

Not needed while there is one storage - add it with the second plugin. Shape:

```ts
// pages/useCustomState.ts
const implementations = {
  firebase: useFirebase,
  // local: useLocalStorage,
} satisfies Record<string, CustomStateReactPlugin>;

useCustomState<MyState>({ section: "my_namespace", implementation: "firebase" }); // default: "firebase"
```

```ts
// pages/cliCustomState.ts - lazy, so node loads only the sdk of the chosen plugin
const implementations = {
  firebase: () => import("./databases/firebase/cliFirebase.ts"),
  // sqlite: () => import("./databases/sqlite/cliSqlite.ts"),
} satisfies Record<string, () => Promise<{ default: CustomStateCliPlugin }>>;

await cliCustomState<MyState>({ section: "my_namespace", implementation: "sqlite" });
```

`implementation` is typed as `keyof typeof implementations`, so a typo is a compile error and the list of plugins
is in one visible place per port.

Limits to know about:

- react: `implementation` has to be constant for the lifetime of the mounted component - plugins are hooks,
  changing the name between renders breaks rules of hooks (different hooks called in the same place).
- react: plugins are imported statically, so every bundle contains all of them. Fine while they are thin
  (firebase sdk itself is not bundled, it comes from `window.firebaseCoreEntry`). If one gets heavy: lazy `import()`
  inside that plugin, not in the port.
- data is not migrated by switching the name - each storage has its own content.

### Changes to the steps from section 7

- step 1: types go to `pages/customState/interface.ts`; `pages/customStateSearch.ts` moves to
  `pages/customState/search.ts` (fix its imports - allowed search for `customStateSearch` needed)
- step 2: `pages/customState/createCustomState.ts` + `pages/customState/memoryDriver.ts`
- step 3: `path.ts` instead of `firebasePath.ts`
- step 4: `cliFirebase.ts` (plugin entry) instead of `getCustomState()` in `lib.ts`; `lib.ts` only creates the app.
  Then new `pages/cliCustomState.ts`
- step 5: `cli.ts` imports `pages/cliCustomState.ts`, not `lib.ts`
