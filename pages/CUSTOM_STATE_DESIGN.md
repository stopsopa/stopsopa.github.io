# Custom state - design blueprint

Read this before changing anything around `useCustomState` / `cliCustomState`. How to **use** it: [CUSTOM_STATE_REACT.md](CUSTOM_STATE_REACT.md) (hook), [CUSTOM_STATE_CLI.md](CUSTOM_STATE_CLI.md) (node scripts, shell).
Paths relative to the project root.

## 1. Why it looks like this

Goal: one clearly defined INTERFACE of a per user, per section tree storage, delivered to react and to node, with the
storage (today Firebase Realtime Database) replaceable without touching consumers.

Before: the contract existed only as the return type of a react hook, and the hook mixed authentication, paths,
firebase calls, retry and generic logic. Node had a second, independent implementation which drifted from it.

Observation the design stands on: Firebase in the browser and Firebase in node differ only in

1. **session** - browser: popup + tokens + react state, node: service account, ready immediately
2. **syntax of 5 primitive calls** - `set(ref(db, path), data)` vs `db.ref(path).set(data)`

So: session stays outside of the interface (each side handles it), the 5 primitives are a tiny **driver** (the only
thing written twice), everything else is written once in plain typescript.

## 2. Layers and files

```text
pages/
  useCustomState.ts            PORT react  - hook, what components import
  cliCustomState.ts            PORT node   - async factory, what scripts import
  CustomStateGate.tsx          react helper: screen for "signing in / signed out / error"
  CUSTOM_STATE_REACT.md        usage of the react port
  CUSTOM_STATE_CLI.md          usage of the node port and of cli.ts
  CUSTOM_STATE_DESIGN.md       this file

  customState/                 STORAGE AGNOSTIC - knows nothing about firebase, react, node
    interface.ts               THE INTERFACE - types only
    createCustomState.ts       all logic written once on top of a driver
    search.ts                  LIKE pattern search over a plain tree, keyToPath()
    memoryDriver.ts            in-memory driver: for tests, and the smallest example of a driver

  databases/firebase/          PLUGIN firebase - the only place importing firebase
    path.ts                    userId(email), sectionRoot(email, section) - pure, shared by both sides
    driverWeb.ts               5 primitives, firebase web sdk
    driverAdmin.ts             5 primitives, firebase-admin
    useFirebase.ts             plugin entry for react: session + driverWeb
    cliFirebase.ts             plugin entry for node: service account + driverAdmin
    lib.ts                     creates firebase-admin app from env (+ old api, see section 8)
    cli.ts, cli.md             command line tool over pages/cliCustomState.ts

tests/customState/createCustomState.test.ts    contract tested against memoryDriver
```

Direction of imports, never the other way:

```text
ports (pages/*.ts)  ->  plugin entry (databases/<storage>/use*.ts | cli*.ts)  ->  customState/
```

- `customState/` imports nothing from outside of itself
- a plugin imports `customState/` and its own sdk; from the ports only `import type`
- components import only `pages/useCustomState.ts`, scripts only `pages/cliCustomState.ts`

Two ports and two entries per plugin because one file can't serve both environments: the browser bundle must never
reach `firebase-admin`, node must never reach react / `window`.

## 3. THE INTERFACE: `pages/customState/interface.ts`

| type                                                                                                  | role                                                                                                                                      |
| ----------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `CustomState<S>`                                                                                      | the 10 data methods: `get set del push fetchMultiple searchByKey searchByValue searchObjects list count`. Every port exposes exactly this |
| `CustomStateSession`                                                                                  | `ready error username userId signIn signOut` - only for ports with interactive login                                                      |
| `CustomStateDriver`                                                                                   | 5 raw primitives a storage provides                                                                                                       |
| `CustomStateReactPlugin`                                                                              | `<S>(opt: { section }) => CustomState<S> & CustomStateSession` (a hook)                                                                   |
| `CustomStateCliPlugin`                                                                                | `<S>(opt: { section, user? }) => Promise<CliCustomState<S>>`                                                                              |
| `CliCustomState<S>`                                                                                   | `CustomState<S> & { userId, close }`                                                                                                      |
| `StateKey`, `ListOptions`, `ListResult`, `SearchOptions`, `StateValue`, `StateItem`, `StateFieldName` | arguments / results and typing of values by key (generic `S`)                                                                             |

