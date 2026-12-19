---
written_at: "2026-12-18"
base: "08b91ac (dev)"
lane: "cloud drain"
---
# Handoff: review follow-ups to the 2026-12-18 web drain

## Where it stands

- **Scope:** an independent review of the day's merged drain pull requests listed four non-blocking follow-ups. Each now has its own pull request against `dev` at `08b91ac`, with tests. None is merged; nothing is deployed.
- **Gates per head:** `npm run lint` (0 errors, 20 warnings, none in changed lines), `npm run type-check` (clean), and the full Vitest suite (436 files, all passing) exit 0 on every head. Every new regression test was run against `dev` and fails there, unless its pull request names it as a guard.
- **Browser runs:** the three pull requests that change UI (155, 157, 158) each ran `playwright.compare.config.ts`: 33 passed, 3 skipped by design. A throwaway page, never committed, rendered the changed components in headless Chromium against mocked API routes to check focus, the trust Save button, and later-day dates; screenshots were inspected and deleted.

## Pull requests

| PR | Follow-up to | Fix |
| --- | --- | --- |
| 155 | 147 | The PR and normalization dialogs move focus inside, trap Tab, and restore focus on close (Radix Dialog primitives, plus a `useDialogReturnFocus` hook for dialogs without a trigger) |
| 157 | 153 | A bad quiet period behind a disabled auto-accept switch no longer blocks Save and is not sent |
| 156 | 146 | Annotation predicates the form hides stay out of the picker, and the writers keep their typed values if a value arrives anyway |
| 158 | 150 | A timestamp on a later calendar day (clock skew) shows its date, not "today" or a bare time |

## Constraints

- **Merge order:** the four are independent. 156 and 155 touch no common file; 157 and 158 touch none of the others' files.
- **Escape in the preview dialog (155):** Radix handles Escape before Monaco, so Escape inside the diff editor now stays with Monaco and does not close the dialog; Escape elsewhere in the dialog does.

## Next step

- **Home lane:** review and merge 155 through 158; then consider adding `datatype` to `AnnotationUpdate` so the property and individual forms can show typed annotation values (noted in 146 and 156).

This handoff is public at `docs/handoffs/2026-12-18-drain-web-cloud-followups.md`; there is no private companion.
