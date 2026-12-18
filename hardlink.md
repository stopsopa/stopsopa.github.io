```sh

NODE_OPTIONS= node bash/hardlink/hardlink.ts hardlink.md
NODE_OPTIONS= node bash/hardlink/hardlink.ts --help

```

Arrows (spaces around the arrow are required):

- SOURCE ->|~>|~~> TARGET
- where SOURSE|TARGET can be ./test/log || "./test/log" || [whatever](./test/my file.log)
- `->` hardlink (files only)
- `~>` relative symlink (file or directory)
- `~~>` absolute symlink (file or directory)
- `?` right after the arrow (`->?`, `~>?`, `~~>?`): optional pair, skipped when SOURCE doesn't exist
- directories have to end with / in SOURCE

<!-- prettier-ignore-start -->
[bash/test.sh](bash/test.sh) -> skills_search_other_too/bash-tests/test.sh
[Sublime Merge config](~/Library/Application Support/Sublime Merge/Packages/User/Default (OSX).sublime-keymap) ->? [SublimeMergeConfig](pages/ai/xx/status/scripts/git_auto_commit/SublimeMergeConfig)
skills_search_other_too/textarea-resize/textareaResize.js -> cdn/textarea-resize/textareaResize.js
skills_search_other_too/textarea-resize/textareaResize.ts -> cdn/textarea-resize/textareaResize.ts
skills_search_other_too/textarea-resize/addCss.js -> cdn/textarea-resize/addCss.js
skills_search_other_too/textarea-resize/addCss.ts -> cdn/textarea-resize/addCss.ts
<!-- prettier-ignore-end -->
