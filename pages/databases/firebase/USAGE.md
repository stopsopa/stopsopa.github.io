# Quick Integration Guide: `useCustomState`

Universal state hook persisting tree-structured data to Firebase Realtime Database scoped per user and section namespace.

## 1. Prerequisites in HTML

The runtime requires environment variables (`preprocessed.js`) and the core Firebase bridge (`firebase.core.entry.bundle.js`) loaded before your entry bundle:

```html
<script src="/public/preprocessed.js?my-app"></script>
<script type="module" src="/dist/firebase.core.entry.bundle.js"></script>
<script type="module" src="/dist/my-app.entry.bundle.js"></script>
```

## 2. Import & Hook Setup

```tsx
import useCustomState from "./path/to/useCustomState";

interface TodoItem {
  text: string;
  done: boolean;
}

// type of the whole tree stored in the section
interface MyState {
  todos?: Record<string, TodoItem>;
}

const { ready, error, username, userId, get, set, push, del, signIn, signOut } = useCustomState<MyState>({
  section: "my_namespace", // isolates database root: users/<user_email>/<section>
});
```

Every page/service has to use its own unique `section` and should define and pass its own type of data (`MyState` above).
With it `get` / `set` / `push` are typed by the key: `get("todos")` returns `Record<string, TodoItem> | undefined | null`,
`get(`todos/${id}`)` returns `TodoItem | null`, `data` of `set({ key: ["todos", id], data })` and `push({ key: "todos", data })`
has to be `TodoItem`. Key known only in runtime (plain `string`) gives `any`. In `*.jsx` describe the type with JSDoc
(example: `pages/portsregistry/portsregistry.entry.jsx`).

That is the complete interface. Nothing in it is Firebase specific - Firebase is only the current implementation
(`pages/databases/firebase/useFirebase.ts`) and can be swapped in `pages/useCustomState.ts` without touching components.
Don't import `useFirebase.ts` in components.

How it is composed (more: `pages/REDESIGN_INTERFACE.md`):

| layer    | file                                                                 | what                                                                                           |
| -------- | -------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| contract | `pages/customState/interface.ts`                                     | `CustomState` (data methods), `CustomStateSession` (`ready`, `signIn`...), `CustomStateDriver` |
| core     | `pages/customState/createCustomState.ts`                             | all data methods written once on top of 5 primitives of a driver                               |
| plugin   | `pages/databases/firebase/` (`useFirebase.ts`, `cliFirebase.ts`)     | firebase drivers + authentication, browser and node side                                       |
| ports    | `pages/useCustomState.ts` (react), `pages/cliCustomState.ts` (node)  | what the rest of the project imports                                                           |

`UseCustomStateReturn` (`pages/useCustomState.ts`) = `CustomState` + `CustomStateSession`.

The same data methods outside of the browser: `pages/cliCustomState.ts` (library for node scripts, example in its
header) and command line tool `pages/databases/firebase/cli.ts` ([cli.md](cli.md)).

| field           | meaning                                                                                     |
| --------------- | ------------------------------------------------------------------------------------------- |
| `ready`         | `false` during authentication, `true` when all methods are ready to use                     |
| `error`         | `false` or error object                                                                     |
| `username`      | human readable user name (Firebase: email `john.doe@gmail.com`), `undefined` when not ready |
| `userId`        | stable unique user id (Firebase: `john,doe@gmail,com`), `undefined` when not ready          |
| `get`           | read value / subtree                                                                        |
| `set`           | write (overwrite) value / subtree                                                           |
| `push`          | add new child with generated key, returns that key                                          |
| `del`           | remove value / subtree                                                                      |
| `fetchMultiple` | read many keys in one call, values in the same order as keys                                |
| `searchByKey`   | paths of all nodes below the key whose key name matches the pattern                         |
| `searchByValue` | paths of all primitive values below the key matching the pattern                            |
| `searchObjects` | paths of all objects below the key having given field matching the pattern                  |
| `list`          | direct children of the key, ordered by key, one page at a time (cursor pagination)          |
| `count`         | number of direct children of the key                                                        |
| `signOut`       | destroy the session, `ready` goes back to `false`                                           |
| `signIn`        | authenticate again (after `signOut` or error), `ready` goes to `true` when done             |

Authentication (popup with choice of google account, tokens, re-authentication) happens behind the scene
when the hook is mounted. Component only watches `ready`.

This is where we specify 'section'. Section is main root level of key in the data tree. Everything what we will manipulate with get, set, push and so on will be under this section.
This way we can keep the logic isolated from other data points and at least reduce danger of overriding any data in firebase

