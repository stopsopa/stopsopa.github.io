# Antigravity tracker - improvements

Reviewed: `index.html`, `antigravity.entry.tsx` (+ `pages/useCustomState.ts` for the storage contract).
Not reviewed: `antigravity.entry.css`, `PLAN.md`, `pages/databases/firebase/useFirebase.ts` internals.

Order = priority. Section A can lose or corrupt data, B is broken behaviour, C is project rules, D is structure, E is small stuff.

Line numbers refer to `antigravity.entry.tsx` at the time of the review.

---

## A. Data loss / corruption

### A1. Every write replaces the whole account, built from a stale copy

**Issue.** All handlers (`handleDirectPercentChange`, `handleSaveQuotaModal`, `handleMarkModelExpiredNow`,
`handleSaveAccountNote`, `handleSaveEditedAccount`, confirm dialog "disable") do the same thing: take `accounts[encodedEmail]`
from the local React state, spread it, change one field and `set({ key: ["list", encodedEmail], data: wholeAccount })`.

Consequences:

- Two quick edits on the same account overwrite each other. Example: drag bar of model A, then within 500ms drag bar of
  model B. The delayed write for B (line 782) was scheduled with `accounts` from before A was saved, so it writes the
  old value of A back.
- Second tab / second device: any edit sends the whole account as this tab last saw it, so it reverts changes done elsewhere
  (note, disabled flag, other models).

**Fix.**

1. Write only the leaf which changed - the interface accepts deep keys:
   - percentage / quota / expired: `set({ key: ["list", email, "models", modelKey], data: { modelPercentage, renewsAt } })`
   - note: `set({ key: ["list", email, "notes"], data })`
   - disabled: `set({ key: ["list", email, "disabled"], data })`
   - `updatedAt`: separate leaf write, or drop the field (see E7).
2. Update local state with functional `setAccounts((prev) => ...)` patching the same leaf, never from a captured `accounts`.
3. Put it in one helper (see D2) so no handler builds a whole account by hand.

### A2. Add / rename silently overwrites an existing account

**Issue.**

- `handleAddAccount` (line 421): adding an email which already exists replaces that account with a fresh one
  (all models 100%, note and disabled flag gone). No warning.
- `handleSaveEditedAccount` (line 502): renaming to an email which already exists overwrites that other account.
- Rename is `set(new)` then `del(old)` then `set(settings/current)` - three separate calls. A failure in the middle
  leaves a duplicate account or `settings.current` pointing to a key which no longer exists.

**Fix.**

1. Before add / rename check `accounts[newEncoded]` (and ideally `get(["list", newEncoded])` for fresh state).
   When it exists: show an error in the form, don't write.
2. Rename: keep the order `set(new)` -> `set(settings/current)` -> `del(old)` so a failure never loses data, and on
   failure call `loadData()` to show the real state.

### A3. `settings` is saved as a whole object, possibly with `current: undefined`

**Issue.** `handleSaveSettings` (line 406) writes the whole `settings` object from local state:

- it carries local `current`, so changing renewal hours in one tab reverts "current account" chosen in another tab,
- `loadData` (line 340) creates the key `current: undefined` explicitly. Firebase Realtime Database `set()` rejects
  objects with `undefined` values. **Verify** whether `useFirebase` strips them - if not, every settings save after the
  first load fails when no account is marked current (and the failure is only in the console, see B6).

**Fix.**

1. Write leaves: `set({ key: ["settings", "renewalHours"], data })`, `set({ key: ["settings", "models"], data })`.
2. In `loadData` build the object without the `current` key when there is no value.

### A4. Email key encoding handles only `.`

**Issue.** `encodeEmailKey` (line 48) replaces `.` with `,`. Firebase also forbids `#`, `$`, `/`, `[`, `]`.
`<input type="email">` accepts `a#b@x.com`, `a/b@x.com`, `a$b@x.com` - the write then throws (or `/` creates a nested path).
`decodeEmailKey` turns every `,` back into `.`, so the mapping is not reversible for a key which contained a real `,`.

**Fix.** Pick one:

