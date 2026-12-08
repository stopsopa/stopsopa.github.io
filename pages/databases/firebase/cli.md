# Firebase CLI (`cli.ts`) Documentation

Command line tool exposing all methods of the "custom state" interface (`CustomState` in `pages/customState/interface.ts`,
the same one react components get from `useCustomState` - see [CUSTOM_STATE_REACT.md](../../CUSTOM_STATE_REACT.md); node library: [CUSTOM_STATE_CLI.md](../../CUSTOM_STATE_CLI.md)):
`get`, `set`, `push`, `del`, `fetchMultiple`, `searchByKey`, `searchByValue`, `searchObjects`, `list`, `count`
\+ firebase only extra `getroot`.

`cli.ts` is a thin dispatcher over `pages/cliCustomState.ts` (node port of the interface). To use the same methods
from your own script import that file directly - example in its header.

| method          | positional `[key]`        | stdin json (besides optional `section`)                    | prints                              |
| --------------- | ------------------------- | ---------------------------------------------------------- | ----------------------------------- |
| `get`           | what to read              | -                                                          | json of the value                   |
| `set`           | what to overwrite         | the data, or `{ "data": ... }`                             | absolute path                       |
| `push`          | parent of the new child   | the data, or `{ "data": ... }`                             | absolute path of the new child      |
| `del`           | what to remove            | -                                                          | absolute path                       |
| `fetchMultiple` | not used                  | `{ "keys": ["a/b", ["c", "d"]] }`                          | json array of values, order of keys |
| `searchByKey`   | where to search           | `{ "pattern": "%abc%", "opt": { "caseSensitive": true } }` | json array of paths                 |
| `searchByValue` | where to search           | `{ "pattern": "%abc%", "opt": { ... } }`                   | json array of paths                 |
| `searchObjects` | where to search           | `{ "field": "text", "pattern": "%abc%", "opt": { ... } }`  | json array of paths                 |
| `list`          | whose children            | `{ "opt": { "limit", "after", "before", "reverse" } }`     | json `{ items, next, prev }`        |
| `count`         | whose children            | -                                                          | number                              |
| `getroot`       | what to resolve           | -                                                          | absolute path                       |

No `[key]` always means the root of the section. Name of the method is case insensitive (`searchbykey` works).
Paths returned by search and keys returned by `list` are relative to the section - pass them back as `[key]`.

Database root path:

```text
users/<FB_EMAIL>/<section>/<key>
```

---

## 1. Syntax Rules

- **CLI Arguments**: Only `<method>` (defaults to `get` if omitted) and optional `[key]` are accepted as positional arguments:
  ```bash
  NODE_OPTIONS= node --env-file .env pages/databases/firebase/cli.ts [method] [key]
  ```
- **No Default Section or Key**: There is **no default section fallback** (e.g. no fallback to `"antigravity_cli"`) and **no default key** (e.g. no fallback to `"settings"`).
- **Data Input**: Data is **never** passed via CLI arguments. For `set` and `push`, payload data **must** be piped as JSON through `stdin`.
- **Arguments of other methods** (`keys`, `field`, `pattern`, `opt`) are also passed only as fields of the JSON object on `stdin` (see the table above). Search methods without `"pattern"` throw:
  ```text
  Error: Method "searchbykey" requires stdin JSON { "pattern": "..." }
  ```
- **Section Resolution**:
  - If `FB_SECTION` is defined in `.env` or set inline (`FB_SECTION=my_section`), it is used.
  - If `FB_SECTION` is empty or unset (`FB_SECTION=`), the CLI runs in **unbound mode** and **requires** `"section"` inside the stdin JSON. If missing, it throws:
    ```text
    Error: Section is not specified: provide it via FB_SECTION env var or in stdin JSON { "section": "..." }
    ```

---

## 2. Examples: With `FB_SECTION` in Environment

When `FB_SECTION` is specified, `stdin` (if needed) only contains the payload data.

### A. Read (`get`)

