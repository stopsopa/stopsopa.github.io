# 013 - project_delete / project_restore

One project with one md file (`out.repo/AGENTS.md`): a line of its own + the text of `one.md`. Its list has also
`gone.md`, which is not in the library.

1. text of a snippet is in the md file: dry run names it, the real run is refused (`409`), nothing is written
2. the text removed (only the own line is left): delete works, the json file stays with `"deleted": true` and both
   snippets on the list, the project is not in memory - also after `sync`
3. restore: the json file is the same as before the delete, the project is in memory again
