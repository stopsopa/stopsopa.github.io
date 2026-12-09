# 007 - tags

`tags` line of the metadata section of a snippet and the list of all tags matcher prints in every mode
(MATCHER.md "Tags").

`AGENTS_MD_SNIPPETS_DIR` = `snippets/` of this directory:

| snippet      | line in the metadata              | tags read                    |
| ------------ | --------------------------------- | ---------------------------- |
| `a.md`       | `tags: beta, alpha`               | `beta`, `alpha`              |
| `group/b.md` | `tag: Gamma, alpha, , gamma`      | `gamma`, `alpha` (key `tag`) |
| `c.md`       | none                              | none                         |

| case                                    | expected                                                                       |
| --------------------------------------- | ------------------------------------------------------------------------------ |
| `--tags`, all snippets                  | `{"tags":["alpha","beta","gamma"]}` - distinct, sorted, lowercase              |
| `--tags`, only `c.md` / empty stdin     | `{"tags":[]}`                                                                  |
| matching `AGENTS.md` with 2 snippets    | the old output + `"tags":[...]` of all snippets from stdin, found or not       |
| `--search` by tag `GAMMA`               | row has its own `tags` (order of the file), top level `tags` = all tags        |
| `--tags AGENTS.md`                      | error: no md file in this mode                                                 |
| `--tags` with a missing snippet on stdin | error: snippets are validated like in matching                                |

Files `out.*` are outputs of matcher left for inspection, gitignored.
