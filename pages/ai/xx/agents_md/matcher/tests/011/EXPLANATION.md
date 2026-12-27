# 011 - cmd `compare`

How much a text changed: `old` vs `new`, scored by the algorithm of cmd `match` (MATCHER.md "compare"). Nothing is
read from the disk, the library of snippets is empty (`out.snippets`).

Answer: `similarity` (the lower of the two), `new_in_old` (new text looked for in the old one), `old_in_new`.

| case                                        | `similarity`                                | `new_in_old` | `old_in_new` |
| ------------------------------------------- | ------------------------------------------- | ------------ | ------------ |
| the same text                               | `100`                                       | `100`        | `100`        |
| only empty lines added around               | `100`                                       | `100`        | `100`        |
| 2 of 4 lines removed from the end           | `50`                                        | `100`        | `50`         |
| 2 lines added to 2 lines                    | `50`                                        | `50`         | `100`        |
| 1 of 4 lines replaced with a different line | `75`                                        | `75`         | `75`         |
| 1 of 10 characters changed in 1 of 2 lines  | `95`                                        | `95`         | `95`         |
| everything removed (only whitespace left)   | `0`                                         | `0`          | `0`          |
| no `old`, `new` is a number                 | `error` with both problems + `"status":400` |              |              |

Files `out.*` are generated, gitignored.
