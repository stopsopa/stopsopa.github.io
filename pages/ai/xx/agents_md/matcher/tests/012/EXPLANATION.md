# 012 - changed body of a snippet -> md files of projects

`../../../CHANGE_SNIPPET_CONTENT.md`: cmd `update_from_snippet` and cmd `update` with `propagate`.

Generated before the first request (all `out.*`):

| what                                     | content                                                                                       |
| ---------------------------------------- | --------------------------------------------------------------------------------------------- |
| `out.snippets/css/a.md`                  | the snippet, body of 4 lines (`line one` ... `line four`)                                     |
| `out.projects/github.com:t__p1.git.json` | project p1: `out.work/p1`, `AGENTS.md` lists `css/a.md`                                       |
| `out.projects/github.com:t__p2.git.json` | project p2: `out.work/p2` - the directory doesn't exist ("not cloned")                        |
| `out.work/p1/AGENTS.md`                  | title, the 4 lines of the snippet (lines 3-6), another section                                |
| `out.bodies/*.md`                        | bodies given as `old` / `new`: `four`, `five` (+ `line five`), `two` (first 2 lines), `other` |

`config.json` of this directory: `similarity_threshold_percentage` `77`.

| case                                                         | expected                                                                                                          |
| ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------- |
| `four` -> `five`, dry run                                    | `replaced`, lines 3-6, md file not changed                                                                        |
| the same, real run                                           | `replaced`, md file has 5 lines of the snippet, the rest untouched                                                |
| the same call again                                          | `already` (lines 3-7) - `line five` is not added twice                                                            |
| `diffs/` next to the file with the old body                  | one diff: only the real replace wrote it                                                                          |
| `five` -> `two` (lines removed), dry run                     | `replaced` 3-7: both bodies are found, the longer one is in the file                                              |
| the same, real run twice                                     | `replaced`, then `already` (lines 3-4)                                                                            |
| old body which is not in the md file                         | `not_found`, nothing written                                                                                      |
| project p2 (directory doesn't exist)                         | `error`                                                                                                           |
| not registered project / md file / snippet not listed        | `error` with the reason                                                                                           |
| missing parameters, relative `old`, `dryrun` not a boolean   | `400`, all problems together                                                                                      |
| `update` + `"propagate":"dryrun"` (md file reset to 4 lines) | p1 `replaced`, p2 `error`; md file, snippet, reports dir untouched                                                |
| `update` + `"propagate":true`                                | snippet saved, md file of p1 updated, `report` = `.../update.sh`                                                  |
| directory of the report                                      | `update.sh` (valid bash, 2 calls), `old.md`, `new.md`, `diffs/` of p1                                             |
| the same save again                                          | answered from the journal: the same answer, still one report                                                      |
| dry run of a save with the same body                         | `md_files` empty                                                                                                  |
| `delete` + `"propagate":"dryrun"`                            | `projects` has p1, p1 `replaced` (lines 3-7 + the empty line under), p2 `directory`; nothing written              |
| `delete` + `"propagate":true`                                | body removed from the md file of p1, `snippets` of p1 / p2 empty, snippet file gone, report `..._css__a__deleted` |
| directory of that report                                     | `update.sh` (valid bash, `--remove`: `update` p2, nothing about p1), `old.md`, no `new.md`, `diffs/` of p1        |
| the same delete again                                        | answered from the journal, still one report                                                                       |
| `update_from_snippet` + `"remove":true`                      | body not in the md file: `already`. Md file reset (body inside, not listed): `replaced`, then `already`           |

Not tested: running `update.sh` - it calls `cli/matcher.sh`, which talks to the real matcher process of the repository.

Files `out.*` are generated, gitignored.
