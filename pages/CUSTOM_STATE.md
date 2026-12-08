# Custom state - how to use

Storage of tree-structured data scoped per user and per `section`. One interface, two flavours:

| where           | import                            | what you get                                                         |
| --------------- | --------------------------------- | -------------------------------------------------------------------- |
| react component | `pages/useCustomState.ts`         | hook: data methods + session (`ready`)                               |
| node script     | `pages/cliCustomState.ts`         | async factory: data methods + `close`                                |
| shell           | `pages/databases/firebase/cli.ts` | every data method as a command ([cli.md](databases/firebase/cli.md)) |

Current storage is Firebase Realtime Database, but nothing in the interface is Firebase specific.
Never import anything from `pages/databases/firebase/` or `pages/customState/` in a component or a script.
How it is built: [CUSTOM_STATE_DESIGN.md](CUSTOM_STATE_DESIGN.md).

## 1. Section and types

`section` is the root of your data - every key is relative to it. Every page / service / script uses its own unique
section, so they can't overwrite each other. In Firebase: `users/<userId>/<section>/<key>`.

Pass the type of the whole tree stored in the section, then methods are typed by the key:

```ts
interface TodoItem {
  text: string;
  done: boolean;
}

interface MyState {
  todos?: Record<string, TodoItem>;
}
```

- `get("todos")` -> `Record<string, TodoItem> | undefined | null`, `get(`todos/${id}`)` -> `TodoItem | null`
- `data` of `set({ key: ["todos", id], data })` and `push({ key: "todos", data })` has to be `TodoItem`
- key known only in runtime (plain `string`) or no `<MyState>` -> `any`
- in `*.jsx` describe the type with JSDoc (example: `pages/portsregistry/portsregistry.entry.jsx`)

Key is `"todos/abc"` or `["todos", "abc"]`. No key = root of the section.

## 2. React: `useCustomState`

HTML - env vars and the Firebase bridge have to be loaded before your bundle:

```html
<script src="/public/preprocessed.js?my-app"></script>
<script type="module" src="/dist/firebase.core.entry.bundle.js"></script>
<script type="module" src="/dist/my-app.entry.bundle.js"></script>
```

Component:

```tsx
import useCustomState from "./path/to/useCustomState";
import CustomStateGate from "./path/to/CustomStateGate";

const { ready, error, username, userId, get, set, push, del, signIn, signOut } = useCustomState<MyState>({
  section: "my_namespace",
});

useEffect(() => {
  if (ready) {
    loadData();
  }
}, [ready]);

if (error || !ready) return <CustomStateGate ready={ready} error={error} signIn={signIn} />;
```

Session fields (react only):

| field      | meaning                                                                                     |
| ---------- | ------------------------------------------------------------------------------------------- |
| `ready`    | `false` during authentication, `true` when all methods are ready to use                     |
| `error`    | `false` or error object                                                                     |
| `username` | human readable user name (Firebase: email `john.doe@gmail.com`), `undefined` when not ready |
| `userId`   | stable unique user id (Firebase: `john,doe@gmail,com`), `undefined` when not ready          |
| `signOut`  | destroy the session, `ready` goes back to `false`                                           |
| `signIn`   | authenticate again (after `signOut` or error), `ready` goes to `true` when done             |

- Authentication (popup with choice of google account, tokens, re-authentication) happens behind the scene when the
  hook is mounted. Component only watches `ready`.
- A data method called before `ready: true` rejects with "not authenticated yet".
- `CustomStateGate` (`pages/CustomStateGate.tsx`) is the shared screen for "signing in / signed out / error" with
  "Sign in" button (after `signOut()` the only way back in). Use it instead of dumping json of the error.
- If it causes no problems render at the bottom of the UI a link to the dashboard:
  `<a href="https://console.firebase.google.com/">https://console.firebase.google.com/</a>`

Examples: todo app `pages/firebase-example/` (`index.html`, `firebase-example.entry.tsx`), all methods: the playground (section 6).

## 3. Node: `cliCustomState`

No build - node runs it directly (native type stripping). Needs env vars of the service account:
`FB_EMAIL` (whose data), `FB_CLIENT_EMAIL`, `FB_PRIVATE_KEY`, `FB_PRIVATE_KEY_ID`, `FB_PROJECT_ID`
(optional `FB_DATABASE_URL`).

```ts
// NODE_OPTIONS= node --env-file .env my-script.ts
import cliCustomState from "./pages/cliCustomState.ts";

const state = await cliCustomState<MyState>({ section: "my_namespace" });

try {
  const id = await state.push({ key: "todos", data: { text: "Buy bread", done: false } });

  await state.get(["todos", id]);
} finally {
  await state.close();
}
```

- No `ready` / `error` / `signIn` / `signOut` - what is returned is ready to use.
- `state.userId` - user the data belongs to. `{ section, user: "john.doe@gmail.com" }` - data of another user.
- `close()` is mandatory, without it the node process doesn't exit. It closes the connection shared by all states
  created in the process - call it once, at the end.
