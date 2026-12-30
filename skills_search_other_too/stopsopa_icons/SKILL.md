---
name: stopsopa_icons
description: Skill for finding icons
license: GPL-2.0-only
metadata:
  author: stopsopa
  version: "1.3.2"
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

- [trash, delete, bin](relative/directory/here/lucide-trash-2.svg) `lucide:trash-2`
- [copy, duplicate](other/place/icon.svg) `ic:baseline-content-copy`
```

`[]` holds all phrases used to find that icon, `()` the SVG path relative to the project root, and after the link is the original Iconify ID the icon came from. An icon from elsewhere has no ID: leave it out, don't guess.

- File, section or directory sentence missing: the SVG directory is **not set**. Only the user decides where it is: ask, and wait for the answer (while building UI, ask at the end of the job). You may suggest a path in the question, but never pick one yourself, even if the project has an obvious place like `icons/` or `assets/`. Until the user answers, don't save any SVG, don't create the directory, and don't write the directory sentence to `ai.md`. After the answer create only what is missing, and leave the rest of `ai.md` untouched.
- Treat the user's answer as a path from the project root (the directory of `ai.md`), not from the current directory or the file being edited: `icons`, `./icons` and `/icons` all mean `<project root>/icons`. A full path inside the project (`/Users/me/project/icons`) means the same directory. Write it to `ai.md` relative to the root, without a leading `/` or `./`: `icons`.
- An entry fits the needed icon by phrase or meaning (delete button = `trash`): use that SVG, add the new phrase to its `[]`, tell the user, and stop here.
- The entry's file doesn't exist: tell the user and ask whether to restore it from its ID or pick a new icon.
- No entry fits, or the user wants a different icon: continue.

## 2. Search and show

The picker does the search. It goes through all Iconify collections, so it shows hundreds of icons, where one `better-icons` search stops at 128. Don't search or list icons yourself.

The picker is the page https://stopsopa.github.io/pages/services/icons/index.html. The user has it installed as the app "Icons" (it caches Iconify on the disk and has the library of saved icons).

**Never open the picker yourself** (no `open`, `xdg-open`, no browser tool): only give links, the user opens them. For every searched icon two links to the same search:

- app: opens the installed app. `https://stopsopa.github.io/open.html?url=` followed by the address of the page with `web+icons://` in the place of `https://stopsopa.github.io/` (a plain https link is clickable everywhere, open.html redirects it to the app)
- browser: the same page in a tab of the browser, for when the app is not installed

Build them from the phrase plus 1-3 useful synonyms (English letters, digits, spaces and `-` only): phrases separated by `,` without spaces around, a space inside of a phrase written as `%20`:

```
phrases:  trash, delete, recycle bin

app:      https://stopsopa.github.io/open.html?url=web+icons://pages/services/icons/index.html?q=trash,delete,recycle%20bin
browser:  https://stopsopa.github.io/pages/services/icons/index.html?q=trash,delete,recycle%20bin
```

Present them this way, one line per icon in each group, the links as plain text (not hidden behind a label), nothing else in between:

```
App:
- pause: https://stopsopa.github.io/open.html?url=web+icons://pages/services/icons/index.html?q=pause,hold,suspend
- reset: https://stopsopa.github.io/open.html?url=web+icons://pages/services/icons/index.html?q=reset,clear,eraser,undo

Browser:
- pause: https://stopsopa.github.io/pages/services/icons/index.html?q=pause,hold,suspend
- reset: https://stopsopa.github.io/pages/services/icons/index.html?q=reset,clear,eraser,undo
```

- Other keys of the url work in both links too: `n` filter by name, `c` collection (prefix, `tabler`), `l` license, `t=library` the tab with saved icons: `...index.html?q=trash&n=outline`.
- The user says the page can't be reached: `index.html` next to this file is a local copy of the picker (it needs the network only for Iconify). Make a copy with the phrases in it and give its path, still without opening it (`SKILL_DIR`: the directory of this file):

  ```bash
  SKILL_DIR="/absolute/path/to/stopsopa_icons"
  PHRASES="trash, delete, bin"

  PHRASES="$(printf '%s' "${PHRASES}" | tr -cd 'A-Za-z0-9 ,-')"
  PAGE="$(mktemp -d)/icons.html"
  if sed "s/name=\"icon-query\" content=\"\"/name=\"icon-query\" content=\"${PHRASES}\"/" "${SKILL_DIR}/index.html" > "${PAGE}"; then
    echo "${PAGE}"
  fi
  ```

  The phrases go into a copy of the page, because `open` on macOS can drop `?q=` from a file path.