```bash
# Read whole section (method defaults to get, no key reads section root):
NODE_OPTIONS= FB_SECTION=my_section node --env-file .env pages/databases/firebase/cli.ts

# Read whole section explicitly:
NODE_OPTIONS= FB_SECTION=my_section node --env-file .env pages/databases/firebase/cli.ts get

# Read specific key:
NODE_OPTIONS= FB_SECTION=my_section node --env-file .env pages/databases/firebase/cli.ts get settings
NODE_OPTIONS= FB_SECTION=my_section node --env-file .env pages/databases/firebase/cli.ts get todos/item1
```

### B. Insert with unique ID (`push`)

Data is passed as JSON on `stdin`:

```bash
cat <<EEE | NODE_OPTIONS= FB_SECTION=my_section node --env-file .env pages/databases/firebase/cli.ts push todos
{
  "text": "Buy groceries",
  "done": false
}
EEE
```

_(Prints the generated full path: `users/<user>/my_section/todos/-Nxi...`)_

### C. Update / Overwrite (`set`)

Data is passed as JSON on `stdin`:

```bash
cat <<EEE | NODE_OPTIONS= FB_SECTION=my_section node --env-file .env pages/databases/firebase/cli.ts set todos/-Nxi12345
{
  "text": "Buy groceries",
  "done": true
}
EEE
```

### D. Delete (`del`)

```bash
NODE_OPTIONS= FB_SECTION=my_section node --env-file .env pages/databases/firebase/cli.ts del todos/-Nxi12345
```

### E. Resolve Path (`getroot`)

```bash
NODE_OPTIONS= FB_SECTION=my_section node --env-file .env pages/databases/firebase/cli.ts getroot todos
# Output: users/<user>/my_section/todos
```

---

## 3. Examples: In Unbound Mode (`FB_SECTION=`)

When `FB_SECTION=` overrides `.env` to empty/undefined, `"section"` **must** be provided in the stdin JSON.

### A. Read (`get`)

```bash
cat <<EEE | NODE_OPTIONS= FB_SECTION= node --env-file .env pages/databases/firebase/cli.ts get settings
{
  "section": "my_section"
}
EEE
```

### B. Insert with unique ID (`push`)

```bash
cat <<EEE | NODE_OPTIONS= FB_SECTION= node --env-file .env pages/databases/firebase/cli.ts push todos
{
  "section": "todos_app",
  "data": {
    "text": "Buy milk",
    "done": false
  }
}
EEE
```

### C. Update / Overwrite (`set`)

```bash
cat <<EEE | NODE_OPTIONS= FB_SECTION= node --env-file .env pages/databases/firebase/cli.ts set todos/-Nxi12345
{
  "section": "todos_app",
  "data": {
    "text": "Buy almond milk",
    "done": true
  }
}
EEE
```

### D. Delete (`del`)

```bash
cat <<EEE | NODE_OPTIONS= FB_SECTION= node --env-file .env pages/databases/firebase/cli.ts del todos/-Nxi12345
{
  "section": "todos_app"
}
EEE
```

### E. Error Example (Missing Section)

```bash
NODE_OPTIONS= FB_SECTION= node --env-file .env pages/databases/firebase/cli.ts get todos
# Error: Section is not specified: provide it via FB_SECTION env var or in stdin JSON { "section": "..." }
```

---

## 4. Examples: Search, Pagination, Count, Many Keys

Shown with `FB_SECTION` in environment. In unbound mode (`FB_SECTION=`) add `"section": "..."` to the same stdin JSON.

Assumed content of the section:

```json
{
  "todos": {
    "-Nxi98AbCdEf12345": { "text": "Buy bread", "done": false },
    "-Nxi99ZzYyXx67890": { "text": "Call dentist", "done": true }
  }
}
```

### A. Search (`searchByKey`, `searchByValue`, `searchObjects`)

Whole subtree below `[key]` is searched (any depth). Pattern is SQL `LIKE` style, `%` means anything (also nothing),
case insensitive unless `"opt": { "caseSensitive": true }`.

