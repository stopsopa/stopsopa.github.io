# matcher - spec

Tool which checks which snippets from a library are present in a given \*.md file (AGENTS.md, CLAUDE.md or any other),
how similar the found text is, and where it is.

It has two more modes which work only on the library, without an md file: `--search` (ranking of snippets
against a query, see "Search") and `--tags` (list of all tags, see "Tags").

It only reports. It doesn't modify any file. It is the foundation for later tools (add / remove / update a snippet).

Algorithm: **Sellers run on lines, with a fuzzy cost per line** - described in [../TOOLS.md](../TOOLS.md).

## Vocabulary

- **md file** - the target file we point the tool at
- **snippet** - one file from the library: metadata section + body. The body is the string we look for in the md file
- **match** - the range of lines in the md file which is the most similar to the snippet
- **chunk** - a header of the md file and everything which follows up to the next header (see "Chunks")

## Calling

```bash
export AGENTS_MD_SNIPPETS_DIR=snippets

cat list_of_snippets.txt | ./matcher path/to/AGENTS.md

find snippets -type f -name '*.md' | ./matcher path/to/AGENTS.md

# custom thresholds (both default 50)
find snippets -type f -name '*.md' | ./matcher --min-similarity 70 --min-section-coverage 30 path/to/AGENTS.md

# any form of paths on stdin - in the output always relative to AGENTS_MD_SNIPPETS_DIR ("typescript/tsconfig.md")
echo "/abs/path/snippets/typescript/tsconfig.md" | AGENTS_MD_SNIPPETS_DIR=/abs/path/snippets ./matcher AGENTS.md
echo "../../snippets/typescript/tsconfig.md" | AGENTS_MD_SNIPPETS_DIR=/abs/path/snippets ./matcher AGENTS.md

# other modes: no md file, the same list on stdin (see "Search" and "Tags")
find snippets -type f -name '*.md' | ./matcher --search query.json
find snippets -type f -name '*.md' | ./matcher --search <(echo '{"tags":["css"]}')
find snippets -type f -name '*.md' | ./matcher --tags
```

- env var `AGENTS_MD_SNIPPETS_DIR` (required): directory with snippets. Relative value is resolved against
  the current working directory. Every snippet from stdin has to be inside it (after resolving `..` and symlinks).

- argument: path to the md file (exactly one)
- options (both integer `0`-`100`, percent):
  - `--min-similarity` (default `50`) - how similar the match has to be to the snippet to say that the snippet
    was found, see "Not found"
  - `--min-section-coverage` (default `50`) - how much of a chunk has to be covered by the match to include
    that chunk in `md_section_start` / `md_section_end`, see "Which chunks the match belongs to"
- stdin: list of paths to snippets, one path per line
  - leading and trailing whitespace of a line is trimmed, empty lines are ignored
  - relative paths are resolved against the current working directory
  - any form is fine: relative, with `..`, absolute, through symlinks - in the output it is always
    normalised to the path relative to `AGENTS_MD_SNIPPETS_DIR` (symlinks resolved, separator `/`)
  - empty list is valid: the output has `"list": []`

## Output (stdout)

Json, nothing else is printed to stdout.

It is printed **not formatted: everything in one line**, with one new line character at the end.
Use `jq` to format it:

```bash
find snippets -type f -name '*.md' | ./matcher path/to/AGENTS.md | jq
```

Example below is formatted only for readability:

```json
{
  "md_file": "path/to/AGENTS.md",
  "list": [
    {
      "snippet": "css.md",
      "similarity": 100,
      "similarity_start": 120,
      "similarity_end": 152,
      "md_section_start": 118,
      "md_section_end": 152
    },
    {
      "snippet": "react.md",
      "similarity": 87,
      "similarity_start": 154,
      "similarity_end": 161,
      "md_section_start": 154,
      "md_section_end": 163
    },
    {
      "snippet": "not-there.md",
      "similarity": 12,
      "similarity_start": null,
      "similarity_end": null,
      "md_section_start": null,
      "md_section_end": null
    }
  ],
  "tags": ["css", "react", "typescript"]
}
```

