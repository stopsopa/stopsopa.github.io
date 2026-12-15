---
name: stopsopa_icons
description: Search for icons by phrase and show them to the user as pictures, in one table opened in the default browser, so the user can pick one by its name. Saves the picked icon as SVG and tracks it in ai.md, so the project reuses icons it already has. Use when the user wants to find, see, compare or choose an icon, or when UI being built needs one.
license: GPL-2.0-only
metadata:
  author: stopsopa
  version: "1.0.0"
  website: https://github.com/stopsopa/stopsopa.github.io
  created: "2026-12-15 21:55:09"
---

# Icons: reuse, search, look, pick

A name like `tabler:trash` doesn't tell whether an icon looks good. Always show the icons first: never ask the user to choose from names alone, and don't choose for them.

Always use **SVG**, in the preview and in the project. No PNG, icon fonts or emoji, unless the user asks.

## 1. Check `ai.md` first

`ai.md` in the project root tracks the icons the project already has:

```markdown
# stopsopa-icon

Directory where to copy icon svg files in this project is `relative/directory/here`

- [trash, delete, bin](relative/directory/here/lucide-trash-2.svg)
- [copy, duplicate](other/place/icon.svg)
```

`[]` holds all phrases used to find that icon, `()` the SVG path relative to the project root.

- File, section or directory sentence missing: ask the user where to store SVG files in this project, then create only what is missing. Leave the rest of `ai.md` untouched.
- An entry fits the needed icon by phrase or meaning (delete button = `trash`): use that SVG, add the new phrase to its `[]`, tell the user, and stop here.
- The entry's file doesn't exist: tell the user and ask whether to restore it or pick a new icon.
- No entry fits, or the user wants a different icon: continue.

## 2. Search

Use the `better-icons` skill: MCP tool `search_icons`, or without MCP:

```bash
NODE_OPTIONS= npx --yes better-icons search "trash" --limit 40
```

- Search the phrase plus 1-3 useful synonyms (`trash`, `delete`, `bin`). Use only IDs the search returned.
- Keep about 20 icons, 40 at most (the table is stored in the URL), best first. Prefer different collections and styles (outline, filled, duotone) over variants of one icon.
- Nothing found: say so, suggest other phrases, don't open a page.

## 3. Show

Replace the IDs between the `EEE` lines, one per line, and run the whole block. It prints the link and opens one page with a table, 3 icons per row to limit scrolling. Each icon has 3 columns: 64 px (details), 24 px (button size), and its name linked to Iconify. `&split=10` narrows the editor panel, to leave more space for the icons.

```bash
URL="$({
  echo "| 64 px | 24 px | Icon | 64 px | 24 px | Icon | 64 px | 24 px | Icon |"
  echo "| --- | --- | --- | --- | --- | --- | --- | --- | --- |"
  N=0
  while read -r ID; do
    SVG="https://api.iconify.design/${ID/://}.svg"
    printf '%s' "| ![${ID}](${SVG}?height=64) | ![${ID}](${SVG}?height=24) | [${ID}](https://icon-sets.iconify.design/${ID/://}/) "
    N=$((N + 1))
    if [ $((N % 3)) -eq 0 ]; then echo "|"; fi
  done <<'EEE'
lucide:trash-2
tabler:trash-filled
iconamoon:trash-duotone
EEE
} | /bin/bash "${REPO_DIR%/}/pages/services/markdown/generate.sh")"

if [ -n "${URL}" ]; then
  URL="${URL}&split=10"
  echo "${URL}"
  if command -v open > /dev/null; then open "${URL}"; else xdg-open "${URL}"; fi
fi
```

- Opening the page needs no permission. Don't open the icons separately. Link only requested: skip opening.
- Link generation failed: show the error and list the icons as links to `https://icon-sets.iconify.design/<prefix>/<name>/`.

Then say the page is open, give the complete link as a fallback, and ask which icon the user likes. Don't repeat the list.

## 4. Save and use the picked icon

The user answers with a name, e.g. `ic:baseline-10mp`. If it fits more than one icon from the table, ask which one.

1. Save it to the directory from `ai.md` as `<prefix>-<name>.svg`. Don't overwrite an existing file:

   ```bash
   NODE_OPTIONS= npx --yes better-icons get ic:baseline-10mp --color currentColor --size 24 > relative/directory/here/ic-baseline-10mp.svg
   ```

2. Check that the file contains an `<svg`, then add it to the list in `ai.md` with all phrases used in the search. If the new icon replaces an old one, update the old entry instead, and delete the old file only if the user agrees.
3. Use it where the user asked, as the project does it. Keep `viewBox` and `currentColor`: inline, the icon takes the surrounding text color; in `<img>` it doesn't.

More icons wanted: search again and open a new page with icons not shown yet.