```bash
# key names
cat <<EEE | NODE_OPTIONS= FB_SECTION=my_section node --env-file .env pages/databases/firebase/cli.ts searchByKey todos
{
  "pattern": "-Nxi98%"
}
EEE
# ["todos/-Nxi98AbCdEf12345"]

# primitive values - path points to the value itself. No [key]: whole section
cat <<EEE | NODE_OPTIONS= FB_SECTION=my_section node --env-file .env pages/databases/firebase/cli.ts searchByValue
{
  "pattern": "%BREAD%"
}
EEE
# ["todos/-Nxi98AbCdEf12345/text"]

# objects by one of their direct fields - path points to the object owning the field
cat <<EEE | NODE_OPTIONS= FB_SECTION=my_section node --env-file .env pages/databases/firebase/cli.ts searchObjects todos
{
  "field": "text",
  "pattern": "Buy%",
  "opt": {
    "caseSensitive": true
  }
}
EEE
# ["todos/-Nxi98AbCdEf12345"]
```

The whole subtree under `[key]` is downloaded and filtered locally - pass the narrowest key you can.

### B. Read many keys (`fetchMultiple`)

Values in the same order as keys, `null` where nothing is there. `[key]` argument is not used.

```bash
cat <<EEE | NODE_OPTIONS= FB_SECTION=my_section node --env-file .env pages/databases/firebase/cli.ts fetchMultiple
{
  "keys": ["todos/-Nxi98AbCdEf12345/text", "todos/nope", ["todos", "-Nxi99ZzYyXx67890"]]
}
EEE
# ["Buy bread",null,{"done":true,"text":"Call dentist"}]
```

### C. Pagination (`list`)

Direct children of `[key]`, ordered by key (integer-looking keys first numerically, then the rest as text;
keys generated by `push` sort by time of creation). Cursor pagination: `next` / `prev` of one call are
`after` / `before` of the next one. `undefined` cursor (missing in the output) = no more pages in that direction.

```bash
# all children
NODE_OPTIONS= FB_SECTION=my_section node --env-file .env pages/databases/firebase/cli.ts list todos
# {"items":[{"key":"-Nxi98AbCdEf12345","value":{...}},{"key":"-Nxi99ZzYyXx67890","value":{...}}]}

# first page
cat <<EEE | NODE_OPTIONS= FB_SECTION=my_section node --env-file .env pages/databases/firebase/cli.ts list todos
{
  "opt": {
    "limit": 1
  }
}
EEE
# {"items":[{"key":"-Nxi98AbCdEf12345","value":{...}}],"next":"-Nxi98AbCdEf12345"}

# next page
cat <<EEE | NODE_OPTIONS= FB_SECTION=my_section node --env-file .env pages/databases/firebase/cli.ts list todos
{
  "opt": {
    "limit": 1,
    "after": "-Nxi98AbCdEf12345"
  }
}
EEE
# {"items":[{"key":"-Nxi99ZzYyXx67890","value":{...}}],"prev":"-Nxi99ZzYyXx67890"}

# newest first, only the last child
cat <<EEE | NODE_OPTIONS= FB_SECTION=my_section node --env-file .env pages/databases/firebase/cli.ts list todos
{
  "opt": {
    "limit": 1,
    "reverse": true
  }
}
EEE
```

`after` and `before` can't be used together, `limit` has to be a positive integer.

### D. Number of children (`count`)

```bash
NODE_OPTIONS= FB_SECTION=my_section node --env-file .env pages/databases/firebase/cli.ts count todos
# 2

NODE_OPTIONS= FB_SECTION=my_section node --env-file .env pages/databases/firebase/cli.ts count todos/-Nxi98AbCdEf12345/text
# 0   (primitive has no children)
```

---

## 5. Caveats

- **Top level fields `section`, `key`, `data` of a bare payload** piped to `set` / `push` are taken out as arguments.
  When your data has such fields wrap it: `{ "data": { "key": "..." } }`.
- **Dots in keys** are replaced with commas (`settings/v1.2` -> `settings/v1,2`) - firebase keys can't contain dots.
  The browser side (`useCustomState`) doesn't do it.