- simple: validate in add / rename forms, reject emails with `# $ / [ ] ,` with a clear message. No data migration.
- proper: use the same scheme as `encodeModelKey` (`encodeURIComponent` + `.` -> `%2E`) with `decodeURIComponent`.
  Needs one-time migration of existing keys under `list/` and of `settings/current`.

Recommendation: the simple one.

---

## B. Bugs / wrong behaviour

### B1. Progress bar drag: draft value can stick forever, and it flickers

**Issue.** (`handleDraftPercentChange` line 773, `flushDraftPercent` line 789, handlers on the bar line 1506)

- The draft is cleared only in `onMouseUp` **of the bar**. Press on the bar, move the cursor outside, release: no
  `mouseup` on the bar, so `draftPercents[key]` stays. The delayed write happens, but the draft keeps overriding what is
  displayed until page reload - also after the quota renews or after a refresh brings another value.
- `flushDraftPercent` removes the draft **before** the write finishes, so the bar jumps back to the old value and then to the
  new one (visible because of the `width` transition).
- Dragging stops as soon as the cursor leaves the 10px high bar.
- Mouse only: no touch, no keyboard.
- Comments call it "throttle", the code is a debounce (timer is reset on every event).

**Fix.**

1. Switch to pointer events: `onPointerDown` -> `e.currentTarget.setPointerCapture(e.pointerId)`, `onPointerMove`,
   `onPointerUp` + `onPointerCancel`. With capture the bar gets move/up events also outside of its box, mouse and touch.
2. Keep the draft only while dragging; write once on pointer up (no timer needed at all); remove the draft after
   the write resolved and local state is updated.
3. Add `role="slider"`, `tabIndex={0}`, `aria-valuenow/min/max`, arrow keys = +-1, and `touch-action: none` in css.
4. Remove `THROTTLE_MS` and `throttleTimers`.

### B2. Percent number input writes to Firebase on every keystroke

**Issue.** (line 1471) `onChange` calls `handleDirectPercentChange` directly:

- typing `45` = two writes (`4`, then `45`),
- clearing the field gives `NaN` -> saved as `0`,
- the input is controlled by a value which changes only after `await set(...)`, so on slow network typed characters
  lag or get lost,
- on a "renewed" model the first keystroke starts a new cooldown window.

**Fix.** Local string draft per input, commit on `blur` and on `Enter`, `Escape` restores. Don't write when the value is
empty or unchanged. Reuse the same commit function as the bar (B1).

### B3. Renewal hours input can't be edited normally

**Issue.** (line 1082) saved on every keystroke, `NaN` falls back to `24`: it is impossible to clear the field to type a new
number (deleting `24` gives `2`, then jumps back to `24`). `min`/`max` attributes are not enforced, `0` or a negative number
can be saved - then "Expired Now" renews immediately and the simulation slider has `max=0`.

**Fix.** Local string draft, commit on blur / Enter, clamp to 1..168, ignore empty.

### B4. Refresh on focus: duplicated, unguarded, can overwrite fresher local state

**Issue.** (line 369)

- Switching back to the tab fires `focus` + `visibilitychange` (+ `pageshow` on load) -> 2-3 parallel `get([])`.
- No `ready` check: before sign-in / after sign-out it calls `get` anyway and logs an error.
- Every refresh greys out the table and blocks clicks (`pointerEvents: none`) for request time + 300ms, on every focus.
- No ordering: a response of an older request can land after a newer one, or after a local write, and replace state with
  older data. It also runs while a drag or modal edit is in progress.
- When the section is empty (`data === null`) state is not reset.

**Fix.**

1. One `refresh()` guarded by `ready`, which returns the in-flight promise when a request is already running.
2. Trigger only from `visibilitychange` (visible) and `focus`, through the same guard - drop `pageshow`.
3. Request counter: ignore a response when it is not the latest one, or when a local write happened after it started.
4. Dim the table only for the manual "Refresh" button; background refresh stays silent.
5. `data === null` -> `setAccounts({})`.

### B5. Column resize can crash and writes localStorage on every pixel

**Issue.** (line 271)

