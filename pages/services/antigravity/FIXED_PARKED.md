# Antigravity tracker - fixed and parked

Items moved here from `IMPROVE.md` (removed there), with original id and full description.

- **Fixed** - done, with short note what was actually changed.
- **Parked** - decided not to do now, with the reason if given.

---

## Fixed

_nothing yet_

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
