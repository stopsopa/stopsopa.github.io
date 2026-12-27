# font_compare: how fonts are registered and applied

Context for an AI (or human) starting a new conversation about this service, mainly about **adding fonts**.
Read this file first, then only the files it points to. Usually `fonts/fonts.json` is the only file to edit.

## What the service is

`pages/services/font_compare/index.html` - two fonts compared side by side. The same set of UI samples
(headings, text, weights, sizes, glyphs, table, gcp-css form, hamburger menu, context menu, combobox, picker,
modal dialog) is rendered twice, in two columns. A fixed bar at the top has one dropdown per column.
Default of both dropdowns is "no font (browser default)": nothing is applied.

## Files

| file                                | role                                                                                                                                                                        |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `fonts/fonts.json`                  | **registry of fonts**, one record per font. The only file to edit to add a font                                                                                             |
| `fonts/<dir>/font.css` + font files | only for fonts served from this project ("local"), see below. None exists at the moment                                                                                     |
| `font_compare.ts`                   | all logic. Flat mode (SERVICES_RULES.md): only transpiled to `font_compare.js` next to it, not bundled. Its imports are native browser imports of already transpiled `*.js` |
| `font_compare.css`                  | styles of the page, loaded with `<link>` in `index.html`. All classes have prefix `fc-`                                                                                     |
| `index.html`                        | top bar, "add font" help modal, loads `./font_compare.js` (module), `./font_compare.css`, `/lib/popover/popover.css`, `/css/gcp-css.css` and `<ace-editor>`                 |

The page doesn't load `/js/github.js` on purpose (its css would set the font of the page).

## Record in fonts/fonts.json

`fonts.json` is an array. Order in the array = order on the lists (inside of each group).

```json
{
  "family": "Inter",
  "fallback": "sans-serif",
  "css": "https://fonts.googleapis.com/css2?family=Inter:ital,wght@0,100..900;1,100..900&display=swap"
}
```

| field         | required | meaning                                                                                                                                                                                                                                                                                     |
| ------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `family`      | yes      | exactly the `font-family` name declared by the css of the font (or name of the installed font). Used as `font-family: "<family>"`. A css generic keyword (`system-ui`, `serif`, `monospace`...) is allowed and is not quoted                                                                |
| `css`         | no       | url of a stylesheet with `@font-face` rules on a CDN. Array of urls when the CDN has one css per weight / style (fontsource on jsdelivr: `.../npm/@fontsource/<font>/400.css`, `700.css`, `400-italic.css`; don't use jsdelivr `/combine/`: relative urls of font files in these css break) |
| `dir`         | no       | name of directory `fonts/<dir>/` in this project, with `font.css`. Used only when there is no `css`                                                                                                                                                                                         |
| `name`        | no       | label on the list, default: `family`                                                                                                                                                                                                                                                        |
| `fallback`    | no       | appended as is after the font: `"Inter var", Inter, sans-serif`. Usually one generic family, can be a list. Used for missing glyphs and when the font is not available                                                                                                                      |
| `features`    | no       | value for css `font-feature-settings` (e.g. `"zero", "ss01"`), part of the class of the font and of the integration snippet                                                                                                                                                                 |
| `class`       | no       | css class used in the integration snippet. Default: `family` in lowercase, every other character replaced by `_` (`IBM Plex Mono` -> `ibm_plex_mono`). Convention: **write it explicitly in every record** (the default is only a safety net), `Inter var` has `inter`                      |
| `defaultBody` | no       | `true` on one record: this font is chosen in "Body font" when the url has no `p` parameter (now: Comic Sans). "browser default" chosen by the user is kept in the url as `p=none`                                                                                                           |

Integration snippet (last section of each column) never applies the font globally: class `.<class>` switches the font
(and `features`) on, `.no<class>` switches back to the default font of the browser for a child element (`.inter` / `.nointer`).
The section above the snippet ("Font switched on with a class...") shows these classes working: nested boxes
no class -> `.<class>` -> `.no<class>` -> `.<class>`. Real css of the classes of all fonts is generated from
`fonts.json` by `writeClassesCss()` into `<style id="fc-classes-css">`, so the classes are global on this page:
`class` must be a valid css class name and must not start with `fc-`.

Inter is the example of a font with own configuration: loaded from its author's CDN (`https://rsms.me/inter/inter.css`,
not Google Fonts), family `Inter var` (variable) with static `Inter` as fallback, and `features`
`"liga" 1, "calt" 1, "zero", "ss01"`. Its id is `inter-var`.