`UseCustomStateReturn<S>` (in `pages/useCustomState.ts`) = `CustomState<S> & CustomStateSession`.
Both ports re-export the types, a consumer needs one import.

Driver - absolute paths, knows nothing about users, sections, patterns, pagination:

```ts
interface CustomStateDriver {
  read(path): Promise<any>; // null when nothing is there
  write(path, data): Promise<void>; // overwrite
  remove(path): Promise<void>;
  newKey(path): string | Promise<string>; // unique child key sortable by creation time, writes nothing
  // direct children ordered by key (integer-looking keys first numerically, then text),
  // returned in the order of travel: ascending -> lowest first, otherwise highest first; cursor is exclusive
  children(path, { ascending, cursor?, limit? }): Promise<ListItem[]>;
}
```

`get`=read, `set`=write, `del`=remove, `push`=newKey+write, `list`=children, `fetchMultiple` / `search*` / `count`=read + code.

## 4. Core: `pages/customState/createCustomState.ts`

`createCustomState<S>({ driver, root }) -> CustomState<S>`

- `root`: absolute path of the section, string or function. Function is called on every operation - throw from it
  when the root is not known yet (react before authentication), the operation rejects with that error.
- owns: key -> path (`keyToPath`), validation, `push` returning only the key, the whole cursor algorithm of `list`
  (`ascending = reverse === Boolean(before)`, asks the driver for `limit + 1` to know whether there is more),
  `count` (read + count non-null children), `fetchMultiple` (parallel reads), search (read subtree + `search.ts`)
- contract rules it guarantees: search returns paths relative to the section, absolute path of the storage never
  leaks; order of `list` is always by key as described above

Hard rules for everything in `customState/` and for whatever `pages/cliCustomState.ts` imports:

- no react, firebase, `inspc`, `window`, `localStorage`, `process`
- only erasable typescript (no enums, no parameter properties), `import type` for types, `.ts` in import paths -
  node executes it directly (native type stripping), esbuild bundles the same files for the browser

## 5. Firebase plugin

Layout in the database: `users/<userId>/<section>/<key>`, `userId` = email with `.` replaced by `,` (`path.ts`).
Security rules rely on it: `".write": "$email === auth.token.email.replace('.', ',')"`.

Browser (`useFirebase.ts`):

- firebase sdk is not bundled - comes from `window.firebaseCoreEntry()` (`/dist/firebase.core.entry.bundle.js`)
- session: `reCreateSession()` - `signInWithCredential` from tokens in `localStorage` (`idToken`, `accessToken`),
  fallback `signInWithPopup`; state `user` (drives `ready`), `username`, `error`
- data: `useMemo(() => createCustomState({ driver: withReauth(driverWeb), root }), [user, section])` - methods are
  stable between renders
- `withReauth(driver, onFail, reauth)`: wraps each primitive - on error `setUser(undefined)`, on the first failure
  since the last success re-authenticate, wait 1s, retry once; otherwise rethrow
- debugging helpers on `window`: `expirationData()`, `__refresh()` - deliberately not in the interface

Node (`cliFirebase.ts`):

- `lib.ts` `getFirebase()` creates the firebase-admin app from `FB_CLIENT_EMAIL`, `FB_PRIVATE_KEY`,
  `FB_PRIVATE_KEY_ID`, `FB_PROJECT_ID` (optional `FB_DATABASE_URL`); user from option `user` or `FB_EMAIL`
- returns `{ ...createCustomState({ driver: driverAdmin(db), root }), userId, close }`; `close` = `deleteApp` of the
  default app shared by the whole process