## 3. Ready Gate

Always guard initialization until `ready` is `true`:

```tsx
useEffect(() => {
  if (ready) {
    loadData();
  }
}, [ready]);

if (error || !ready) return <CustomStateGate ready={ready} error={error} signIn={signIn} />;
```

`CustomStateGate` (`pages/CustomStateGate.tsx`, `import CustomStateGate from "./path/to/CustomStateGate"`) is the shared
screen for "signing in / signed out / error": short message, "Sign in" button (after `signOut()` it is the only way
back in) and the full error collapsed under "technical details". Use it instead of dumping json of the error.

## 4. Path Resolution & Operations (Concrete Example)

Assume:

- Authenticated user `userId`: `"john,doe@gmail,com"`
- Hook configured with: `section: "my_namespace"`

Internal database root is:

```text
users/john,doe@gmail,com/my_namespace
```

---

### A. Insert (`push`)

Creates a new child under the given parent collection using a unique Firebase push ID.

```ts
const itemId = await push({
  key: "todos",
  data: { text: "Buy bread", done: false },
});
```

- **What `push()` returns**: The generated key of the new item (`itemId`), relative to the `key` it was pushed to:
  ```text
  "-Nxi98AbCdEf12345"
  ```
- Path written to: `users/john,doe@gmail,com/my_namespace/todos/-Nxi98AbCdEf12345`
- Use it with other methods as `["todos", itemId]`.

---

### B. Read (`get`)

Fetches the entire subtree/collection or a single specific item:

**1. Read entire collection:**

```ts
const list = await get<Record<string, TodoItem>>("todos");
```

- **What `get("todos")` returns**: An object mapping each `itemId` to its data:
  ```json
  {
    "-Nxi98AbCdEf12345": {
      "text": "Buy bread",
      "done": false
    },
    "-Nxi99ZzYyXx67890": {
      "text": "Call dentist",
      "done": true
    }
  }
  ```
- Extract items with `Object.entries(list)` where key is `itemId` (`"-Nxi98AbCdEf12345"`).

**2. Read single individual item:**
Pass the exact sub-path directly to `get()`:

```ts
const itemId = "-Nxi99ZzYyXx67890";

const item = await get<TodoItem>(`todos/${itemId}`);
// or: await get<TodoItem>(["todos", itemId]);
```

- **What `get("todos/-Nxi99ZzYyXx67890")` returns**: Only that single item's data:
  ```json
  {
    "text": "Call dentist",
    "done": true
  }
  ```

---

### C. Update (`set`)

Updates or overwrites a single item directly. Provide the relative key path using the `itemId`:

```ts
const itemId = "-Nxi98AbCdEf12345";

await set({
  key: ["todos", itemId], // equivalent to: key: `todos/${itemId}`
  data: {
    text: "Buy sourdough bread",
    done: true,
  },
});
```

- Path written to: `users/john,doe@gmail,com/my_namespace/todos/-Nxi98AbCdEf12345`

---

### D. Delete (`del`)

Removes an item or entire branch. Pass the relative path including `itemId`:

```ts
const itemId = "-Nxi98AbCdEf12345";

await del(`todos/${itemId}`); // or del(["todos", itemId])
```

- Path removed: `users/john,doe@gmail,com/my_namespace/todos/-Nxi98AbCdEf12345`

---

### E. Search (`searchByKey`, `searchByValue`, `searchObjects`)

All three look through the whole subtree below the given key (any depth, `undefined` = whole section) and return
`string[]` - paths relative to the section, ready to pass as `key` to `get` / `set` / `del`. Nothing found: `[]`.

Pattern is SQL `LIKE` style, `%` means anything (also nothing), case insensitive by default:
`%abc%` anywhere, `abc%` prefix, `%abc` suffix, `abc` exact, `a%c` starts with `a` and ends with `c`.

```ts
// key names
await searchByKey("todos", "-Nxi98%"); // ["todos/-Nxi98AbCdEf12345"]

// primitive values (string, number, boolean compared as text) - path points to the value itself
await searchByValue("todos", "%BREAD%"); // ["todos/-Nxi98AbCdEf12345/text"]
await searchByValue(undefined, "true"); // ["todos/-Nxi99ZzYyXx67890/done"]

// objects by one of their direct fields - path points to the object owning the field
await searchObjects("todos", "text", "%bread%"); // ["todos/-Nxi98AbCdEf12345"]

// last argument of each: options
await searchObjects("todos", "text", "Buy%", { caseSensitive: true });

// use of the result
const [path] = await searchObjects("todos", "text", "%bread%");
await set({ key: `${path}/done`, data: true });
```