The source of the font is derived from the record, there is no field for it:

| record has       | source   | group on the list         | what is loaded                                              |
| ---------------- | -------- | ------------------------- | ----------------------------------------------------------- |
| `css`            | `cdn`    | "Loaded from CDN"         | `<link rel="stylesheet" href="<css>">`                      |
| `dir` (no `css`) | `local`  | "Loaded from local files" | `<link>` to `fonts/<dir>/font.css`                          |
| neither          | `native` | "Native (nothing loaded)" | nothing, the font must be installed in the operating system |

Id of a font = `dir` when given, otherwise slug of `family` (lowercase, everything except `a-z0-9` replaced
by `-`): `IBM Plex Mono` -> `ibm-plex-mono`. The id is the value of the `<option>` and is used in the url
(`?a=<id>&b=<id>`, `a` = left column, `b` = right). Ids must be unique: don't register
the same family twice (the first record with given id wins, the second can't be selected).

## Adding a font

Preferred order: CDN, then native, local only when there is no other way.

### 1. From CDN (preferred)

One record, no files. Any url which returns css with `@font-face` works; Google Fonts `css2` is used so far:

- variable font, with italic: `family=Inter:ital,wght@0,100..900;1,100..900`
- variable font, no italic: `family=Roboto+Slab:wght@100..900`
- static font: every weight listed, `ital,wght` pairs sorted: `family=IBM+Plex+Mono:ital,wght@0,100;0,200;...;1,100;1,200;...`
- spaces in the family are `+`, always end with `&display=swap`
- request all weights and italics the font has: the page shows weights 100-900, normal and italic. A missing weight
  is not an error, the browser picks the closest one or fakes it (worth knowing when judging the font)
- an axis range or weight the font doesn't have makes Google answer with 400 and the font silently doesn't load,
  so check what the family really offers (https://fonts.google.com) before writing the url

### 2. Native

Font installed with the operating system, nothing is loaded:

```json
{ "family": "Georgia", "fallback": "serif" }
```

When the font is not installed on the device the `fallback` is shown **without any warning** (Helvetica on Windows,
Tahoma on Linux...), so the column can show a different font than the label says. Keep this group short and
limited to fonts present on most platforms.

### 3. Local files

For fonts which are on no CDN (commercial, custom):

```
fonts/my-font/
  font.css         <- @font-face rules, url("./regular.woff2") relative to font.css
  regular.woff2    <- any number of files, any names, woff2 preferred
```

```json
{ "family": "My Font", "dir": "my-font", "fallback": "sans-serif" }
```

`font.css` starts with a comment: what the font is, where the files come from, that it is registered in
`../fonts.json`. Before committing a commercial font check its license: this repository is deployed to public
GitHub Pages, so committed files are publicly downloadable.

### After adding

Reload the page or press "reload list" in the top bar (`fonts.json` is fetched with `cache: "no-store"`).
No code change, no build step for `fonts.json` (it is fetched at runtime, not bundled).
The help modal in `index.html` ("+ add font") repeats these instructions for humans - keep it in sync when the
format of the record changes.

## How a font gets applied (font_compare.ts)

State (font of side a, side b, body) lives only in the url: `?a=<id>&b=<id>&p=<id>`, managed by
`lib/queryparams` (`qp` / `store` in `font_compare.ts`). Controls only call `store.setParam(s)`, the subscribed
`update()` reads `store.getParams()` and calls `applyBody()` + `apply()` for both sides (also on back / forward).

1. `render()` builds every section twice from one template; ids, anchor names and `data-testid` get the side as
   suffix (`-a`, `-b`). Cells: `.fc-cell.fc-cell-a` / `.fc-cell.fc-cell-b`.
2. `loadFonts()` fetches `fonts/fonts.json`, fills both `<select>` (`<optgroup>` per source) and calls `update()`
   (font from the url).
3. `apply(side, id)`:
   - `loadFontCss()` adds the `<link>` of the font to `<head>` once (nothing for native),
   - adds the class of the font (`class` of the record: `inter`, `jetbrains_mono`...) to every cell of the side and
     removes the previous one; "no font" = no class = default font of the browser. So the columns use exactly the
     mechanism the integration snippet describes,
   - writes html from `integration()` to the read only `<ace-editor id="fc-integrate-<side>">` in the last section
     ("How to integrate this font"): `<link>` / preconnect / `@import` for CDN, css of the classes for all.
4. Css of the classes of all fonts is generated by `writeClassesCss()` (after every load of `fonts.json`):
   `.<class>` sets `font-family` (`"Inter var", Inter, sans-serif`) and `font-feature-settings` (`features`),
   `.no<class>` sets both to `initial` (default font of the browser; **not `revert`**: on `div` / `span` / `p` revert
   means "inherit from the parent", so it switches nothing off), `.<class> :is(input, button, select, textarea)` makes form controls inherit both.
   The last rule is required: the browser stylesheet sets `font` on controls, which also resets
   `font-feature-settings` (without it Inter in inputs has zero without the slash).

   The same `<style>` has two global marker rules: `:is(<all enabling classes>)` gets red inset `box-shadow`,
   `:is(<all disabling classes>)` green one - every element carrying such class is framed (cells of a side with
   a font, boxes of the class demo). Document css doesn't reach into shadow DOM (`<popover-modal>`), and the
   font of `<body>` is not a class, so it has no marker.

5. "Body font" dropdown in the bar (any font of the registry - native, CDN or local - independent from the two
   sides, default: record with `defaultBody`, "browser default" still on the list, url `?p=<id>` / `?p=none`): `applyBody()` loads the css of the font and sets
   `--fc-body-font` / `--fc-body-features` on `<html>`, `body { font-family: var(--fc-body-font); ... }`.
   It is the font of everything outside of the font classes (a side with "no class" shows it) and the font
   `.no<class>` goes back to (`font-family: var(--fc-body-font, initial)`, the same for features).
   The integration snippet shows the same pattern with `--font-default` / `--font-default-features` and the
   `<link>` of both fonts: css has no value meaning "font which was outside", the page font must be in variables.
   Chrome of the tool (`.fc-bar`, `.fc-title`, `.fc-howto`) is not affected by the body font.

## Rules which are easy to break

- **Nothing may set `font-family` on the compared content** except the classes of the fonts (one deliberate exception:
  `.fc-classdemo` resets the font to `initial`, to show a class switching it on). Only the chrome of the tool
  (`.fc-bar`, `.fc-title`, `.fc-howto`) has fixed `system-ui`.
- Popovers and modals are DOM children of their column, so they inherit its font although they are displayed in the
  top layer. Keep new samples inside of the cell.
- `<popover-modal>` has own font: the family is taken from the column with
  `popover-modal::part(dialog), popover-modal::part(header) { font-family: inherit }`, not with `--modal-font`
  (that variable is a whole `font` shorthand, `inherit` there drops the sizes of the modal too).
- Flat mode: `font_compare.ts` is not bundled. Import only browser-loadable `*.js` by relative path (no npm
  packages, no css imports); css goes to `index.html` as `<link>`.
- Shared libraries are used from `lib/`, not copied: `lib/popover/popover.js`, `lib/popover/modal.js`,
  `lib/queryparams/core/*.js` (imports in `font_compare.ts`), `lib/popover/popover.css` (`<link>`).
- `fonts/fonts.json` and `font.css` paths are resolved relative to the url of the page, the service works only from
  `pages/services/font_compare/index.html`.

## Registered now

- native: system-ui, Arial, Helvetica, Verdana, Tahoma, Trebuchet MS, Times New Roman, Georgia, Courier New, Comic Sans (family `Comic Sans MS`)
- CDN (rsms.me): Inter
- CDN (jsdelivr, fontsource): OpenDyslexic (dyslexia friendly; only weights 400 and 700, normal + italic)
- CDN (Google Fonts): Roboto Slab, IBM Plex Mono, JetBrains Mono
- local: none

Not registered: **Berkeley Mono** - commercial font (U.S. Graphics), on no public CDN. Needs licensed files from the
owner of the project added as a local font, and a license which allows public hosting.

`fonts/fonts.json` is the source of truth, update this list when it changes.
