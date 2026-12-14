# 010 - cmd `projects_search`

Fuzzy ranking of projects against a query (MATCHER.md "Search of projects"). Nothing is read from the disk by the
cmd: json files of projects are in memory of the process since its start.

`AGENTS_MD_MATCHER_DIR/projects` = `projects/` of this directory (the library of snippets is empty: `out.snippets`):

| project                             | `project_dir`                           | md files -> snippets                             |
| ----------------------------------- | --------------------------------------- | ------------------------------------------------ |
| `github.com:stopsopa__play-app.git` | `STOPSOPA__play-app/STOPSOPA__play-app` | `AGENTS.md` -> `context/grug.md`                 |
| `github.com:stopsopa__web.git`      | `SPECIAL_web/SPECIAL_web`               | `AGENTS.md` -> `css/nesting.md`, `CLAUDE.md` -> - |
| `broken`                            | invalid json file (no `project_dir`)    | -                                                |

| case                                         | expected                                                                    |
| -------------------------------------------- | --------------------------------------------------------------------------- |
| `name: app`                                  | exact word -> play-app `100`, the rest `0`, sorted by name                  |
| `name: "stopsopa web"`                       | parts of words: web `88`, play-app `46` (only one of two words found)       |
| `project_dir: SPECIAL`                       | part of `special_web` -> `93`. `broken` has no directory: `0`               |
| `md_files: claude`                           | project with `CLAUDE.md` -> `100`                                           |
| `md_files: cluade`                           | typo -> `67`                                                                |
| `snippets: grug`                             | project listing `context/grug.md` -> `100`                                  |
| `name: app` + `md_files: claude`             | default priority: name weighs 2, md_files 1 -> play-app first (`67` / `33`) |
| the same + `priority: [md_files]`            | md_files weighs 2 -> order reversed                                         |
| only empty values in the query / no `query`  | all projects, `"score":null`, sorted by name                                |
| wrong query (4 problems at once), json array | `error` with all problems + `"status":400`                                  |

`broken` is in every answer: `"project_dir":null,"md_files":[]` and the reason in `error` - only its name can be found.

Files `out.*` are generated, gitignored.
