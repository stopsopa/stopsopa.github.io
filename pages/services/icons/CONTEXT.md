# Icons: search and library of svg icons

Page: `pages/services/icons/index.html` (published: https://stopsopa.github.io/pages/services/icons/index.html)

## 1. What it is for

1. Search svg icons across all [Iconify](https://iconify.design) collections, look at them, copy the symbol
   (`tabler:trash`) or the svg. The symbol is what gets handed to AI.
2. Keep a private library of picked icons (symbol, search phrases, svg), so a good icon is found again.
3. Generate the `# stopsopa-icon` section of a project's `ai.md` from that library.

It is the picker of the `stopsopa_icons` skill (`skills_search_other_too/stopsopa_icons/SKILL.md`) made into a
regular page with a memory. The skill never opens it, it only prints links to it.

## 2. What it does

| Tab | Function | Needs sign in |
| --- | -------- | ------------- |
| Search | phrases separated by commas; filters by name, collection, license; copy name / copy svg / save | no (saving does) |
| Explore | all icons of one collection (list of all collections or button `explore` of a card), filter by name, link to the page of the collection | no (saving does) |
| Library (N) | saved icons, local filter (every word must be in symbol or phrases); copy, edit, delete | yes |
| ai.md | editable list of all saved icons + directory of svg files; copy button | yes |
| Install | only in a regular browser tab: installs the page as a PWA | no |
| Cache | only in the installed app: shows the cache directory, picks another one | no |

The installed app additionally:

1. does not start until a cache directory is picked (`DirectoryGate`),
2. renders its own address bar (`UrlBar.tsx`),
3. opens `web+icons://` links, reusing the window which is already open.

Below the React app `index.html` has static links to other icon services. They are independent of the app.

## 3. How it works

### Files

| File | Role |
| ---- | ---- |
| `index.html` | page shell: `#icons_urlbar`, `#root`, static links, manifest, bundles from `/dist/` |
| `icons.entry.tsx` | the whole React app: tabs, cards, save modal, directory gate, install, mounting |
| `icons.entry.css` | styles of the app |
| `iconify.ts` | requests to Iconify, building svg, ranking. No DOM |
| `dirCache.ts` | cache in a directory of the disk (File System Access API), detection of the installed app |
| `UrlBar.tsx`, `UrlBar.css` | address bar of the installed app |
| `fuzzy.ts` (+ test) | "Filter by name" of Search and Explore: fuzzy match, best first, highlighted letters. No DOM |
| `urlBarAddress.ts` (+ test) | where a typed address leads. No DOM |
| `protocolLink.ts` (+ test) | `web+icons://` link to page. No DOM |
| `manifest.webmanifest` | PWA: scope, `start_url` with `?pwa`, protocol handler, launch handler |

Outside of this directory: `pages/useCustomState`, `pages/CustomStateGate.tsx`, `pages/CUSTOM_STATE.md` (storage),
`pages/tabs/` (tabs), `lib/popover/` (modal, popover styles), `pages/queryparams/` (state in url),
`css/gcp-css.css` (look).

### Startup

1. `pageOfLink` runs first: when the window was opened by a `web+icons://` link (`?link=...`), the url is replaced
   before anything reads it.
2. `Main` asks `useDirectory`: regular tab goes straight to `App` without cache; installed app has to restore or
   pick a directory first. `App` is keyed by the picked directory, so changing it resets all state.
3. `UrlBar` is mounted in a separate React root, so it is visible also while the gate is shown.

`isPwa()` is true when display mode is not `browser`, **or** the url has `?pwa`.

### Search (`iconify.ts` + `SearchTab`)

1. Phrases with a fresh cache entry are taken from the directory.
2. Every other phrase is searched in all collections at once, to show something quickly.
3. Then in groups of 10 collections. A group hitting the limit of 128 results is split in half, down to one
   collection. A single collection still at the limit is reported as "capped".
4. 6 workers in parallel. Errors and 429 are retried after 2, 5, 15 and 40 seconds (429 has no CORS headers, so
   the browser sees it as a network error).
5. Results are ranked: exact name, name starting with the phrase, phrase as a word, the rest; shorter name first.
   Rendering of incoming batches is grouped every 400 ms.
6. A new search bumps `searchId`, which makes the previous one stop.

### Pictures

`IntersectionObserver` (400px margin, `usePictures`): in Search a card near the viewport requests all missing
pictures of its collection, in Explore only the cards near the viewport are loaded (collections have thousands of
icons). Always first from the cache, the rest from Iconify, 60 icons per request. Svg is shown as `<img>` with a data url, so it
can't run scripts or collide with ids of other icons.

### Library

- Storage: `useCustomState`, section `icons_library`, key `icons/<symbol>`, per user (Firebase).
- Record `SavedIcon`: `id`, `phrases`, `svg`, `license`, `createdAt`.
- Saving the same symbol again updates the record and keeps `createdAt`.
- The svg is stored, so the library never asks Iconify for anything.
- Loaded once into `saved` after sign in, then updated locally on save and delete.

### State in the url

| Key | Meaning |
| --- | ------- |
| `t` | tab: `search` (default), `library`, `aimd`, `more`. Changing it adds a history entry |
| `q` | search phrases; a search starts on load |
| `n`, `c`, `l` | filter by name, collection, license |
| `s`, `en` | collection of the tab Explore and its filter by name |
| `f` | filter of the library |
| `d` | directory of svg files in tab ai.md (default `svg`) |
| `pwa` | behave as the installed app |
| `link` | filled by the browser for `web+icons://` links |

### Cache directory (only installed app)

| File | Content | Valid |
| ---- | ------- | ----- |
| `collections.json` | list of Iconify collections | 7 days |
| `search/<phrase>.json` | result of one phrase | 7 days |
| `sets/<prefix>.json` | all symbols of one collection | 7 days |
| `icons/<prefix>.json` | svg of seen icons of one collection | forever |

The directory handle is kept in IndexedDB (`icons_dir_cache`); the browser may ask to confirm the permission
again. Only complete results are cached (no failed request, search not interrupted). Picture writes are grouped
(1 s) and merged under a Web Lock, so two windows don't overwrite each other.

## 4. What is important to maintain

### Public contracts (breaking them breaks things outside of this directory)

1. Url keys `q`, `n`, `c`, `l`, `t` and the address of the page: the `stopsopa_icons` skill builds links from them.
2. The `ai.md` line format `- [phrases](<directory>/<prefix>-<name>.svg) \`<prefix>:<name>\``: defined by the same
   skill.
3. Section `icons_library` and the shape of `SavedIcon`: real user data. A change needs migration.
4. The path `/pages/services/icons/` is repeated in `manifest.webmanifest` (`id`, `start_url`, `scope`, protocol
   handler), `icons.entry.tsx` (`pageOfLink`) and `UrlBar.tsx` (`SCOPE`). Change all together. A changed `id`
   makes the browser treat it as another app.
5. `web+icons` is in `protocolLink.ts` (`PROTOCOL`) and in the manifest; `link` is `LINK_KEY` and `link=%s`.

### Traps

1. Do not request one picture per icon, and be careful with `PARALLEL` and group sizes: Iconify blocks for up to
   about a minute.
2. Card clicks use one listener per grid (`data-id` on the card, `data-action` on buttons). `Card` is memoized and
   there can be thousands of them: do not give them callback props.
3. The `IntersectionObserver` and the search on load are created once, on mount. Code they call keeps the values
   of the first render, so it has to use `engine` (ref) and state setters. A new `cache` works only because `App`
   is remounted by `key`.
4. `index.html` must not load `/js/github.js`: it would run vanilla-tabs on the markup of the React `<Tabs>`.
5. `Modal` renders a custom element: pass `class`, not `className` (React 18). `SaveModal` stays mounted while
   closed.
6. `beforeinstallprompt` is caught at module level, because it can fire before React renders.
7. `UrlBar.tsx` wraps `history.pushState` / `replaceState` on import, to follow url changes.
8. New kind of entry in the cache: keep file names derived from the key, the directory is never listed.
9. Keep `data-testid` on every interactive element.

### Build and tests

- `bundle.sh` picks up `*.entry.tsx`; `index.html` loads the result from `/dist/`.
- Unit tests (listed in `test__node.sh`):

```sh
node --test pages/services/icons/urlBarAddress.test.ts pages/services/icons/protocolLink.test.ts pages/services/icons/iconify.test.ts pages/services/icons/fuzzy.test.ts
```

- `dirCache.ts`, the components and the requests of `iconify.ts` have no unit tests in this directory.
- PWA behaviour can be switched on in a regular tab with `?pwa` (needs Chrome or Edge on desktop).

### Where else things are described

Comments at the top of each file are the detailed source; this file is the overview. Update both when behaviour
changes.