- From shell use `pages/databases/firebase/cli.ts` - the same methods as commands, arguments as json on stdin: [cli.md](databases/firebase/cli.md).

## 4. Data methods (identical in both flavours)

| method          | meaning                                                                            |
| --------------- | ---------------------------------------------------------------------------------- |
| `get`           | read value / subtree, `null` when nothing is there                                 |
| `set`           | write (overwrite) value / subtree                                                  |
| `push`          | add new child with generated key, returns that key                                 |
| `del`           | remove value / subtree                                                             |
| `fetchMultiple` | read many keys in one call, values in the same order as keys                       |
| `searchByKey`   | paths of all nodes below the key whose key name matches the pattern                |
| `searchByValue` | paths of all primitive values below the key matching the pattern                   |
| `searchObjects` | paths of all objects below the key having given field matching the pattern         |
| `list`          | direct children of the key, ordered by key, one page at a time (cursor pagination) |
| `count`         | number of direct children of the key                                               |

### CRUD

```ts
// push: returns only the generated key ("-Nxi98AbCdEf12345"), relative to the key it was pushed to
const itemId = await push({ key: "todos", data: { text: "Buy bread", done: false } });

await get("todos"); // { "-Nxi98AbCdEf12345": { text: "Buy bread", done: false }, ... }  -> Object.entries()
await get(["todos", itemId]); // { text: "Buy bread", done: false }

await set({ key: ["todos", itemId], data: { text: "Buy sourdough bread", done: true } }); // overwrites the whole node

await del(`todos/${itemId}`);
```

`set()` / `push()` without `data` write `{}` (in Firebase: removes the node) - always pass `data`.

### Many keys: `fetchMultiple`

```ts
const [first, missing] = await fetchMultiple(["todos/-Nxi98AbCdEf12345", "todos/nope"]);
// first: TodoItem | null, missing: null

const found = await fetchMultiple(await searchObjects("todos", "text", "%bread%"));
```

### Search

All three look through the whole subtree below the key (any depth, `undefined` = whole section) and return `string[]` -
paths relative to the section, ready to pass as key to other methods. Nothing found: `[]`.

Pattern is SQL `LIKE` style, `%` = anything (also nothing), case insensitive by default:
`%abc%` anywhere, `abc%` prefix, `%abc` suffix, `abc` exact, `a%c` starts with `a` and ends with `c`.

```ts
await searchByKey("todos", "-Nxi98%"); // ["todos/-Nxi98AbCdEf12345"]                key names

await searchByValue("todos", "%BREAD%"); // ["todos/-Nxi98AbCdEf12345/text"]         primitive values, path of the value
await searchByValue(undefined, "true"); // ["todos/-Nxi99ZzYyXx67890/done"]          string, number, boolean compared as text

await searchObjects("todos", "text", "%bread%"); // ["todos/-Nxi98AbCdEf12345"]      path of the object owning the field
await searchObjects("todos", "text", "Buy%", { caseSensitive: true }); // options: last argument of each

const [path] = await searchObjects("todos", "text", "%bread%");
await set({ key: `${path}/done`, data: true });
```

Cost: the whole subtree under the key is downloaded and filtered locally - pass the narrowest key you can.

### Pagination `list` and `count`

```ts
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

- Order is always by key: keys looking like integers first (numerically), then the rest (as text). Keys from `push()`
  sort by time of creation, so a pushed collection comes oldest first.
- `limit` - positive integer, not given = all children. `after` and `before` can't be used together.
- `items` is an array on purpose: keeps the order and hides collections with numeric keys, which Firebase returns as
  arrays with `null` holes.
- No offset / page number on purpose (not every storage can skip N items) - count pages yourself with `count()`.
- Pages are not a snapshot: after children were added / removed, going back can show a slightly different page.
- Cost: `list` downloads only the page, `count` downloads the whole node (same cost as search).

## 5. Gotchas

- Firebase keys can't contain `.` (also `#`, `$`, `[`, `]`). Browser: such key throws. Node / cli: `.` is silently
  replaced with `,`.
- Empty object / `null` written to Firebase means "removed" - `get` returns `null` for it.
- Collections with integer keys can come from `get` as arrays with `null` holes - use `list()` for them.

## 6. Canonical playground (keep in sync with the interface)

Place to explore the whole api by hand
(ready, error, username, userId, get, set, push, del, fetchMultiple, searchByKey, searchByValue, searchObjects, list, count, signIn, signOut):
`pages/services/custom_state/index.html` + `pages/services/custom_state/custom_state.entry.tsx`.

Every time the interface is extended or changed (new method, option, field), in the same change update:

1. the playground - nothing in the interface may be unreachable from that page
2. the list of members in the brackets above and section 4 of this file
3. the command line port: `pages/databases/firebase/cli.ts` + [cli.md](databases/firebase/cli.md)
