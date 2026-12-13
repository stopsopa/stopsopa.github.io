# 004 - errors

Every case here has to end with exit code `1`, a clear message on stderr and **nothing** on stdout
(the `out.*.json` files stay empty). Everything is validated before any matching, and all problems are listed
at once, not only the first one.

Fixed files: `AGENTS.md`, `snippets/ok.md` (valid), `snippets/empty.md` (0 bytes, on purpose).

| case                                                                                          | expected message                                                 |
| --------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| snippet from the list doesn't exist                                                           | `snippet doesn't exist: ...` - also when other snippets are fine |
| snippet is an empty file                                                                      | `snippet is empty: ...`                                          |
| snippet has only whitespace (`out.whitespace.md`, generated)                                  | `snippet is empty: ...`                                          |
| path of a snippet is a directory                                                              | `snippet is not a file: ...`                                     |
| three wrong snippets in one call                                                              | `3 problems found:` and all three listed in the order of stdin   |
| md file doesn't exist / is empty / is a directory                                             | `md file doesn't exist` / `is empty` / `is not a file`           |
| wrong md file and wrong snippet together                                                      | both listed                                                      |
| no argument / two arguments                                                                   | `expected exactly one argument (path to the md file), got N`     |
| unknown option                                                                                | `unknown option: --foo`                                          |
| value of `--min-similarity` is not an integer 0-100, or is missing                              | `... needs an integer 0-100, got: ...`                           |

Errors of the metadata section of a snippet are tested in `../005`.

Not tested: stdin which is a terminal (not piped) - can't be simulated from a script.
