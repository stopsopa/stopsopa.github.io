# Custom state - how to use from node scripts and shell

Storage of tree-structured data scoped per user and per `section`, outside of the browser:

| where       | what                              | docs                                            |
| ----------- | --------------------------------- | ----------------------------------------------- |
| node script | `pages/cliCustomState.ts`         | this file                                       |
| shell       | `pages/databases/firebase/cli.ts` | section 6 + [cli.md](databases/firebase/cli.md) |

The same data and the same data methods as the React hook ([CUSTOM_STATE_REACT.md](CUSTOM_STATE_REACT.md)) - a script
can read what a page wrote and the other way around (same user, same `section`).

Current storage is Firebase Realtime Database, but nothing in the interface is Firebase specific.
In a script import only `pages/cliCustomState.ts`, nothing from `pages/databases/firebase/` or `pages/customState/`.
How it is built: [CUSTOM_STATE_DESIGN.md](CUSTOM_STATE_DESIGN.md).

## 1. Setup

No build - node runs typescript directly (native type stripping). In your script use only erasable typescript
(no enums, no parameter properties) and `.ts` in import paths.

Env vars (`.env`) - service account of the Firebase project + whose data:

| variable                                                 | meaning                                                          |
| -------------------------------------------------------- | ---------------------------------------------------------------- |
| `FB_EMAIL`                                               | default user - email the data belongs to                         |
| `FB_CLIENT_EMAIL`, `FB_PRIVATE_KEY`, `FB_PRIVATE_KEY_ID` | credentials of the service account                               |
| `FB_PROJECT_ID`                                          | project, database url is derived from it                         |
| `FB_DATABASE_URL`                                        | optional, when the url is not `https://<project>.firebaseio.com` |

```bash
NODE_OPTIONS= node --env-file .env my-script.ts
```

## 2. Usage

```ts
import cliCustomState from "./pages/cliCustomState.ts";

interface TodoItem {
  text: string;
  done: boolean;
}

// type of the whole tree stored in the section
interface MyState {
  todos?: Record<string, TodoItem>;
}

const state = await cliCustomState<MyState>({ section: "my_namespace" });

try {
  const id = await state.push({ key: "todos", data: { text: "Buy bread", done: false } });

  await state.get(["todos", id]); // TodoItem | null
} finally {
  await state.close();
}
```

- `section` - root of your data, every key is relative to it. Use the section of the page / service whose data
  you want to reach, or an own unique one. In Firebase: `users/<userId>/<section>/<key>`.
- `user` - optional, email of another user: `cliCustomState({ section, user: "john.doe@gmail.com" })`
  (service account reaches everything). Default: `FB_EMAIL`.
- `state.userId` - stable id of the user the data belongs to (Firebase: `john,doe@gmail,com`).
- `state.close()` - **mandatory**, without it the node process doesn't exit. It closes the connection shared by all
  states created in the process - call it once, at the very end.
- No `ready` / `error` / `signIn` / `signOut` (those exist only in React) - what is returned is ready to use,
  errors are rejections of the calls.

Typing by the key, with `<MyState>`:

- `state.get("todos")` -> `Record<string, TodoItem> | undefined | null`, `state.get(`todos/${id}`)` -> `TodoItem | null`
- `data` of `set({ key: ["todos", id], data })` and `push({ key: "todos", data })` has to be `TodoItem`
- key known only in runtime (plain `string`) or no `<MyState>` -> `any`

Key is `"todos/abc"` or `["todos", "abc"]`. No key = root of the section.

## 3. Data methods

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
const itemId = await state.push({ key: "todos", data: { text: "Buy bread", done: false } });

await state.get("todos"); // { "-Nxi98AbCdEf12345": { text: "Buy bread", done: false }, ... }  -> Object.entries()
await state.get(["todos", itemId]); // { text: "Buy bread", done: false }

await state.set({ key: ["todos", itemId], data: { text: "Buy sourdough bread", done: true } }); // overwrites the whole node

await state.del(`todos/${itemId}`);
```

`set()` / `push()` without `data` write `{}` (in Firebase: removes the node) - always pass `data`.

### Many keys: `fetchMultiple`

```ts
const [first, missing] = await state.fetchMultiple(["todos/-Nxi98AbCdEf12345", "todos/nope"]);
// first: TodoItem | null, missing: null

const found = await state.fetchMultiple(await state.searchObjects("todos", "text", "%bread%"));
```

### Search

All three look through the whole subtree below the key (any depth, `undefined` = whole section) and return `string[]` -
paths relative to the section, ready to pass as key to other methods. Nothing found: `[]`.

Pattern is SQL `LIKE` style, `%` = anything (also nothing), case insensitive by default:
`%abc%` anywhere, `abc%` prefix, `%abc` suffix, `abc` exact, `a%c` starts with `a` and ends with `c`.

```ts
await state.searchByKey("todos", "-Nxi98%"); // ["todos/-Nxi98AbCdEf12345"]            key names