Both drivers map `children()` to `orderByKey` + `startAfter` / `endBefore` + `limitToFirst` / `limitToLast`
(descending result reversed) and read it with `snapshot.forEach` (keeps order; callback must not return truthy value).

`cli.ts`: dispatcher `[method] [key]` + json on stdin over `pages/cliCustomState.ts`. Firebase specific in it:
`getroot` and printing absolute paths for `set` / `push` / `del` (via `path.ts`) - that is why it lives in this folder.

## 6. Ports and swapping the storage

Each port is: header documentation + `const implementation = <plugin entry>` + thin function validating `section`.
Swapping the storage = change of that one import in `pages/useCustomState.ts` and `pages/cliCustomState.ts`.

New storage (e.g. `pages/databases/sqlite/`):

1. driver(s) with the 5 primitives - run `tests/customState/createCustomState.test.ts` against it (swap the driver in `make()`)
2. `use<Name>.ts` (`CustomStateReactPlugin`) and / or `cli<Name>.ts` (`CustomStateCliPlugin`) - only the side which makes sense
3. usually `createCustomState({ driver, root })`; a storage which can do something natively (real `count`, search)
   may implement `CustomState<S>` directly - ports depend only on the plugin signatures

Planned, not implemented (add with the second plugin): choice by name.

```ts
// pages/useCustomState.ts - static imports
const implementations = { firebase: useFirebase } satisfies Record<string, CustomStateReactPlugin>;
useCustomState<MyState>({ section, implementation: "firebase" });

// pages/cliCustomState.ts - lazy, node loads only the sdk of the chosen plugin
const implementations = { firebase: () => import("./databases/firebase/cliFirebase.ts") };
```

Limits: in react `implementation` must be constant for the lifetime of the component (plugins are hooks); static
imports put all react plugins into every bundle (keep them thin, lazy load heavy sdk inside the plugin); switching
doesn't migrate data.

## 7. When changing the interface

In one change: `interface.ts` -> `createCustomState.ts` (+ test) -> drivers if a new primitive is needed (all of them,
`memoryDriver.ts` included) -> `cli.ts` + `cli.md` -> playground `pages/services/custom_state/` ->
`CUSTOM_STATE_REACT.md` + `CUSTOM_STATE_CLI.md` (the data methods are described in both).

Prefer building a new method from existing primitives over adding a primitive. Optional primitive is fine
(e.g. `count?(path)`: core uses it when present, falls back to read + count).

## 8. Known inconsistencies / open decisions

Kept as they were before the redesign, not decided yet:

1. **Dots in keys**: `driverAdmin.ts` replaces `.` with `,` in the whole path (legacy of old `lib.ts`), `driverWeb.ts`
   doesn't (firebase throws). Should be one behaviour - check existing data written from cli before changing.
2. **`set()` / `push()` without `data`** write `{}` (firebase: removes the node). `cli.ts` demands data itself.
   Candidate: throw in the core - search pages calling `set(` without data first.
3. **cli prints absolute paths** for `set` / `push` / `del`; the interface returns only the key for `push`.
4. **Old api of `lib.ts`** (`getSection`, `getPath`, `setPath`, `pushPath`, `delPath`, `resolvePath`) is untouched and
   not used by the new code (`cliFirebase.ts` uses only `getFirebase` / `deleteApp`). Find usages, migrate to
   `pages/cliCustomState.ts`, remove.
5. `pages/customStateSearch.ts` only forwards to `pages/customState/search.ts` - remove when nothing imports it.
6. `count` and search download the whole subtree. If slow: optional `count` primitive (firebase REST `?shallow=true`).

Not in scope so far: realtime subscriptions, transactions / atomic multi path update, web authentication usable
without react (easy now: driver and core are plain, only the session in `useFirebase.ts` is react).

## 9. Verification

1. `npx tsc`
2. `/bin/bash test.sh tests/customState`
3. playground `pages/services/custom_state/index.html` by hand: every method, sign out / sign in
4. `cli.ts`: every method from `pages/databases/firebase/cli.md`