| field              | meaning                                                                    |
| ------------------ | -------------------------------------------------------------------------- |
| `md_file`          | path to the md file, exactly as given in the argument                      |
| `list`             | one element per snippet, in the same order as on stdin                     |
| `snippet`          | path to the snippet relative to `AGENTS_MD_SNIPPETS_DIR`                   |
| `similarity`       | integer `0`-`100`, percent. `100` only for the exact substring (see below) |
| `similarity_start` | first line of the match in the md file                                     |
| `similarity_end`   | last line of the match in the md file                                      |
| `md_section_start` | first line of the chunk (or chunks) the match belongs to (see "Chunks")    |
| `md_section_end`   | last line of the chunk (or chunks) the match belongs to                    |
| `tags`             | all tags of all snippets from stdin: distinct, sorted (see "Tags")         |

All four positions are **line numbers of the md file, 1-based, inclusive** (like in an editor).

## Similarity

For every snippet:

1. cut the metadata section (see "Metadata section of a snippet"), what is left is the body. Remove empty lines
   from the beginning and from the end of the body (so the final new line of the snippet file doesn't matter).
   Everywhere below "snippet" means this body.
2. **exact check**: the snippet is a substring of the md file -> `similarity: 100`,
   `similarity_start` / `similarity_end` = lines where the substring starts / ends. Done.
3. otherwise **Sellers on lines** (details in ../TOOLS.md):
   - lines are compared after trimming trailing whitespace
   - insert / delete of a line costs `1`
   - replace of line A with line B costs `levenshtein(A, B) / max(A.length, B.length)`,
     but when that is more than `0.5` the lines are just different lines and the cost is `1`
     (without it a missing line of the snippet is "replaced" by any unrelated neighbour line of the md file
     and the range grows by lines which don't belong to the match)
   - result: `distance`, `similarity_start`, `similarity_end`
   - when a few alignments have the same distance: a line of the md file different than the line of the snippet
     is never taken into the range at its edges, and an extra line of the md file between two matching lines is
     part of the range
4. `similarity = floor(max(0, 1 - distance / number of lines of the snippet) * 100)`
5. `100` is reserved for step 2. When step 4 gives `100` (difference only in trailing whitespace) it is reported as `99`.

When more than one place in the md file has the same best distance, the first one wins.

### Not found

Sellers always returns some best match, even when the snippet is not in the md file at all.
So when `similarity` is lower than `--min-similarity` (default `50`):

- `similarity` is still the calculated number
- `similarity_start`, `similarity_end`, `md_section_start`, `md_section_end` are `null`

The same when no line of the md file was matched at all (`similarity` `0`): there is no range to show,
also with `--min-similarity 0`.

## Chunks

The md file is seen as a list of chunks which cover the whole file, without gaps and without overlapping:

- a chunk starts at a line with a header (`#` ... `######` followed by a space) and ends at the line before the
  next header (or at the last line of the file)
- header of any level starts a new chunk. Nesting of headers is ignored: `## A` followed by `### B` are two chunks.
- text before the first header is a chunk too (chunk without a header, starts at line 1)
- a line starting with `#` inside a fenced code block (` ``` ` or `~~~`) is not a header
- only this kind of headers is recognised (no headers underlined with `===` / `---`)

### Which chunks the match belongs to

For every chunk which has at least one common line with the match:

- `overlap` = number of lines of the chunk which are inside the match
- `coverage` = `overlap / number of lines of the chunk`

Only the percentage decides. A chunk is selected when `coverage >= --min-section-coverage` (default `50`),
otherwise it is excluded.

Result:

- `md_section_start` = first line of the first selected chunk
- `md_section_end` = last line of the last selected chunk
- no chunk selected (the match is only a small part of every chunk it touches) -> both are `null`,
  `similarity_start` / `similarity_end` are still returned

Examples with default `--min-section-coverage 50` (match marked with `|`):

```
 1  # A            chunk B (5-8): overlap 2, coverage 50% -> selected
 2  text
 3                 -> md_section_start: 5
 4                    md_section_end:   8
 5  # B
 6  text  |
 7  text  |
 8  text
 9  # C
10  text
```

```
 1  # A            chunk A (1-4):  overlap 1, coverage 25%  -> excluded
 2  text           chunk B (5-7):  overlap 3, coverage 100% -> selected
 3  text           chunk C (8-10): overlap 2, coverage 66%  -> selected
 4  text  |
 5  # B   |        -> md_section_start: 5
 6  text  |           md_section_end:   10
 7  text  |
 8  # C   |
 9  text  |
10  text
```

```
 1  # A            chunk A (1-6): overlap 2, coverage 33% -> excluded
 2  text
 3  text  |        -> md_section_start: null
 4  text  |           md_section_end:   null
 5  text
 6  text
```

## Search

```bash
find snippets -type f -name '*.md' | AGENTS_MD_SNIPPETS_DIR=snippets ./matcher --search query.json

# query straight from the command line: bash process substitution gives matcher a path (/dev/fd/63) to read
find snippets -type f -name '*.md' | AGENTS_MD_SNIPPETS_DIR=snippets ./matcher --search <(echo '{"tags":["css"]}')
```

Ranks snippets from stdin against a query. No md file in this mode (giving one is an error),
`--min-similarity` / `--min-section-coverage` are accepted and not used.

`--search` takes a **path to a file** with json of the query. Anything readable as a file works: regular file,
`<(...)`, `/dev/stdin` can't be used (stdin is the list of snippets).

### Query

```json
{
  "description": "type stripping",
  "body": "tsconfig strict",
  "tags": ["node", "typescript"],
  "dir": ["node_js", "typescript"],
  "priority": ["tags", "description"]
}
```

Every key is optional. Four **criteria**, each gives every snippet its own score `0`-`100`:

| key           | type     | compared with                                           | how      |
| ------------- | -------- | ------------------------------------------------------- | -------- |
| `description` | string   | `description` of the metadata (`descripton` typo works) | fuzzy    |
| `body`        | string   | body of the snippet                                     | fuzzy    |
| `tags`        | string[] | `tags` of the metadata (see "Tags")                     | counting |
| `dir`         | string[] | directories of the path relative to the snippets dir    | counting |

- a criterion with nothing to search for (`""`, only whitespace, `[]`, `null`, key not present) is **not given**:
  it doesn't take part in the score at all
- `priority`: string[], names of criteria, see "Score"
- unknown key, wrong type, unknown or repeated element of `priority` - error (see "Errors").
  Unknown keys are errors on purpose: a typo (`descripton`) would silently search for nothing.

### Fuzzy: `description`, `body`

Text is compared word by word, so order of words and everything around them doesn't matter.

1. both texts: lowercase, split into words. Word = letters, digits and `_`, everything else separates words
   (`type-stripping` is two words, `node_js` is one)
2. for every word of the query: the best similarity among words of the snippet's text

   | word of the query vs word of the text                      | similarity                                               |
   | ---------------------------------------------------------- | -------------------------------------------------------- |
   | the same                                                   | `1`                                                      |
   | part of it (`script` in `typescript`, `nest` in `nesting`) | `0.8 + 0.2 * length of query word / length of text word` |
   | similar (typo): levenshtein / longer length `<= 0.5`       | `1 - levenshtein / longer length`                        |
   | anything else                                              | `0`                                                      |

3. score = average over words of the query, `* 100`

"Part of it" is there for searching while typing: `types` already finds `typescript`. The limit `0.5` is the same idea
as in matching of lines: without it every word matches every other word a little.

Example, query `typscript nestin`: description `Use native css nesting` -> `nestin` is part of `nesting`
(`0.8 + 0.2 * 6/7 = 0.97`), `typscript` matches nothing (`0`) -> `(0.97 + 0) / 2` -> `49`.

### Counting: `tags`, `dir`

`score = how many elements of the query the snippet has / number of elements of the query * 100`

- elements are compared whole, lowercase, trimmed. Repeated element counts once.
- `tags`: against tags of the snippet. `["node", "typescript"]`: snippet with both -> `100`, with one -> `50`
- `dir`: against directories of the snippet's path relative to `AGENTS_MD_SNIPPETS_DIR`, **without the file name**.
  Position and order of directories don't matter. An element with `/` is split: `"node_js/typescript"` = two elements.

  `"dir": ["node_js", "typescript"]`:

  | snippet                              | has               | score |
  | ------------------------------------ | ----------------- | ----- |
  | `project/node_js/typescript/file.md` | both              | `100` |
  | `typescript/file.md`                 | only `typescript` | `50`  |
  | `css/file.md`, `file.md`             | none              | `0`   |

### Score

Scores of the given criteria are joined into one `score` `0`-`100`: **weighted average, the weight halves with every
position**.

1. order of criteria: the ones listed in `priority` first (in that order), then the rest in the default order
   `description`, `tags`, `dir`, `body`
2. from that order only the given criteria are taken. With `n` of them weights are `2^(n-1)`, ..., `4`, `2`, `1`
3. `score = sum(score of criterion * weight) / sum(weights)`

Why this way: fuzzy criteria give any number, counting ones give steps (`0`, `50`, `100`), so plain sorting
"by the first, then by the second" doesn't work - fuzzy scores are almost never equal and the second criterion
would never be used. With halving weights the first criterion weighs more than all the next ones together
(`4 > 2 + 1`): a full difference in it can't be overturned by the rest, but a small difference can. So `priority`
really decides, and lower criteria still order what is close.

Example: `{"tags": ["css"], "dir": ["typescript"]}` - default order, `tags` weight `2`, `dir` weight `1`:

| snippet                  | tags  | dir   | score                      |
| ------------------------ | ----- | ----- | -------------------------- |
| `css/nesting.md`         | `100` | `0`   | `(100*2 + 0*1) / 3` = `67` |
| `typescript/tsconfig.md` | `0`   | `100` | `(0*2 + 100*1) / 3` = `33` |

With `"priority": ["dir"]` weights swap and the order of the result is reversed (`33` and `67`).

### Output of search

One line of json, like in matching:

```json
{
  "list": [
    {
      "snippet": "project/node_js/typescript/strip.md",
      "score": 100,
      "scores": { "description": null, "body": null, "tags": 100, "dir": 100 },
      "description": "Node type stripping for typescript",
      "created": "2025-06-10 12:50:40",
      "tags": ["node", "typescript"]
    }
  ],
  "tags": ["config", "css", "node", "typescript"]
}
```

| field                    | meaning                                                                                       |
| ------------------------ | --------------------------------------------------------------------------------------------- |
| `list`                   | found snippets, the best first. The same `score`: by `snippet` (order of stdin never matters) |
| `snippet`                | path relative to `AGENTS_MD_SNIPPETS_DIR`                                                     |
| `score`                  | integer `0`-`100`, rounded. `null` when the query has no criteria                             |
| `scores`                 | score of every criterion, rounded. `null` = criterion not given in the query                  |
| `description`, `created` | from the metadata, `null` when missing                                                        |
| `tags` (of a snippet)    | its tags: lowercase, distinct, in the order of the file. `[]` when none                       |
| `tags` (top level)       | all tags of all snippets from stdin (not only of the found ones), see "Tags"                  |

- snippets with `score` `0` (after rounding) are **not in the list**. Nothing found: `"list": []`, exit code `0`.
- query without any criterion (`{}`, or only empty values): **all** snippets, `"score": null`, sorted by `snippet`

## Tags

Tags of a snippet live in its metadata section, in one line:

```
---
description: Some description of this snippet
created: 2025-06-10 12:50:40
tags: node, typescript
---
```

- trimmed, lowercased, empty elements ignored, repeated ones taken once
  (`tags: Node, typescript,, node` -> `node`, `typescript`)
- key `tag` is read the same way as `tags`
- the metadata section is yaml (see "Metadata section of a snippet"), so all three give the same tags:

  ```
  tags: ts, node.js
  ```

  ```
  tags: [ts, "node.js"]
  ```

  ```
  tags:
    - ts
    - node.js
  ```

  A sequence (block or flow) gives its elements, a string is split by `,`.

- the line is optional: snippet without it has no tags
- a tag written in the one line form can't contain `,` (separator) - anything else is allowed, also spaces inside
  (`type stripping`)

**Every mode prints `"tags"`** at the top level of its json: tags of **all snippets given on stdin**, distinct,
sorted alphabetically. It costs nothing (all snippets are read anyway) and whoever calls matcher always has the
current list to choose from.

To get only that list:

```bash
find snippets -type f -name '*.md' | AGENTS_MD_SNIPPETS_DIR=snippets ./matcher --tags
```

```json
{ "tags": ["config", "css", "node", "typescript"] }
```

No md file in this mode (giving one is an error). Snippets from stdin are validated the same way as in matching.
Empty list on stdin: `{"tags":[]}`.

## Errors

Everything is validated before any matching starts. On any error:

- exit code `1`
- clear message on stderr, all found problems are listed (not only the first one)
- **nothing** is printed to stdout

Errors:

- wrong number of arguments, unknown option, `--min-similarity` or `--min-section-coverage` is not an integer `0`-`100`
- `--search` without a path, `--search` together with `--tags`, md file given with `--search` or `--tags`
- `--search`: file with the query can't be read, is not a valid json, is not a json object, has an unknown key,
  a value of a wrong type, unknown or repeated element in `priority` (messages start with `search query:`)
- stdin is not piped (tool started directly from the terminal without a list)
- env var `AGENTS_MD_SNIPPETS_DIR` not set, doesn't exist, is not a directory
- any snippet from stdin outside of `AGENTS_MD_SNIPPETS_DIR` (after resolving `..` and symlinks)
- md file: doesn't exist, is not a file, can't be read, is empty
- any snippet from stdin: doesn't exist, is not a file, can't be read, is empty
  (empty = no characters or only whitespace), has no metadata section, has no body after the metadata section,
  has invalid yaml in the metadata section

Example:

```
matcher error: 2 problems found:
  snippet doesn't exist: snippets/typo.md
  snippet is empty: snippets/new.md
```

Exit code `0` = json was printed. Also when no snippet was found in the md file - that is a valid result, not an error.

## Metadata section of a snippet

Every snippet file given on stdin has to start with a metadata section, then the **body** follows.
Only the body is searched for in the md file.

```
---
description: Some description of this snippet
created: 2025-06-10 12:50:40
---

Rest of the snippet: the body, the actual text we look for in the md file
```

or without the leading `---`:

```
description: Some description of this snippet
created: 2025-06-10 12:50:40
---

Rest of the snippet: the body, the actual text we look for in the md file
```

Rules:

- **separator** = a line with only dashes, 3 or more (`---`, `-----`). Whitespace around the dashes is ignored.
  Two dashes (`--`) or dashes with any other character (`--- x`) are not a separator.
- the leading separator is optional. It is the leading one only when there is nothing except whitespace before it.
- then the metadata: some text is required (at least one not empty line)
- the first separator after that text ends the metadata section
- everything after it is the body. Next separators are part of the body (e.g. horizontal rule of markdown).
- for matching the metadata is cut off (together with the separators). But it has to be there.
- **the metadata is yaml** (front matter) and is parsed as regular yaml (YAML 1.2, crate `yaml-rust2`), in every mode.
  From its top level mapping are read: `tags` (or `tag`, see "Tags"), `description` (or `descripton`) and `created`.
  Other keys are ignored. Scalars are taken as text (`description: 2025` is the text `2025`).
- metadata which is valid yaml but not a mapping (just some text) is fine: nothing is read from it
- **invalid yaml is an error** (see "Errors"). Typical case: `: ` inside of a not quoted value -
  `description: Rule: use css` has to be `description: "Rule: use css"`
- empty lines at the beginning and at the end of the body are ignored

Errors (exit `1`, path of the faulty file in the message, see "Errors"):

| snippet                                                            | message                                                                                                             |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------- |
| no separator at all                                                | `snippet has no metadata section (some text and then a line of 3 or more dashes is required before the body): path` |
| only the leading separator, no closing one                         | the same                                                                                                            |
| no text before the closing separator (`---` and `---` right after) | the same                                                                                                            |
| nothing (or only whitespace) after the metadata section            | `snippet has no body after the metadata section: path`                                                              |
| metadata is not a valid yaml                                       | `snippet has invalid yaml in the metadata section: path (message of the parser with line and column)`               |

WARNING: the form without the leading `---` is read by markdown formatters (prettier) as a header underlined
with `---` and gets rewritten. In files kept in git prefer the form with the leading `---` (front matter).

## Implementation

Rust, the standard library + one dependency: `yaml-rust2` (parser of the metadata section; without its default
`encoding` feature). Everything is loaded into memory, processed, printed, exit.
This directory is the home of the tool: nothing from outside is used, nothing is created outside.

| file            | what it is                                                                                          |
| --------------- | --------------------------------------------------------------------------------------------------- |
| `src/main.rs`   | the program: arguments, reading of files, matching, `--tags`                                        |
| `src/search.rs` | `--search`: query, scores, ranking                                                                  |
| `src/json.rs`   | minimal json parser for the query of `--search` (written by hand, no dependency for it)             |
| `compile.sh`    | `xx compile` - cargo build, binary in `target/release/matcher` (gitignored)                         |
| `path.sh`       | `xx path` - prints path to the binary relative to pwd (no new line), compiles silently when missing |
| `test.sh`       | `xx test` - compiles and runs all tests from `tests/`                                               |
| `tests/NNN/`    | `test.sh` + `EXPLANATION.md` + fixed files; `out.*` are generated and gitignored                    |
| `bash/test.sh`  | testing library, copy from the `bash-tests` skill                                                   |
| `xx.ts`         | commands above for `xx`                                                                             |

```bash
MATCHER="$(/bin/bash path.sh)"
find snippets -type f -name '*.md' | AGENTS_MD_SNIPPETS_DIR=snippets "${MATCHER}" AGENTS.md | jq
```

## Decisions (confirmed)

- name of the number: `similarity`
- positions are lines (1-based, inclusive), not character offsets
- `similarity` is an integer, so "almost exact" is `99`
- below `--min-similarity` positions are `null`, but the real `similarity` is still returned
- names of the options: `--min-similarity`, `--min-section-coverage`, both default `50`
- when no chunk reaches `--min-section-coverage` then `md_section_start` / `md_section_end` are `null`
  (`null` = "not match": no chunk matched, no fallback to the chunk with the biggest overlap)
- empty list on stdin is not an error
- search: one `score` = weighted average of criteria, weight halves with every position of `priority`
  (default order: `description`, `tags`, `dir`, `body`)
- search: `description` / `body` are fuzzy (word by word), `tags` / `dir` are counting
- search: snippets with score `0` are dropped, query without criteria lists everything
- tags: `tags` in the metadata (yaml sequence or one line `tags: a, b`), always lowercase
- metadata section is parsed as regular yaml, invalid yaml is an error
- every mode prints top level `tags` (all tags of all snippets from stdin), `--tags` prints only that
