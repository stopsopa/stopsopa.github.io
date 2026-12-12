# URL shortener - plan

Static page, no server code. Storage: custom state library (`pages/useCustomState.ts`, see
`pages/databases/firebase/USAGE.md`). Services mode: imports (`url.entry.tsx` -> `/dist/url.entry.bundle.js` + `.css`).

## Files

- `url.html` (project root) - html shell, loads gcp-css, alert-box, firebase core, bundle
- `pages/services/url/url.entry.tsx` - React app
- `pages/services/url/url.entry.css` - local styles
- `pages/services/url/toast.ts` + `toast.css` - copy from popover skill (toasts: saved / copied / errors)
- `skills_search_other_too/textarea-resize/textareaResize.ts` - textarea-resize skill, imported directly (url field grows)
- `/css/gcp-css.css` - already in the project, linked from `url.html`

## Data (section `url_shortener`)

```json
{
  "lastId": 3,
  "urls": {
    "1": "https://...",
    "2": "https://...",
    "3": "https://..."
  }
}
```

- `push()` gives firebase keys, not numbers, so `lastId` is stored next to the dictionary.
- save: `get("lastId")` -> `id = lastId + 1` -> `set urls/<id>` -> `set lastId`.
  No transaction: two tabs saving at the same moment could get the same id (accepted, single user tool).
- Firebase turns objects with sequential numeric keys into arrays - code never relies on `get("urls")` shape,
  it reads single ids or search paths (`urls/<id>`).

## Modes (GET params)

1. `?r=56` - regular editor (3.) with `r=56` prepopulated (mode `r`) + own `get("urls/56")` (not waiting for the
   throttled search) -> `location.replace(url)`. Not found -> the search shows "Nothing stored under id".
2. `?u=56` - no special view (changed on user's request): regular editor (3.) with `u=56` prepopulated in the url
   field, the usual id lookup runs as if it was typed (results table, or "Nothing stored under id" alert).
3. no param - editor:
   - textarea `url` (gcp-css floating label, autoresize), Enter submits
   - radio `u=` / `r=` under it (remembered in localStorage) - decides format of the short links in the table
   - search on typing, throttled 1s (leading + trailing call), stale responses ignored:
     - text is `u=56`, `r=56` or our own full short link -> extract id -> `get("urls/56")`
     - otherwise `searchByValue("urls", "<typed>%")` -> `fetchMultiple(paths)` -> filter again with
       `startsWith` (`%` / `_` inside url act as wildcards in the pattern), newest id first
   - table: `[u|r]=<id>` (readonly input) | full short link (+ copy) | stored url
   - click on short link (`openShortLink`): the same path as opening the link directly, no page load (no sign in
     again): url field gets `u=56` / `r=56` (search cascades as if typed), `?u=56` / `?r=56` pushed to the address
     bar, for `r=` also immediate redirect (`location.replace`, so back doesn't land on `?r=` and redirect again).
     cmd / ctrl / shift / middle click keep default browser behaviour. Typing `r=56` by hand or switching the radio
     does NOT redirect.
   - `save` disabled when: not valid http(s) url, id lookup, search result not yet for current text,
     exact match found (alert-box warning), saving in progress. Save re-checks exact match before writing.
   - bottom: tabs (`pages/tabs/Tabs.tsx`):
     - "search" (default): info line ("found N" ...) + results table of the url field
     - "all urls" (lazy, `UrlBrowser`): `list("urls", { limit, reverse, after / before })` + `count("urls")`,
       radios in one line: rows per page 20 / 50 (default) / 100 / 200 / 400 and order normal / reverse,
       previous / next / refresh, "page x of y - N urls", rows in the same `ResultsTable` as the search results
   - url state (queryparams, `useUrlState`, history push): `?t=browse` open bottom tab, `?n=100` rows per page,
     `?o=1` reverse, `?u=` / `?r=`. `?u` / `?r` are read ONCE on load (`initialParams`) so rewriting them later
     doesn't switch the open page into redirect mode.
   - radio u= / r=: when the field holds `u=56` / `r=56` it is rewritten to the picked mode, and if the address bar
     has `?u=` / `?r=` it is switched too (`?u=56` -> `?r=56`, pushState, no reload). Opened with `?u=` -> mode `u`.
4. Auth: hook needs sign-in (data under `users/<email>/url_shortener`), so `?u` / `?r` links work only for the owner.
   `CustomStateGate` shown until ready.

## data-testid

`url-input`, `radio-mode-u`, `radio-mode-r`, `button-save`, `results-table`, `result-row-<id>`, `result-code-<id>`,
`result-link-<id>`, `result-copy-<id>`, `result-url-<id>`, `alert-exact`, `alert-not-found`, `lookup-link`,
`lookup-open`, `lookup-copy`, `tab-search`, `tab-panel-search`, `tab-browse`, `tab-panel-browse`.
