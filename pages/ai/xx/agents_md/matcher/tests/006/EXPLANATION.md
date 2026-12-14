# 006 - `--search`

Ranking of snippets against a query (MATCHER.md "Search"). No md file here, only the list of snippets on stdin
and the json of the query given as a file - mostly through bash process substitution `--search <(printf ...)`,
once as a regular file (`query.json`).

`AGENTS_MD_MATCHER_DIR/snippets` = `snippets/` of this directory:

| snippet                               | description                             | tags                 |
| ------------------------------------- | --------------------------------------- | -------------------- |
| `project/node_js/typescript/strip.md` | Node type stripping for typescript      | `node, typescript`   |
| `typescript/tsconfig.md`              | tsconfig rules for typescript projects  | `Typescript, config` |
| `css/nesting.md`                      | Use native css nesting                  | `css`                |
| `bash.md`                             | Bash scripting rules (key `descripton`) | none                 |

| case                                               | expected                                                                        |
| -------------------------------------------------- | ------------------------------------------------------------------------------- |
| `tags: [typescript]`                               | two snippets, both `100` -> sorted by path. Then the rest with score `0`        |
| `tags: [node, " TypeScript ", node]`               | counting: 2 of 2 -> `100`, 1 of 2 -> `50`. Case / spaces / repeats don't matter |
| `dir: [node_js, typescript]`                       | `project/node_js/typescript/` -> `100`, `typescript/` -> `50`                   |
| `dir: ["node_js/typescript"]`                      | the same as two segments                                                        |
| `dir: [strip.md, bash.md]`                         | file name is not a directory: all snippets with score `0`, sorted by path       |
| `description: typescript`                          | exact word -> `100`                                                             |
| `description: "typscript nestin"`                  | fuzzy: part of a word (`97`) and a typo (`90`), each is half of the query       |
| `description: BASH`                                | case doesn't matter, `descripton` typo key of the snippet is read               |
| `body: strict`                                     | the snippet with that word in the body first (`100`), the rest with score `0`   |
| `tags: [css]` + `dir: [typescript]`                | default priority: tags weigh 2, dir 1 -> css snippet first (`67` vs `33`)       |
| the same + `priority: [dir]`                       | dir weighs 2 -> order reversed                                                  |
| `query.json` (regular file, formatted)             | `priority: [dir, tags]`: strip `100`, tsconfig `(0*2 + 50*1) / 3 = 17`          |
| only empty values in the query                     | all snippets, `"score":null`, sorted by path                                    |
| empty stdin                                        | valid: `{"list":[],"tags":[]}`                                                  |
| wrong query (5 problems at once)                   | all listed on stderr, exit code 1, nothing on stdout                            |
| broken json / json array / missing file            | exit code 1                                                                     |
| `--search` without value / with md file / `--tags` | exit code 1                                                                     |

Every successful output ends with `"tags":["config","css","node","typescript"]` - distinct sorted tags of all snippets
from stdin (not only of the found ones).

Files `out.*` are outputs of matcher left for inspection, gitignored.
