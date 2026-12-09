# matcher - spec

Tool which checks which snippets from a library are present in a given \*.md file (AGENTS.md, CLAUDE.md or any other),
how similar the found text is, and where it is.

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
  ]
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

## Errors

Everything is validated before any matching starts. On any error:

- exit code `1`
- clear message on stderr, all found problems are listed (not only the first one)
- **nothing** is printed to stdout

Errors:

- wrong number of arguments, unknown option, `--min-similarity` or `--min-section-coverage` is not an integer `0`-`100`
- stdin is not piped (tool started directly from the terminal without a list)
- env var `AGENTS_MD_SNIPPETS_DIR` not set, doesn't exist, is not a directory
- any snippet from stdin outside of `AGENTS_MD_SNIPPETS_DIR` (after resolving `..` and symlinks)
- md file: doesn't exist, is not a file, can't be read, is empty
- any snippet from stdin: doesn't exist, is not a file, can't be read, is empty
  (empty = no characters or only whitespace), has no metadata section, has no body after the metadata section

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
- matcher doesn't read the metadata: no format is required, it is just cut off (together with the separators).
  But it has to be there.
- empty lines at the beginning and at the end of the body are ignored

Errors (exit `1`, path of the faulty file in the message, see "Errors"):

| snippet                                                            | message                                                                                                             |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------- |
| no separator at all                                                | `snippet has no metadata section (some text and then a line of 3 or more dashes is required before the body): path` |
| only the leading separator, no closing one                         | the same                                                                                                            |
| no text before the closing separator (`---` and `---` right after) | the same                                                                                                            |
| nothing (or only whitespace) after the metadata section            | `snippet has no body after the metadata section: path`                                                              |

WARNING: the form without the leading `---` is read by markdown formatters (prettier) as a header underlined
with `---` and gets rewritten. In files kept in git prefer the form with the leading `---` (front matter).

## Implementation

Rust, only the standard library (no dependencies). Everything is loaded into memory, processed, printed, exit.
This directory is the home of the tool: nothing from outside is used, nothing is created outside.

| file           | what it is                                                                                          |
| -------------- | --------------------------------------------------------------------------------------------------- |
| `src/main.rs`  | the program                                                                                         |
| `compile.sh`   | `xx compile` - cargo build, binary in `target/release/matcher` (gitignored)                         |
| `path.sh`      | `xx path` - prints path to the binary relative to pwd (no new line), compiles silently when missing |
| `test.sh`      | `xx test` - compiles and runs all tests from `tests/`                                               |
| `tests/NNN/`   | `test.sh` + `EXPLANATION.md` + fixed files; `out.*` are generated and gitignored                    |
| `bash/test.sh` | testing library, copy from the `bash-tests` skill                                                   |
| `xx.ts`        | commands above for `xx`                                                                             |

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