- `resizingRef.current!.colKey` is read inside the `setColWidths` updater. Updaters run later, during render;
  when `mouseup` sets the ref to `null` first -> `TypeError` and the whole app unmounts (no error boundary).
- `localStorage.setItem` is a side effect inside the updater (runs on every mousemove, twice in StrictMode).
- Widths of removed models stay in localStorage forever. Parsed JSON is not validated.
- Mouse only.

**Fix.**

1. Copy `colKey`, `startX`, `startWidth` to local constants in `handleResizeMouseDown`, use them in the listeners,
   delete `resizingRef`.
2. Persist once in `handleMouseUp` (or in `useEffect` on `colWidths`).
3. Pointer events + `setPointerCapture` as in B1.
4. On load keep only entries where the value is a finite number.

### B6. Errors are only in the console

**Issue.** Every `catch` does `console.error`. Failed save / load / delete looks exactly like a success: modal stays open
or closes, nothing is said.

**Fix.** One `reportError(message, err)` which shows an alert (`alert-webcomponent` skill) and logs. Use it in all handlers.
Add an error boundary around the app with a "Reload" button.

### B7. No pending state, double submit possible

**Issue.** Buttons stay enabled during `await set(...)`: "Save", "Add Account", "Yes, Permanently Delete" can be clicked twice.
The UI changes only after the server answered.

**Fix.** `saving` flag in the helper from D2; disable the submitting button and show it as busy.

### B8. Quota modal

**Issue.** (line 1674)

- `percent` is a number: clearing the field stores `NaN` -> React warning "Received NaN for the `value` attribute".
- With no stored data the modal opens with `0%` while the table shows `100%`.
- `hours = 0` saves `renewsAt = now`: the model is "renewed" immediately and the entered percentage is ignored. No hint.

**Fix.** Keep `percent` as string (like `hoursUntilRenew`), parse on save. Initial percent = value displayed in the row.
Require `hours > 0`, or show "0h = renewed, percentage is ignored".

### B9. Table: empty state, colSpan, sorting

**Issue.**

- Disabled accounts are filtered inside `.map` (`return null`, line 1392). When all accounts are disabled and hidden,
  `accountEntries.length > 0`, so the table is empty without any message.
- `colSpan={settings.models.length + 4}` (line 1659) is one too many in compact mode.
- Sort by "Renews": renewed models are compared by a timestamp from the past, models without data by `0` - the order
  between them means nothing.
- `getModelStatus` (date parsing + `toLocaleString`) runs inside the sort comparator.

**Fix.**

1. Filter first: `visibleEntries = entries.filter(...)`, render from it, empty message depends on it
   ("N disabled accounts hidden" when that is the reason).
2. `colSpan` from the real number of rendered columns.
3. Sort "Renews" by `remainingMs` (renewed = 0).
4. Compute status once per account/model before sorting, sort and render from that.

### B10. "Hide Emails" leaks emails in modals

**Issue.** `maskEmail` is used in the table and header only. Headings of the Set Quota, Edit Account, Confirm and Note
modals print the full email (lines 1679, 1762, 1914, 1918, 1980).

**Fix.** Use `maskEmail(...)` in these headings. The email input of the edit modal stays as is.

### B11. Clock

**Issue.**

- `currentTime` ticks every 30s but "Real Time" is shown with seconds - looks frozen.
- Background tabs throttle timers: after returning to the tab the countdowns are stale up to 30s.
- Offset label (line 1045) uses `Date.now()` while everything else uses `currentTime`.
- `fakeTimeOffsetHours` is not clamped when `renewalHours` gets smaller (offset above slider max).
- Edits use real `Date.now()` while the table shows simulated time, so editing during simulation gives confusing results.
- `effectiveNow` is computed in two places (lines 813, 907).

**Fix.** `setCurrentTime(Date.now())` also on `visibilitychange`; show time without seconds; compute `effectiveNow` once
and pass it to `getModelStatus`; clamp the offset when max changes; while simulation is on show a visible "simulation -
editing disabled" state and disable the editing controls.

---

## C. Project rules (AGENTS.md)

### C1. `title` attribute

