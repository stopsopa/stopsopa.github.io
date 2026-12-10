# cdn

Fixed location for files which should stay available for a long time under a constant url:
`https://stopsopa.github.io/cdn/<directory>/<file>`

Source files can be moved or reorganised in the project, the url here stays the same.

Files here are not regular files - they are **hardlinks** to source files living elsewhere in this project.
Don't edit and don't add anything here by hand.

They are created by `bash/hardlink/hardlink.sh` from the list of pairs in [/hardlink.md](../hardlink.md):

```sh
xx hardlinks
```

`build.sh` does the same as its first step. The links are gitignored, only this README.md is committed.
