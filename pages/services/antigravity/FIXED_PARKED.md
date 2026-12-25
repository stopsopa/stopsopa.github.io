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

---

## Parked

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