If the user only wanted to find an icon, give the links and ask which one they like. If the icon is part of UI being built, follow "Building UI: icons on the side" below. Mention that a click copies the icon's name, and that the page can filter by name, collection and license, and search other phrases.

### Building UI: icons on the side

When the user asks to build or change something ("build a list with a delete button") and it needs an icon, the build is the main topic and the icon is a side topic. Never stop the work to wait for an icon:

1. Check `ai.md` (step 1). An entry fits: use that icon, no placeholder and no question. SVG directory not set yet: don't ask now, ask together with the question in point 4.
2. Prepare the links of the picker (step 2) for every missing icon. Don't open anything and don't ask anything yet.
3. Put the placeholder below where the icon goes, with `data-icon-placeholder` set to the main searched phrase, and finish the whole job.
4. End the final message with the links (both groups, as in step 2) and then this question, naming the icons still missing:

   > Let me know if you decided what icon to use: `trash`

   SVG directory not set yet: always add this second question, with a path that suits the project:

   > Where should I store SVG icon files in this project? Give a path from the project root, for example `relative/directory/here`

5. The user's next message may contain an icon name, a new task, or both. If it has an icon name but the SVG directory is still not set, do the task if there is one, keep the placeholder, and end by asking only for the directory. Save and swap the icon once the user answers. Otherwise:
   - **Icon name:** save it (step 3), swap the placeholder, confirm in one short line.
   - **Icon name and a task:** swap the icon first, then carry on with the task in the same turn, without waiting for another message.
   - **Only a task:** do the task, keep the placeholder, and repeat the question at the end. Don't repeat the links unless asked.

Placeholder:

```html
<svg
  xmlns="http://www.w3.org/2000/svg"
  width="24"
  height="24"
  viewBox="0 0 24 24"
  fill="none"
  stroke="currentColor"
  stroke-width="2"
  stroke-linecap="round"
  stroke-linejoin="round"
  data-icon-placeholder="trash"
>
  <rect x="3" y="3" width="18" height="18" rx="3" stroke-dasharray="3 3" />
  <path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .8-1 1.5v.2M12 16.5h.01" />
</svg>
```

- Don't save the placeholder as a file or add it to `ai.md`.
- In JSX write the attributes in camelCase (`strokeWidth`). `data-icon-placeholder` stays as it is.
- To swap, find it with `grep -rn 'data-icon-placeholder="trash"'` (skip `node_modules` and `.git`), replace every match with the picked icon, and keep the size and classes.

## 3. Save and use the picked icon

The user answers with a name, e.g. `ic:baseline-10mp`. If the collection prefix is missing, ask for the full name. The page shows each icon's license: if the picked one is not MIT, ISC, Apache, BSD or CC0, tell the user what it requires before saving.

1. Directory not set in `ai.md` and not given by the user: stop and ask for it (step 1). An icon name alone is not a permission to choose the directory.
2. Save the icon to that directory (path from the project root, so run the command there) as `<prefix>-<name>.svg`. Don't overwrite an existing file:

   ```bash
   NODE_OPTIONS= npx --yes better-icons get ic:baseline-10mp --color currentColor --size 24 > relative/directory/here/ic-baseline-10mp.svg
   ```

3. Check that the file contains an `<svg`, then add it to the list in `ai.md` with the phrases from the search that fit the icon, and its ID after the link. If the new icon replaces an old one, update the old entry instead (path and ID), and delete the old file only if the user agrees.
4. Use it where the user asked, as the project does it. Keep `viewBox` and `currentColor`: inline, the icon takes the surrounding text color; in `<img>` it doesn't.

More icons wanted: give links with other phrases.