Firebase implementation downloads the whole subtree under the key and filters it in the browser (realtime database
has no substring / case insensitive search) - pass the narrowest key you can.
Generic filtering code: `pages/customState/search.ts`.

---

### F. Read many keys (`fetchMultiple`)

Takes array of keys (each `"a/b"` or `["a", "b"]`), returns array of values in the same order, `null` where nothing is there.
Typed per key like `get`.

```ts
const [first, second, missing] = await fetchMultiple([
  "todos/-Nxi98AbCdEf12345",
  "todos/-Nxi99ZzYyXx67890",
  "todos/nope",
]);
// first: TodoItem | null, second: TodoItem | null, missing: null

// values of everything what search found
const paths = await searchObjects("todos", "text", "%bread%");
const todos = await fetchMultiple(paths);
```

Firebase implementation: one `get` per key, all in parallel.

---

### G. Pagination (`list`) and number of children (`count`)

`list(key, opt?)` returns direct children of the key (`undefined` = root of the section) as an array, one page at a time.
Order is always by key: keys looking like integers first (numerically), then the rest (as text). Keys generated by
`push()` sort by time of creation, so a pushed collection comes oldest first (`reverse: true` = newest first).

```ts
// first page
const page = await list("todos", { limit: 20 });
// {
//   items: [{ key: "-Nxi98AbCdEf12345", value: { text: "Buy bread", done: false } }, ...],
//   next: "-Nxi9...",   // pass as `after` for the next page, undefined = no next page
//   prev: undefined,    // pass as `before` for the previous page, undefined = no previous page
// }

await list("todos", { limit: 20, after: page.next }); // next page
await list("todos", { limit: 20, before: page.prev }); // previous page
await list("todos", { limit: 20, reverse: true }); // newest first - after / before / next / prev work the same way
await list("urls", { limit: 1, reverse: true }); // only the last child: highest numeric id

await count("todos"); // 134 - for "page x of y"
await count("todos/-Nxi98AbCdEf12345"); // 2 - fields of the object
await count("todos/-Nxi98AbCdEf12345/text"); // 0 - primitive has no children
```

- `limit` - positive integer, not given = all children. `after` and `before` can't be used together.
- `items` is an array (not an object) on purpose: it keeps the order, and it hides collections with numeric keys,
  which firebase returns as arrays with `null` holes (`[null, "a", "b"]` for keys `1`, `2`).
- No offset / page number on purpose: not every storage can skip N items (firebase can't), cursor works everywhere.
  Page numbers are counted by the page itself + `count()`.
- Pages are not a snapshot: after children were added / removed, going back can show a slightly different previous page.

Firebase implementation:

- `list`: native query `orderByKey` + `startAfter` / `endBefore` + `limitToFirst` / `limitToLast` - only the page
  (+1 item to know whether there is more) is downloaded (`driverWeb.ts` / `driverAdmin.ts`).
- `count`: there is no count query - the node is downloaded and its children counted in the browser (same cost
  as search). If it gets slow: REST api `?shallow=true` returns only the keys - add optional `count` to
  `CustomStateDriver` and implement it in the firebase drivers.

---

## 5. Example

Working todo implementation:

- HTML entry: [index.html](../../firebase-example/index.html)
- React component: [firebase-example.entry.tsx](../../firebase-example/firebase-example.entry.tsx)

## 6. Canonical playground (keep in sync with the interface)

Main UI of this library - the place to explore the full potential of the api by hand
(ready, error, username, userId, get, set, push, del, fetchMultiple, searchByKey, searchByValue, searchObjects, list, count, signIn, signOut):

- HTML entry: [index.html](../../services/custom_state/index.html)
- React component: [custom_state.entry.tsx](../../services/custom_state/custom_state.entry.tsx)

Rules:

- It has to reflect all capabilities of `UseCustomStateReturn` (`pages/useCustomState.ts`, data methods defined in
  `CustomState` in `pages/customState/interface.ts`) - nothing in the interface should be unreachable from this page.
- Every time the interface is extended or changed (new method, new option, new field) update this page in the same change.
- In the same change update also the command line port: `pages/databases/firebase/cli.ts` + [cli.md](cli.md).
- Update also the list of members in the brackets above.

## link firebase dashboard

If it won't cause any problems then in whatever we create what would be using this library (hook) then also at the bottom of UI render link to firebase dashboard:

```

<a href="https://console.firebase.google.com/">https://console.firebase.google.com/</a>

```