**Issue.** Used ~15 times (lines 929, 1185, 1215, 1229, 1287, 1343, 1360, 1421, 1432, 1505, 1563, 1602, 1612, 1633, 1646,
1845, 1861, 2022). Rule: never `title`.

**Fix.** Replace with `popover-react-tooltip` skill. The note icon (line 1432, shows the note text) fits
`popover-react-hover-card` better.

### C2. Hand-made modals

**Issue.** 5 modals built from `cf-modal-backdrop` divs: no `Esc`, no focus trap, no focus return, no backdrop click,
no `role="dialog"` / `aria-modal`, page behind stays reachable with Tab. The confirm modal is stacked with `zIndex: 1100`.

**Fix.** `popover-react-modal-dialog` skill for Settings, Set Quota, Edit Account, Note.
Delete / disable confirmation: `popover-react-popconfirm` skill on the button (rule for delete buttons) - the separate
confirm modal and `confirmDialog` state go away.

### C3. Inline styles

**Issue.** Around 60 `style={{...}}` blocks, hex colors repeated (`#f38020`, `#64748b`, `#cbd5e1`, `#0284c7`...). Rule: styles
in the css file of the component, nested css.

**Fix.** Move to `antigravity.entry.css` (or css file per component after D1) as nested classes. Colors as css variables
on `.cf-app-container`. Leave inline only the dynamic values: column width, bar width, bar color.
State variants as classes / data attributes (`data-current`, `data-disabled`, `data-active`).

### C4. `data-testid`

**Issue.**

- Missing on interactive elements: column resizers (`cf-col-resizer`), labels wrapping checkboxes are fine, but
  "time left" and "renews at" cells (things e2e will assert) have none.
- Test ids contain raw model names: `tag-model-Gemini 3.8 Flash`, `sort-pct-...`, `cell-...` - spaces and dots, awkward selectors.

**Fix.** Add the missing ids. Build ids from `encodeModelKey(modelName)`.
If e2e tests for this page already exist, update selectors in the same change.

### C5. Icons as emoji / text

**Issue.** `⚙`, `↻`, `⊞`, `⊟`, `👁`, `🙈`, `📝`, `×`, `▲▼↕` render differently per OS.

**Fix.** svg icons through the `stopsopa_icons` skill.

---

## D. Structure / maintainability

### D1. One component, 2000 lines

**Issue.** State of 5 modals, table, settings, resizing, sorting and time simulation lives in one function. Types and
constants (`ConfirmDialogState`, `ModalQuotaState`, `SortConfig`, `THROTTLE_MS`, `STORAGE_KEY_COL_WIDTHS`) are declared
inside the component body, so they are re-created on every render.

**Fix.** Split, each with own css file next to it:

- `antigravity.lib.ts` - pure functions: `encodeEmailKey`, `decodeEmailKey`, `encodeModelKey`, `formatTimeLeft`,
  `getProgressColor`, `maskEmail(email, hide)`, `getModelStatus(account, modelName, now)`, sort comparator, types.
- `TimeSimulationPanel.tsx`, `SettingsModal.tsx`, `AccountsTable.tsx`, `ModelCell.tsx` (input + bar + labels + buttons),
  `QuotaModal.tsx`, `EditAccountModal.tsx`, `NoteModal.tsx`.
- `antigravity.entry.tsx` keeps: `useCustomState`, data loading, the gate, composition.

Do it after A and B, otherwise the same bugs are moved around.

### D2. The same write boilerplate 7 times

**Issue.** "take account, spread, set field, `set`, `setAccounts`, `catch console.error`" is copied in 7 handlers.

**Fix.** One helper implementing A1 + B6 + B7:

```ts
async function writeLeaf(key: string[], data: unknown, patch: (prev: Accounts) => Accounts, errorMessage: string);
```

Handlers become one call each.

### D3. Dead code

**Issue.**

- `handleToggleAccountDisabled` (line 573) is never called.
- `formatTimeLeft` `else` branch and `timeLeftLabel` of renewed states are never displayed (UI prints "Renewed").
- `updatedAt` is written everywhere and never read.

