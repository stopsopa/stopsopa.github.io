# Antigravity tracker - fixed and parked

Items moved here from `IMPROVE.md` (removed there), with original id and full description.

- **Fixed** - done, with short note what was actually changed.
- **Parked** - decided not to do now, with the reason if given.

---

## Fixed

### A2. Add / rename silently overwrites an existing account

Fixed 2026-12-25. What was changed:

- new `accountExists(encodedEmail)`: checks local state, then `get(["list", key])`; found only in the database -> list is reloaded.
- `handleAddAccount` and rename in `handleSaveEditedAccount` call it first; when the account exists nothing is written and
  a message is shown (`data-testid="error-add-account"` under the add form, `data-testid="error-edit-account"` in the edit modal).
- rename order is now `set(new)` -> `set(settings/current)` -> `del(old)`; on failure message + `loadData()`.
- failed add / rename also shows a message (before only console).
- new css class `.cf-form-error`.

Not covered: still no transaction, a failed rename can leave a duplicate (visible after the reload) - never a lost account.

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

Fixed 2026-12-25. What was changed:

- `handleSaveSettings` removed, replaced by `handleSaveRenewalHours` (`settings/renewalHours`) and `handleSaveModels`
  (`settings/models`) - `settings/current` is never touched by them.
- `loadData` adds key `current` to the settings object only when there is a value.

Whether `useFirebase` strips `undefined` was not checked - not needed anymore, no object with `current` is written.

**Issue.** `handleSaveSettings` (line 406) writes the whole `settings` object from local state:

- it carries local `current`, so changing renewal hours in one tab reverts "current account" chosen in another tab,
- `loadData` (line 340) creates the key `current: undefined` explicitly. Firebase Realtime Database `set()` rejects
  objects with `undefined` values. **Verify** whether `useFirebase` strips them - if not, every settings save after the
  first load fails when no account is marked current (and the failure is only in the console, see B6).

**Fix.**

1. Write leaves: `set({ key: ["settings", "renewalHours"], data })`, `set({ key: ["settings", "models"], data })`.
2. In `loadData` build the object without the `current` key when there is no value.

### B1. Progress bar drag: draft value can stick forever, and it flickers

Fixed 2026-12-25. What was changed:

- bar uses pointer events with `setPointerCapture`: drag works outside of the bar, with mouse and touch (`touch-action: none`).
- no timer: moves change only the local draft, ONE write on pointer up; draft is removed after the write finished.
  `pointercancel` drops the draft without a write.
- `draftSequence` ref: a slow write doesn't remove the draft of a newer drag.
- bar is `role="slider"`, focusable, with `aria-value*`; keys: arrows +-1, PageUp/PageDown +-10, Home, End
  (draft on key down, one write on key up).
- removed `THROTTLE_MS`, `throttleTimers`, `flushDraftPercent`.

Not covered: `title` on the bar stays (C1), inline styles stay (C3).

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

Fixed 2026-12-25. What was changed:

- typing goes to local text (`percentInputDrafts`), nothing is written.
- `commitPercentInput` on blur and Enter: one write. Empty / not a number / same as stored: no write. Escape restores.
- text is removed after the write finished, only when nothing new was typed meanwhile.

Not covered: the bar doesn't move while typing, only after the save. Enter followed by blur before the write finished
writes the same value twice (harmless).

**Issue.** (line 1471) `onChange` calls `handleDirectPercentChange` directly:

- typing `45` = two writes (`4`, then `45`),
- clearing the field gives `NaN` -> saved as `0`,
- the input is controlled by a value which changes only after `await set(...)`, so on slow network typed characters
  lag or get lost,
- on a "renewed" model the first keystroke starts a new cooldown window.

**Fix.** Local string draft per input, commit on `blur` and on `Enter`, `Escape` restores. Don't write when the value is
empty or unchanged. Reuse the same commit function as the bar (B1).

### B3. Renewal hours input can't be edited normally

Fixed 2026-12-25. What was changed:

- typing goes to local text (`renewalHoursDraft`), field can be cleared and retyped.
- `commitRenewalHoursDraft` on blur and Enter: one write, clamped to 1..168. Empty / not a number / same as saved:
  no write. Escape restores.

**Issue.** (line 1082) saved on every keystroke, `NaN` falls back to `24`: it is impossible to clear the field to type a new
number (deleting `24` gives `2`, then jumps back to `24`). `min`/`max` attributes are not enforced, `0` or a negative number
can be saved - then "Expired Now" renews immediately and the simulation slider has `max=0`.

**Fix.** Local string draft, commit on blur / Enter, clamp to 1..168, ignore empty.

### B6. Errors are only in the console

Fixed 2026-12-25. What was changed:

- `reportError(message, err)`: logs to the console and adds the message to a stack of `<alert-box type="caution">` in the
  bottom right corner (`data-testid="error-stack"`), each with "Dismiss". The same message is not added twice.
