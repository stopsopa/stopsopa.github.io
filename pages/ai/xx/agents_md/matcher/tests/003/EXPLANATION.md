# 003 - chunks: md_section_start / md_section_end and --min-section-coverage

All snippets are exact substrings (`similarity` 100), so only the chunk logic is tested:
how the md file is cut into chunks and which chunks are reported for a match.

Chunks of `AGENTS.md` (31 lines):

| chunk       | lines | notes                                                                                                                         |
| ----------- | ----- | ----------------------------------------------------------------------------------------------------------------------------- |
| (no header) | 1-2   | text before the first header is a chunk too                                                                                   |
| `# A`       | 3-7   |                                                                                                                               |
| `## B`      | 8-17  | `# not a header` in line 14 is inside of a code block                                                                         |
| `### C`     | 18-28 | line 22 `#not a header either` has no space after `#`; line 26 is inside of `~~~` block (the ``` in line 25 doesn't close it) |
| `# D`       | 29-31 |                                                                                                                               |

A chunk is reported when the match covers at least `--min-section-coverage` percent (default 50) of its lines.

| case                     | match | coverage                          | expected section                                                                   |
| ------------------------ | ----- | --------------------------------- | ---------------------------------------------------------------------------------- |
| `preamble.md`            | 1-1   | 1 of 2 = 50%                      | 1-2 (exactly 50% is enough); `null` with 51                                        |
| `two_chunks.md`          | 5-11  | A: 3 of 5 = 60%, B: 4 of 10 = 40% | 3-7. With 40: 3-17. With 61: `null`. With 0: 3-17                                  |
| `code.md`                | 13-16 | B: 4 of 10 = 40%                  | `null`, with 40: 8-17. If line 14 was a header it would be 14-17                   |
| `tilde.md`               | 24-27 | C: 4 of 11 = 36%                  | `null`, with 30: 18-28. If line 26 was a header it would be 26-28                  |
| `a_and_b.md`             | 3-16  | A: 100%, B: 90%                   | 3-17: from the first selected chunk to the last                                    |
| `c_header.md`            | 18-20 | C: 3 of 11 = 27.27%               | `null`, with 27: 18-28, with 28: `null`. If line 22 was a header it would be 18-21 |
| `d.md` with coverage 100 | 29-31 | D: 100%                           | 29-31                                                                              |

WARNING: `AGENTS.md` and `snippets/tilde.md` use `~~~` fence with ``` inside on purpose - don't let a formatter change it.