**Fix.** Remove the first two. `updatedAt`: show it (e.g. in the hover card of the account) or stop writing it.

### D4. Defaults defined twice, differently

**Issue.** Initial state has 3 default models (line 106), fallback in `loadData` has 2 (line 339). `24` is repeated 3 times.

**Fix.** One `DEFAULT_SETTINGS` constant in `antigravity.lib.ts`.

### D5. localStorage boilerplate

**Issue.** `compactMode` and `hideEmails` (lines 157-197) are the same 20 lines twice, `colWidths` is a third variant.

**Fix.** Small `useLocalStorageState<T>(key, initial)` hook, used 3 times.

### D6. Tests

**Issue.** Logic worth testing (key encoding, status calculation, sorting, masking) is locked inside the component.

**Fix.** After D1 add `antigravity.lib.test.ts` with `node:test` + `node:assert`, register it in `test__node.sh`.
Cases: encode/decode round trip, forbidden characters, renewed vs cooldown at the boundary, sort order, `maskEmail`.

### D7. Mixed React imports

**Issue.** `useState`, `useEffect` are imported by name, `React.useRef` through the namespace.

**Fix.** Import `useRef` by name.

---

## E. Smaller things

### E1. Semantics / keyboard

**Issue.**

- "Current" is `<input type="radio" readOnly onClick>` (line 1415) used as a toggle. `readOnly` does nothing on a radio,
  and a radio can't be unselected by keyboard.
- Note icon is a clickable `<span>` (line 1430) - not focusable.
- Sortable "Account Email" header is a clickable `<th>` (line 1280) - not focusable.
- Close buttons contain only `×`, no accessible name.

**Fix.** Toggle button with `aria-pressed` for "current"; `<button>` for the note icon and inside the `<th>`
(+ `aria-sort` on the `<th>`); `aria-label="Close"` on close buttons (solved by C2 when the skill provides it).

### E2. Models management

**Issue.** Removing a model keeps its data in every account (`list/*/models/<key>`); adding the same name later brings
old values back. No rename, no reorder. Removal is one click without confirmation.

**Fix.** Popconfirm on remove. Decide: delete the model data from all accounts on removal, or keep it and say so in the
popconfirm text. Rename / reorder only if needed.

### E3. "Expired Now" is one click, no undo

**Issue.** Sits next to "Set Quota...", sets 0% and a new renewal time immediately.

**Fix.** Popconfirm, or a toast with "Undo" which writes the previous leaf back (cheap after A1).

### E4. Simulation panel is always on screen

**Issue.** A debugging / planning tool is sticky at the top and takes two rows permanently.

**Fix.** Collapse it to a single toggle by default; expand when enabled. Remember the state in localStorage (D5 hook).

### E5. Footer link

**Issue.** Links to the generic `https://console.firebase.google.com/`, not to this data.

**Fix.** Deep link to the database path of the section when the project id is available in env, otherwise remove.

### E6. `index.html`

**Issue.**

- Favicon is loaded from a third party CDN (`files.svgcdn.io`): external dependency and request on every visit, no icon offline.
- `#root` is empty until the bundle runs: blank page on slow network, nothing at all when the bundle fails or JS is off.
- No `<meta name="robots" content="noindex">` on a private tool.

**Fix.**

1. Copy the svg to `pages/services/antigravity/favicon.svg` (or `/img/`) and link it locally.
2. Put a static "Loading..." inside `#root` (React replaces it) and a `<noscript>` message.
3. Add the `robots` meta.

### E7. `updatedAt`

**Issue.** See D3 - written on every change, never used; with leaf writes (A1) it costs a second write per action.

**Fix.** Decide in D3; when kept, write it as its own leaf only.

---

## Suggested order of work

1. A1 + D2 (leaf writes through one helper) - removes the main source of lost data.
2. A2, A3, A4.
3. B1, B2, B3 (all three use the same "draft, commit once" pattern).
4. B4, B5, B6, B7.
5. B8 - B11.
6. D1 split + D6 tests, then C3 (styles move together with the split).
7. C1, C2, C5 (skills), C4.
8. D3 - D5, D7, E.