- all `catch` blocks of load / save / delete call it (before: `console.error` only).
- `alert-box.js` vendored next to the page (from the `alert-webcomponent` skill), loaded in `index.html`.
- `AntigravityErrorBoundary` around the app: crash during render shows message + "Reload" button.
- failed add / rename go to the same stack (form messages stay only for "already exists").

Not covered: errors are not removed automatically, only by "Dismiss".

**Issue.** Every `catch` does `console.error`. Failed save / load / delete looks exactly like a success: modal stays open
or closes, nothing is said.

**Fix.** One `reportError(message, err)` which shows an alert (`alert-webcomponent` skill) and logs. Use it in all handlers.
Add an error boundary around the app with a "Reload" button.

### B7. No pending state, double submit possible

Fixed 2026-12-25. What was changed:

- `withPending(name, fn)`: second call of the same action while the first is running is ignored; `pending[name]`
  disables the button (css: `.cf-btn:disabled`).
- used for: Add Account, Add / remove model, Save Quota, Save Changes (edit account), confirm disable / delete,
  Save Note, Expired Now (per account + model), "current" radio.

Not covered: the single write helper from D2 (still open in `IMPROVE.md`) - handlers are wrapped at the call sites. UI is still not
optimistic, it changes after the server answered. Button text doesn't change while pending.

**Issue.** Buttons stay enabled during `await set(...)`: "Save", "Add Account", "Yes, Permanently Delete" can be clicked twice.
The UI changes only after the server answered.

**Fix.** `saving` flag in the helper from D2; disable the submitting button and show it as busy.

### B8. Quota modal

Fixed 2026-12-25. What was changed:

- `percent` in the modal state is text, parsed on save - no more `NaN` in `value`.
- modal opens with the percentage displayed in the row (100 when renewed / no data), not `0`.
- save validates: percentage 0..100, hours a number >= 0; otherwise message in the modal
  (`data-testid="error-quota-modal"`), nothing is written. Before: empty fields were saved as 0.
- hours = 0 is still allowed (the only way to mark "renewed now"), with a hint that the percentage is ignored
  (`data-testid="hint-modal-hours-zero"`).

**Issue.** (line 1674)

- `percent` is a number: clearing the field stores `NaN` -> React warning "Received NaN for the `value` attribute".
- With no stored data the modal opens with `0%` while the table shows `100%`.
- `hours = 0` saves `renewsAt = now`: the model is "renewed" immediately and the entered percentage is ignored. No hint.

**Fix.** Keep `percent` as string (like `hoursUntilRenew`), parse on save. Initial percent = value displayed in the row.
Require `hours > 0`, or show "0h = renewed, percentage is ignored".

### B4. Refresh on focus: duplicated, unguarded, can overwrite fresher local state

Fixed 2026-12-25. What was changed:

- one entry point `loadData({ dim })`: guarded by `ready`, callers share the running request, `pageshow` dropped.
- all writes go through `set` / `del` wrappers which count them; a response fetched while any write was running is
  dropped and fetched again (max 3 attempts, then local state stays until the next refresh).
- response of a previous session (sign out in the meantime) is ignored.
- table is dimmed only on first load and by the "Refresh" button, refresh on focus is silent.
- empty section resets the list of accounts.

Not covered: empty section doesn't reset `settings` to defaults.


**Issue.** (line 369)

- Switching back to the tab fires `focus` + `visibilitychange` (+ `pageshow` on load) -> 2-3 parallel `get([])`.
- ~~No `ready` check: before sign-in / after sign-out it calls `get` anyway and logs an error.~~
  Fixed 2026-12-25: `loadData` returns early when `ready` is false. Rest of B4 still open.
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

Fixed 2026-12-25. What was changed:

- `handleResizePointerDown`: pointer events with capture (mouse and touch), values of the drag are local constants,
  `resizingRef` removed - nothing to crash on.
- localStorage is written once, at the end of the drag.
- widths read from localStorage: only finite positive numbers are taken.
- removing a model in settings removes the width of its column.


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

### B9. Table: empty state, colSpan, sorting

Fixed 2026-12-25. What was changed:

- disabled accounts are filtered before sorting, new message when all accounts are disabled and hidden
  (`data-testid="cell-empty-table"`).
- `colSpan` = number of columns really rendered (one less in compact mode).
- sort by "Renews" compares time left, renewed models and models without data are equal.
- status used for sorting is computed once per account. Rows still compute their own statuses for display.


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

### E3. "Expired Now" is one click, no undo

Fixed 2026-12-25. What was changed:

- one shared popconfirm (native popover, `popover-react-popconfirm` skill, css from `lib/popover/popover.css`) opened next to
  the clicked button, focus on "No". Test ids: `popconfirm-expired-now`, `button-expired-now-yes`, `button-expired-now-no`.


