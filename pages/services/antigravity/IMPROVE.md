# Antigravity tracker - improvements

Reviewed: `index.html`, `antigravity.entry.tsx` (+ `pages/useCustomState.ts` for the storage contract).
Not reviewed: `antigravity.entry.css`, `PLAN.md`, `pages/databases/firebase/useFirebase.ts` internals.

Order = priority. Section A can lose or corrupt data, B is broken behaviour, C is project rules, D is structure, E is small stuff.

Line numbers refer to `antigravity.entry.tsx` at the time of the review, before it was split into files (D1).

---

## A. Data loss / corruption

Nothing open - A2, A3 fixed, A1, A4 parked, see `FIXED_PARKED.md`.

---

## B. Bugs / wrong behaviour

Nothing open - B1 - B11 fixed, see `FIXED_PARKED.md`.

---

## C. Project rules (AGENTS.md)

### C2. Hand-made modals

**Issue.** 5 modals built from `cf-modal-backdrop` divs: no `Esc`, no focus trap, no focus return, no backdrop click,
no `role="dialog"` / `aria-modal`, page behind stays reachable with Tab. The confirm modal is stacked with `zIndex: 1100`.

All of them use `Modal.tsx` now, so it is one place to change.

**Fix.** `popover-react-modal-dialog` skill for Settings, Set Quota, Edit Account, Note.
Delete / disable confirmation: `popover-react-popconfirm` skill on the button (rule for delete buttons) - the separate
confirm modal and `confirmDialog` state go away.

### C4. `data-testid`

**Issue.**

- Missing on interactive elements: column resizers (`cf-col-resizer`), labels wrapping checkboxes are fine, but
  "time left" and "renews at" cells (things e2e will assert) have none.
- Test ids contain raw model names: `tag-model-Gemini 3.8 Flash`, `sort-pct-...`, `cell-...` - spaces and dots, awkward selectors.

**Fix.** Add the missing ids. Build ids from `encodeModelKey(modelName)`.
If e2e tests for this page already exist, update selectors in the same change.

---

## D. Structure / maintainability

### D6. Tests

**Issue.** Logic worth testing (key encoding, status calculation, sorting, masking) is locked inside the component.

**Fix.** After D1 add `antigravity.lib.test.ts` with `node:test` + `node:assert`, register it in `test__node.sh`.
Cases: encode/decode round trip, forbidden characters, renewed vs cooldown at the boundary, sort order, `maskEmail`.

---

## E. Smaller things

Nothing open - E1 - E7 fixed, see `FIXED_PARKED.md`.

---

## Suggested order of work

1. C2 (modals, only `Modal.tsx` and the confirmation in `EditAccountModal.tsx`).
2. D6 (tests of `antigravity.lib.ts`).
3. C4 (test ids).

Parked: A1, A4, C5. Everything else is fixed, see `FIXED_PARKED.md`.
