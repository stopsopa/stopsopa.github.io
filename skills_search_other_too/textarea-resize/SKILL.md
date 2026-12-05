---
name: textarea-resize
description: Make a <textarea> grow/shrink with its content (auto height) using textareaResize.ts - a global, framework-agnostic script driven by the data-textareaautoresize attribute. Use when the user asks for an autoresizing / auto-growing textarea, or when the project already contains textareaResize.ts or data-textareaautoresize.
license: GPL-2.0-only
metadata:
  author: stopsopa
  version: "1.0.0"
  website: https://github.com/stopsopa/stopsopa.github.io
  created: "2026-12-01 03:11:08"
  skill-builder: "textareaResize.ts | textareaResize.js"
---

# Files

This skill directory has the library in two versions. Copy one pair to the project, both files next to each other:

| project                                            | copy                                 |
| -------------------------------------------------- | ------------------------------------ |
| has TypeScript / bundler (vite, esbuild, tsc...)   | `textareaResize.ts` + `addCss.ts`    |
| plain html / js, no build step                     | `textareaResize.js` + `addCss.js`    |

**Prefer the `*.ts` pair whenever the project can handle it** - `*.js` files are generated from them (transpiled, not
bundled), use them only when there is no build step.

`addCss` is the only dependency (`import ... from "./addCss.js"`). No css file, no npm packages.

# Load

Import once, anywhere in the app (side effect import - it initialises itself on `DOMContentLoaded` or immediately):

With a bundler - `import` (works for the `*.ts` pair and for the `*.js` pair):

```ts
import "./components/textareaResize";
```

Without a bundler (`*.js` pair) - script tag, must be `type="module"`:

```html
<script type="module" src="/path/textareaResize.js"></script>
```

or `import "/path/textareaResize.js";` from any other module script.

# HTML

```html
<textarea data-textareaautoresize="comment" rows="1"></textarea>
```

- `data-textareaautoresize` - required, **non-empty and unique on the page**.
  Empty -> `console.error` and the textarea is ignored. Duplicate -> exception.
- The value is used in `#css_<id>` and `[data-textareaautoresize="<id>"]` selectors: only letters, digits, `-`, `_`,
  starting with a letter. In lists generate it: `` `comment-${row.id}` ``.
- `rows` - minimal height.
- Textareas without the attribute are not touched.

Nothing else to call. Height is recalculated on:

- user typing (`input` event)
- textarea added to the DOM later (MutationObserver) - works with React / any framework
- change of the textarea size, e.g. width (ResizeObserver)
- `textarea.value = "..."` from js (`value` setter of `HTMLTextAreaElement.prototype` is patched)

# How it sets the height

Per textarea it maintains `<style id="css_<id>">` in `<head>` with
`textarea[data-textareaautoresize="<id>"] { overflow-y: hidden; resize: none; height: <scrollHeight>px; }`
(removed when the textarea is removed from the DOM).

So:

- don't set `height` on these textareas with inline style, `!important` or a more specific selector - it would win
- style everything else (width, padding, font...) as usual

# API (optional)

```ts
import { initTextareaAutoResize, tearDownTextareaAutoResize } from "./components/textareaResize";
```

Reference counted: the import already did one `init`. `tearDownTextareaAutoResize()` called as many times as `init`
removes listeners, observers and restores the `value` setter. Normally not needed.