await state.searchByValue("todos", "%BREAD%"); // ["todos/-Nxi98AbCdEf12345/text"]     primitive values, path of the value
await state.searchByValue(undefined, "true"); // ["todos/-Nxi99ZzYyXx67890/done"]      string, number, boolean compared as text

await state.searchObjects("todos", "text", "%bread%"); // ["todos/-Nxi98AbCdEf12345"]  path of the object owning the field
await state.searchObjects("todos", "text", "Buy%", { caseSensitive: true }); // options: last argument of each

const [path] = await state.searchObjects("todos", "text", "%bread%");
await state.set({ key: `${path}/done`, data: true });
```

Cost: the whole subtree under the key is downloaded and filtered locally - pass the narrowest key you can.

### Pagination `list` and `count`

```ts
const page = await state.list("todos", { limit: 20 });
// {
//   items: [{ key: "-Nxi98AbCdEf12345", value: { text: "Buy bread", done: false } }, ...],
//   next: "-Nxi9...",   // pass as `after` for the next page, undefined = no next page
//   prev: undefined,    // pass as `before` for the previous page, undefined = no previous page
// }

await state.list("todos", { limit: 20, after: page.next }); // next page
await state.list("todos", { limit: 20, before: page.prev }); // previous page
await state.list("todos", { limit: 20, reverse: true }); // newest first - after / before / next / prev work the same way
await state.list("urls", { limit: 1, reverse: true }); // only the last child: highest numeric id

await state.count("todos"); // 134
await state.count("todos/-Nxi98AbCdEf12345/text"); // 0 - primitive has no children

// everything, page by page
let after: string | undefined;

do {
  const chunk = await state.list("todos", { limit: 100, after });

  for (const { key, value } of chunk.items) {
    // ...
  }

  after = chunk.next;
} while (after);
```

- Order is always by key: keys looking like integers first (numerically), then the rest (as text). Keys from `push()`
  sort by time of creation, so a pushed collection comes oldest first.
- `limit` - positive integer, not given = all children. `after` and `before` can't be used together.
- `items` is an array on purpose: keeps the order and hides collections with numeric keys, which Firebase returns as
  arrays with `null` holes.
- No offset / page number on purpose (not every storage can skip N items).
- Cost: `list` downloads only the page, `count` downloads the whole node (same cost as search).

## 4. Gotchas

- **Dots in keys are silently replaced with commas** (`settings/v1.2` -> `settings/v1,2`) - Firebase keys can't
  contain `.`. The React side doesn't do it (it throws there). Other forbidden characters: `#` `$` `[` `]`.
- Empty object / `null` written to Firebase means "removed" - `get` returns `null` for it.
- Collections with integer keys can come from `get` as arrays with `null` holes - use `list()` for them.
- Service account bypasses security rules of the database - a typo in `section` or `user` writes wherever it points.

## 5. Typical script

```ts
/**
 * Marks all todos containing "bread" as done.
 *
 *   NODE_OPTIONS= node --env-file .env scripts/bread-done.ts
 */
import cliCustomState from "../pages/cliCustomState.ts";

interface MyState {
  todos?: Record<string, { text: string; done: boolean }>;
}

const state = await cliCustomState<MyState>({ section: "my_namespace" });

try {
  const paths = await state.searchObjects("todos", "text", "%bread%");

  for (const path of paths) {
    await state.set({ key: `${path}/done`, data: true });
  }

  console.log(`updated: ${paths.length}`);
} finally {
  await state.close();
}
```

## 6. From shell: `cli.ts`

Every data method as a command, arguments as json on stdin, section from `FB_SECTION` or stdin:

```bash
NODE_OPTIONS= FB_SECTION=my_namespace node --env-file .env pages/databases/firebase/cli.ts get todos
NODE_OPTIONS= FB_SECTION=my_namespace node --env-file .env pages/databases/firebase/cli.ts count todos

echo '{ "text": "Buy bread", "done": false }' | NODE_OPTIONS= FB_SECTION=my_namespace node --env-file .env pages/databases/firebase/cli.ts push todos
echo '{ "opt": { "limit": 5, "reverse": true } }' | NODE_OPTIONS= FB_SECTION=my_namespace node --env-file .env pages/databases/firebase/cli.ts list todos
echo '{ "field": "text", "pattern": "%bread%" }' | NODE_OPTIONS= FB_SECTION=my_namespace node --env-file .env pages/databases/firebase/cli.ts searchObjects todos
```

Differences from the library: `set` / `push` / `del` print the absolute Firebase path (`push`: path of the new child,
not only its key), extra command `getroot`. Full reference with all methods and examples: [cli.md](databases/firebase/cli.md).

## 7. Keep in sync with the interface

Every time the interface is extended or changed (new method, option, field), in the same change update:
section 3 of this file, `pages/databases/firebase/cli.ts` + [cli.md](databases/firebase/cli.md),
and the React side ([CUSTOM_STATE_REACT.md](CUSTOM_STATE_REACT.md), section 7 there).
