# matcher - spec

Tool which checks which snippets from a library are present in a given \*.md file (AGENTS.md, CLAUDE.md or any other),
how similar the found text is, and where it is.

It only reports. It doesn't modify any file. It is the foundation for later tools (add / remove / update a snippet).

Algorithm: **Sellers run on lines, with a fuzzy cost per line** - described in [../TOOLS.md](../TOOLS.md).

## Vocabulary

- **md file** - the target file we point the tool at
- **snippet** - one file from the library, its whole content is the string we look for in the md file
- **match** - the range of lines in the md file which is the most similar to the snippet
- **chunk** - a header of the md file and everything which follows up to the next header (see "Chunks")

## Calling

```bash
cat list_of_snippets.txt | ./matcher path/to/AGENTS.md

find snippets -type f -name '*.md' | ./matcher path/to/AGENTS.md

# custom threshold (default 50), see "Not found"
find snippets -type f -name '*.md' | ./matcher --threshold 70 path/to/AGENTS.md
```

- argument: path to the md file (exactly one)
- stdin: list of paths to snippets, one path per line
  - leading and trailing whitespace of a line is trimmed, empty lines are ignored
  - relative paths are resolved against the current working directory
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
      "snippet": "snippets/css.md",
      "similarity": 100,
      "similarity_start": 120,
      "similarity_end": 152,
      "md_section_start": 118,
      "md_section_end": 152
    },
    {
      "snippet": "snippets/react.md",
      "similarity": 87,
      "similarity_start": 154,
      "similarity_end": 161,
      "md_section_start": 154,
      "md_section_end": 163
    },
    {
      "snippet": "snippets/not-there.md",
      "similarity": 12,
      "similarity_start": null,
      "similarity_end": null,
      "md_section_start": null,
      "md_section_end": null
    }
  ]
}
```

| field              | meaning                                                                          |
| ------------------ | -------------------------------------------------------------------------------- |
| `md_file`          | path to the md file, exactly as given in the argument                            |
| `list`             | one element per snippet, in the same order as on stdin                           |
| `snippet`          | path to the snippet, exactly as given on stdin                                   |
| `similarity`       | integer `0`-`100`, percent. `100` only for the exact substring (see below)       |
| `similarity_start` | first line of the match in the md file                                           |
| `similarity_end`   | last line of the match in the md file                                            |
| `md_section_start` | first line of the chunk (or chunks) the match belongs to (see "Chunks")          |
| `md_section_end`   | last line of the chunk (or chunks) the match belongs to                          |

All four positions are **line numbers of the md file, 1-based, inclusive** (like in an editor).

## Similarity

For every snippet:

1. remove empty lines from the beginning and from the end of the snippet (so the final new line of the snippet file
   doesn't matter)
2. **exact check**: the snippet is a substring of the md file -> `similarity: 100`,
   `similarity_start` / `similarity_end` = lines where the substring starts / ends. Done.
3. otherwise **Sellers on lines** (details in ../TOOLS.md):
   - lines are compared after trimming trailing whitespace
   - insert / delete of a line costs `1`
   - replace of line A with line B costs `levenshtein(A, B) / max(A.length, B.length)`
   - result: `distance`, `similarity_start`, `similarity_end`
4. `similarity = floor(max(0, 1 - distance / number of lines of the snippet) * 100)`
5. `100` is reserved for step 2. When step 4 gives `100` (difference only in trailing whitespace) it is reported as `99`.

When more than one place in the md file has the same best distance, the first one wins.

### Not found

Sellers always returns some best match, even when the snippet is not in the md file at all.
So when `similarity` is lower than the threshold (`--threshold`, default `50`):

- `similarity` is still the calculated number
- `similarity_start`, `similarity_end`, `md_section_start`, `md_section_end` are `null`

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

Selected chunks:

- the chunk with the biggest `overlap` (the biggest portion of the match is there; first one wins when equal)
- plus every chunk with `coverage > 50%`

Result:

- `md_section_start` = first line of the first selected chunk
- `md_section_end` = last line of the last selected chunk

Examples (match marked with `|`):

```
 1  # A            match is fully inside chunk B (5-8)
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
 1  # A            chunk A (1-4):  overlap 1, coverage 25%
 2  text           chunk B (5-7):  overlap 3, coverage 100%
 3  text           chunk C (8-10): overlap 2, coverage 66%
 4  text  |
 5  # B   |        selected: B (biggest overlap), C (coverage > 50%)
 6  text  |
 7  text  |        -> md_section_start: 5
 8  # C   |           md_section_end:   10
 9  text  |
10  text
```

## Errors

Everything is validated before any matching starts. On any error:

- exit code `1`
- clear message on stderr, all found problems are listed (not only the first one)
- **nothing** is printed to stdout

Errors:

- wrong number of arguments, unknown option, `--threshold` is not a number `0`-`100`
- stdin is not piped (tool started directly from the terminal without a list)
- md file: doesn't exist, is not a file, can't be read, is empty
- any snippet from stdin: doesn't exist, is not a file, can't be read, is empty
  (empty = no characters or only whitespace)

Example:

```
matcher error: 2 problems found:
  snippet doesn't exist: snippets/typo.md
  snippet is empty: snippets/new.md
```

Exit code `0` = json was printed. Also when no snippet was found in the md file - that is a valid result, not an error.

## Decided here, tell me if you want it different

- name of the number: `similarity`
- positions are lines (1-based, inclusive), not character offsets
- `similarity` is an integer, so "almost exact" is `99`
- below the threshold positions are `null`, but the real `similarity` is still returned
- default threshold `50`
- empty list on stdin is not an error