**Issue.** Sits next to "Set Quota...", sets 0% and a new renewal time immediately.

**Fix.** Popconfirm, or a toast with "Undo" which writes the previous leaf back (cheap after A1).

### E4. Simulation panel is always on screen

Fixed 2026-12-25. What was changed:

- off (default): only the checkbox, not sticky. On: slider and clocks, sticky as before.
- state remembered in localStorage (`antigravity_fake_time_enabled`), the offset is not (starts from 0).

Not covered: the shared localStorage hook (D5) doesn't exist yet, written the same way as the other two settings.


**Issue.** A debugging / planning tool is sticky at the top and takes two rows permanently.

**Fix.** Collapse it to a single toggle by default; expand when enabled. Remember the state in localStorage (D5 hook).

### E5. Footer link

Fixed 2026-12-25. What was changed:

- link goes to `users/<userId>/antigravity_cli` in the console, built from `FIREBASE_PROJECT_ID` and
  `FIREBASE_DATABASE_URL`; no env = no footer. The email is only in the url, not in the text.

Format of the console url was written from memory, not clicked - to verify.


**Issue.** Links to the generic `https://console.firebase.google.com/`, not to this data.

**Fix.** Deep link to the database path of the section when the project id is available in env, otherwise remove.

### E6. `index.html`

Fixed 2026-12-25. What was changed:

- `favicon.svg` stored next to the page, "Loading..." inside `#root`, `<noscript>` message, `robots` noindex.


**Issue.**

- Favicon is loaded from a third party CDN (`files.svgcdn.io`): external dependency and request on every visit, no icon offline.
- `#root` is empty until the bundle runs: blank page on slow network, nothing at all when the bundle fails or JS is off.
- No `<meta name="robots" content="noindex">` on a private tool.

**Fix.**

1. Copy the svg to `pages/services/antigravity/favicon.svg` (or `/img/`) and link it locally.
2. Put a static "Loading..." inside `#root` (React replaces it) and a `<noscript>` message.
3. Add the `robots` meta.

### E7. `updatedAt`

Fixed 2026-12-25. What was changed:

- decision: not written anymore, removed from the type too (also covers the bullet in D3). Nothing reads it, also not
  `pages/databases/firebase/agy_usage.sh` which uses the same data. Old values in the database stay where they are.


**Issue.** See D3 - written on every change, never used; with leaf writes (A1) it costs a second write per action.

**Fix.** Decide in D3; when kept, write it as its own leaf only.

### B10. "Hide Emails" leaks emails in modals

Fixed 2026-12-25. What was changed:

- `maskEmail` used in Set Quota, Edit Account, Note headings and in both confirm texts (disable, delete).

Not covered: the email input of the edit modal shows the full email (needed to edit it). `data-testid` attributes
contain the email too - not visible on the screen, but in the DOM.

**Issue.** `maskEmail` is used in the table and header only. Headings of the Set Quota, Edit Account, Confirm and Note
modals print the full email (lines 1679, 1762, 1914, 1918, 1980).

**Fix.** Use `maskEmail(...)` in these headings. The email input of the edit modal stays as is.

### B11. Clock

Fixed 2026-12-25. What was changed:

- clock is updated also right after returning to the tab; both clocks in the panel are shown without seconds.
- `maxOffsetHours`, `offsetHours` (offset limited to the max) and `effectiveNow` are computed once, at the top of the
  component; the offset label is counted from `currentTime`.
- simulation on: notice in the panel (`data-testid="notice-simulation-editing-disabled"`), percent input, progress bar,
  "Set Quota..." and "Expired Now" are disabled.

Not covered: note, edit account, settings and "current" still work during simulation - they don't depend on time.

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

## Parked

### A4. Email key encoding handles only `.`

Parked 2026-12-25, no reason given.

**Issue.** `encodeEmailKey` (line 48) replaces `.` with `,`. Firebase also forbids `#`, `$`, `/`, `[`, `]`.
`<input type="email">` accepts `a#b@x.com`, `a/b@x.com`, `a$b@x.com` - the write then throws (or `/` creates a nested path).
`decodeEmailKey` turns every `,` back into `.`, so the mapping is not reversible for a key which contained a real `,`.

**Fix.** Pick one:

- simple: validate in add / rename forms, reject emails with `# $ / [ ] ,` with a clear message. No data migration.
- proper: use the same scheme as `encodeModelKey` (`encodeURIComponent` + `.` -> `%2E`) with `decodeURIComponent`.
  Needs one-time migration of existing keys under `list/` and of `settings/current`.

Recommendation: the simple one.

### A1. Every write replaces the whole account, built from a stale copy

Parked 2026-12-25, no reason given. Items D2, E3, E7 in `IMPROVE.md` refer to it.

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
