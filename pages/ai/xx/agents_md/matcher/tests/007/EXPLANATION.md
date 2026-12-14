# 007 - tags

`tags` line of the metadata section of a snippet and the list of all tags matcher prints in every mode
(MATCHER.md "Tags").

`AGENTS_MD_MATCHER_DIR/snippets` = `snippets/` of this directory:

| snippet      | line in the metadata                                                                | tags read                    |
| ------------ | ----------------------------------------------------------------------------------- | ---------------------------- |
| `a.md`       | `tags: beta, alpha`                                                                 | `beta`, `alpha`              |
| `group/b.md` | `tag: Gamma, alpha, , gamma`                                                        | `gamma`, `alpha` (key `tag`) |
| `c.md`       | none                                                                                | none                         |
| `yaml.md`    | `tags:` + lines `- Delta`, `- "node.js"`, quoted description with `:`, yaml comment | `delta`, `node.js`           |
| `inline.md`  | `tags: [epsilon, 'Zeta']`                                                           | `epsilon`, `zeta`            |

| case                                      | expected                                                                   |
| ----------------------------------------- | -------------------------------------------------------------------------- |
| `--tags`, all snippets                    | all 7 tags - distinct, sorted, lowercase                                   |
| `--search` `{}` for the two yaml snippets | metadata is parsed as yaml: block and flow sequence, quoted value, comment |
| `out.invalid_yaml.md` (generated)         | broken yaml in the metadata: error, exit code 1, nothing on stdout         |
| `--tags`, only `c.md` / empty stdin       | `{"tags":[]}`                                                              |
| matching `AGENTS.md` with 2 snippets      | the old output + `"tags":[...]` of all snippets from stdin, found or not   |
| `--search` by tag `GAMMA`                 | row has its own `tags` (order of the file), top level `tags` = all tags    |
| `--tags AGENTS.md`                        | error: no md file in this mode                                             |
| `--tags` with a missing snippet on stdin  | error: snippets are validated like in matching                             |

Files `out.*` are outputs of matcher left for inspection, gitignored.
