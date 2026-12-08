# Conversation Context - useCustomState playground (pages/services/custom_state)

Structure of the context-logger skill, kept next to the page instead of the context directory (user's request).
Self-contained: a future session should be able to continue without the original conversation.

## Overview

`pages/services/custom_state/index.html` + `custom_state.entry.tsx` is the canonical playground of the universal
"custom state" interface (`pages/useCustomState.ts`, contract `UseCustomStateReturn`). Rule from
`pages/databases/firebase/USAGE.md` ("Canonical playground"): every member of the interface must be reachable from
this page, and every change of the interface updates this page in the same change.

The interface stores a tree (objects, key -> value, primitives) per user and per `section`. Current implementation:
Firebase Realtime Database (`pages/databases/firebase/useFirebase.ts`), swappable in one line of `useCustomState.ts`.

## Objectives and Background

- Interface has to stay simple and storage agnostic: user wants to be able to replace firebase with another database
  later without touching components. ACID / transactions are explicitly NOT required.
- Trigger of the latest extension: URL shortener (`/url.html`, `pages/services/url/`) needed "last id", and the user
  wants paginated listing of children of a key + number of children.
- Playground must demonstrate every method; new methods got their own main tab with sub tabs ("avoid chaos").
- Navigation (which tab / sub tab is open) lives in the url (queryparams skill).

## Established Facts and Knowledge

### Files of the page

| file                                                                       | role                                                                                                                                                  |
| -------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pages/services/custom_state/index.html`                                   | html shell: `/css/gcp-css.css`, `/dist/custom_state.entry.bundle.css`, `preprocessed.js`, `firebase.core.entry.bundle.js`, the bundle. No `github.js` |
| `pages/services/custom_state/custom_state.entry.tsx`                       | the whole React app (services "imports" mode, bundled to `dist/custom_state.entry.bundle.js`)                                                         |
| `pages/services/custom_state/custom_state.entry.css`                       | layout only (columns, sections, lists); form controls styled by gcp-css                                                                               |
| `pages/tabs/Tabs.tsx` + `pages/tabs/vanilla-tabs.css`                      | React tabs (vanilla-tabs skill, React mode), controlled via `index` + `onChange`                                                                      |
| `pages/queryparams/core/*.ts`, `pages/queryparams/react/useQueryParams.ts` | queryparams skill copy (added in this change)                                                                                                         |
| `pages/CustomStateGate.tsx`                                                | shared "signing in / signed out / error" screen                                                                                                       |
| `pages/customStateSearch.ts`                                               | storage agnostic search helpers (LIKE patterns, `keyToPath`)                                                                                          |
| `pages/firebase.core.entry.jsx`                                            | defines `window.firebaseCoreEntry()` - exports of firebase sdk used by `useFirebase.ts`                                                               |

### Structure of the app (custom_state.entry.tsx)

- `Main` - h1 + main `Tabs` (outside `.gcp-css` on purpose, so gcp-css doesn't style tab buttons):
  1. "basic interface" - `BasicDemo`, section `custom_state_demo`
  2. "search" (lazy) - `SearchDemo`, section `search_demo`
  3. "list / count" (lazy) - `ListDemo`, section `search_demo` (same data as "search")
- Each tab mounts its own `useCustomState()` (own section). Lazy tabs mount their hook when opened; authentication
  is already done by the first one.
- `BasicDemo`: status table (section, ready, username, userId, error), signIn / signOut, form key + "send key as array"
  - data (json), presets, buttons get / set / push / del / typed example, log of calls, whole section tree (`get()`).
- `SearchDemo`: "create preset data" (overwrites whole `search_demo` with deterministic data from `buildSearchPreset()`,
  seeded Mulberry32 + words from `pages/services/generator/index`), sub tabs:
  - "searchByKey / searchByValue" (`keyvalue`), "searchObjects" (`objects`) - forms + example buttons with expected
    counts for case sensitive on / off,
  - "fetchMultiple" (`fetch`, component `FetchMultipleForm`) - keys one per line, examples, "load found paths as keys",
  - right column: found paths (click = memorise + get), fetchMultiple result, last call, whole section tree,
  - "use memorised path as key": get / set / del on a path returned by search.
- `ListDemo` (new): "create preset data" (same `buildSearchPreset()`), sub tabs:
  - "list (pagination)" (`list`): key, limit (`<input type=number>`, empty = all), reverse checkbox, examples;
    buttons "first page" (also calls `count()` for "page x of y"), "‹ previous" (`before: page.prev`),
    "next ›" (`after: page.next`), disabled when the cursor is undefined,
  - "count" (`count`): key + examples,
  - right column: current page (cursors + items table), count result, last call.

### Code snippets under every part (live)

- Request of the user: under every functional part of every tab a code snippet showing how to do it yourself
  (imports, how to create the hook, how to call with what), parameters updated live (e.g. list: "first page" shows
  the injected params, "next" updates them).
- `Snippet` component = read only `<ace-editor lang="typescript">` (ace-editor-web-component skill), created with
  `createElement` (no JSX typing for the custom element). Loader `<script type="module" ... data-main-ace>` in index.html.
  Wrapped in `.cs-snippet.no-gcp-css`.
- `snippet({ state, section, members, body })` builds: imports (`useCustomState`, `CustomStateGate`) + interfaces of the
  section as text (`stateTypeCode` - keep in sync with `DemoState` / `SearchState`) + hook + gate + body lines.
- Helpers: `js(value)` (value as code, undefined kept), `literal(obj)` (`{ limit: 5, after: "x" }` without undefined),
  `jsonCode(text)` (compact json or the raw text marked invalid).
- Places (data-testid): `snippet-status`, `snippet-operations` (key/data of the form + last call), `snippet-tree`,
  `snippet-search-preset`, `snippet-search-keyvalue`, `snippet-search-objects` (form values + last call),
  `snippet-fetch-multiple` (keys of the textarea), `snippet-search-path` (memorised path + value), `snippet-list-preset`,
  `snippet-list` (form -> first page; after a call: executed call, cursors, exact next / previous calls -
  state `lastList`), `snippet-count` (key + last result).
- Snippets in inactive (display: none) tabs initialise when the tab is opened (ace-editor waits for layout).

### Preset data (section `search_demo`)

- `strings`: 33 children (3 fixed mixed-case + 30 generated), key -> string
- `obj`: 18 children `person_00` ... `person_17` (3 fixed + 15 generated), key -> `{ name, surname, age, man }`
- Root of the section: 2 children. Counts used in hints of `listExamples` / `countExamples` / `patternExamples` -
  when `buildSearchPreset()` changes, verify all hints.

### Url state (queryparams)

Config at module level of `custom_state.entry.tsx` (`useTabs`), names of tabs (not indexes) in the url:

| param       | url key | values (first = default, not written to the url) | used by      |
| ----------- | ------- | ------------------------------------------------ | ------------ |
| `tab`       | `t`     | `basic` / `search` / `list`                      | `Main`       |
| `searchTab` | `s`     | `keyvalue` / `objects` / `fetch`                 | `SearchDemo` |
| `listTab`   | `l`     | `list` / `count`                                 | `ListDemo`   |

- `history: "push"` - back button returns to the previous tab. Unknown value in the url -> first tab.
- Order of the value lists = order of tabs on the screen (index of tab = index in the list). Adding a tab = add the
  value in the right place of the list.
- Only tabs are in the url, values of the forms are not (decision: "store all navigation tabs state in url").

## Important Decisions and Rationale

### New interface methods: `list` + `count` (not `transaction`, not `nextId`)

Considered options (discussion with the user):

| option                              | verdict | why                                                                                                        |
| ----------------------------------- | ------- | ---------------------------------------------------------------------------------------------------------- |
| `transaction(key, updater)`         | later   | most general, 1:1 with firebase `runTransaction`; user said ACID is not needed for now                     |
| `nextId(key)`                       | no      | single purpose method in a general api                                                                     |
| `increment(key, delta)`             | no      | firebase `increment()` doesn't return the new value -> race comes back, doesn't give ids                   |
| `update({ path: value, ... })`      | later   | atomic multi-path write, cheap (`update` already used by push), but doesn't solve id race                  |
| `setIfAbsent(key, data)`            | no      | needs retry loop on every page, `transaction` covers it                                                    |
| **`list(key, opt)` + `count(key)`** | **yes** | pagination is what the user needs; portable to any storage; last id = `list(key, {limit:1, reverse:true})` |

Shape of `list`:

```ts
list(key?, { limit?, after?, before?, reverse? }) => Promise<{ items: { key, value }[]; next?: string; prev?: string }>
count(key?) => Promise<number>
```

- Cursor (`after` / `before`) instead of offset / page number: firebase can't skip N items; cursor works in SQL,
  IndexedDB, Firestore, DynamoDB.
- `before` added on user's question "what if I would like to get the previous page" - native in firebase
  (`endBefore` + `limitToLast`), so previous page costs the same as next. Alternative (page keeps a stack of
  visited cursors) rejected: every paginating page would have to carry that bookkeeping.
- `after` / `before` / `next` / `prev` are relative to the direction of the list (also with `reverse: true`),
  so "next" / "previous" buttons have identical code for both directions.
- `items` is an array: keeps order and hides firebase arrays-with-null-holes for numeric keys.
- Order by key is part of the contract: integer-like keys numerically first, then the rest as text (firebase
  native order, a few lines of comparator elsewhere).

### Firebase mapping of `list` (pages/databases/firebase/useFirebase.ts)

- `ascending = reverse === Boolean(before)` = direction of travel in raw key order.
- ascending: `orderByKey() + startAfter(cursor) + limitToFirst(limit + 1)`;
  descending: `orderByKey() + endBefore(cursor) + limitToLast(limit + 1)`.
- One extra item tells whether there is more in the direction of travel. Opposite direction: there is more when we
  came with a cursor.
- Backward (`before`): items fetched moving away from the cursor, flipped to the order of the list.
- Children read with `snapshot.forEach()` (keeps query order), not `snapshot.val()`.
- Caller mistakes (`after` + `before` together, bad `limit`) are thrown before the try: they don't trigger the
  re-authentication retry used by every method of `useFirebase.ts`.

### `count` in firebase

Downloads the node with `get()` and counts non-null children (array holes are not children). Same cost as search.
Possible later optimisation without contract change: REST `?shallow=true`.

## Requirements and Constraints

- Project rules (AGENTS.md): no CLI commands by the assistant (user runs them), css only (nesting, no scss), keep
  existing comments, comments above new functions, `data-testid` on every interactive element, no negated
  conditions with `else`, no premature `useCallback`.
- Playground rule: every interface member reachable from this page, member list in USAGE.md section 6 updated.
- Firebase core (`pages/firebase.core.entry.jsx`) has to export every sdk function used by `useFirebase.ts` -
  added: `query`, `orderByKey`, `limitToFirst`, `limitToLast`, `startAfter`, `endBefore`.
- queryparams `.ts` files import each other with `.ts` extension - fine here (`useCustomState.ts` already does that).

## User Preferences

- Explicit: short answers, "done" + list of changed files, no long summaries; Sempronius Densus as greeting.
- Explicit: interface simple + future proof for another database; no ACID needed.
- Explicit: demo of new methods in a new tab, sub tabs when needed; navigation state in the url.

## Current State

Done (not yet built / run - user runs build and tests):

- `pages/useCustomState.ts`: `ListOptions`, `ListItem`, `ListResult`, `list`, `count` in `UseCustomStateReturn`, header comment.
- `pages/firebase.core.entry.jsx`: query functions exported.
- `pages/databases/firebase/useFirebase.ts`: `list`, `count`.
- `pages/queryparams/` copy of the skill (core + react).
- `custom_state.entry.tsx`: url-driven tabs (`useTabs`), new tab "list / count" (`ListDemo`).
- `pages/databases/firebase/USAGE.md`: section G, table, member list.

## Open Questions

- URL shortener (`pages/services/url/url.entry.tsx`) still uses stored `lastId` (get + set). Switch to
  `list("urls", { limit: 1, reverse: true })`? Trade-off: deleting the newest record would hand its id out again
  (old short link would point to a new url). Stored `lastId` never reuses ids. Not decided.
- `transaction` / `update` - postponed until a real need.
- Are there unit tests / mocks implementing `UseCustomStateReturn` which now miss `list` / `count`? Not checked
  (would need reading `tests/`).

## Next Steps

1. User: build (`make build` or dev server) + open `/pages/services/custom_state/index.html?t=list`, click
   "create preset data", walk pages forward / backward with and without reverse, check counts from the hints.
2. Check back / forward button of the browser between tabs (history push).
3. Decide the url shortener `lastId` question above.
