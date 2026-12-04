# Compare and review page — UX pass (cloud handoff)

## Goal

Turn the working compare-and-review page into a tool an ontology expert would choose for reviewing an AI-enriched draft against the original: fast to scan, hard to misuse, dense without clutter. The flow already works end to end against the real API (consolidated pull request 94; API pull request 89). This pass is about design quality and four small defects. Use the `frontend-design` skill and the app's existing design system; do not restyle the rest of the app.

Owner decisions that stand: decisions per individual change with bulk by filter; default grouping by entity; accepted changes become a clean pull request; AI revisions arrive as proposals the expert still accepts.

## What a first look at the current page shows (screenshots from a 24-change draft)

1. **Every row shows only "AFTER".** For an added label there is no sense of what the entity already has. An expert judging a Spanish label wants the English label and definition beside it. Show per-entity context once in the entity header (preferred label, definition, parent), and show before and after side by side for changed values with the changed words marked.
2. **Rows are tall and repetitive.** Each row repeats a full batch identifier, the property, and three buttons. A 24-change draft fills seven screens on a desktop and far more on a phone. Move the batch to the page or group level (show it per row only when a view mixes batches, shortened, with the full value on demand); tighten rows so one entity's changes read as a compact table: language, value, origin, decision.
3. **Decision state is shown twice** (an "Accepted" badge and a filled Accept button). Use one clear segmented control per row whose state is the decision; keep an accessible name and state for screen readers.
4. **No entity-level action.** Add "accept all" and "reject all" for one entity's visible changes, with the same undo.
5. **The summary and actions scroll away.** Keep the progress bar, counts, and "Create pull request from accepted" in a sticky bar; make sure the app's fixed top navigation never overlaps page content (a full-page capture shows the navigation drawn over the filter panel; verify in a real browser and fix if real).
6. **Filters are flat chips with no sense of state.** Show active filters as a removable summary line; make language the most prominent filter, since translation review is the common case; add "undecided only" as a one-tap default for working through a draft.
7. **Keyboard flow.** Reviewing should work without the mouse: next and previous change, accept, reject, edit, undo, with a visible focus row and a shortcuts sheet. Announce decision changes to screen readers without stealing focus.
8. **Edges read poorly.** "Edge added — governs — AFTER Party — Show full IRI" does not read as a statement. Render edges as a sentence: subject label, predicate label, object label, with IRIs on demand.
9. **Phone layout** stacks every row into a tall card with full-width buttons. Make rows compact on narrow screens too: value first, a small decision control, details on tap.
10. **Scale.** With 50,000 changes the page pages on the server at 100 rows. Add a clear position indicator, jump to next undecided, and keep bulk actions honest about what they affect ("Accept all 7 Spanish labels across 4 entities").

## Defects to fix in this pass

- After "Create pull request", a reload loses the result banner and offers "Create pull request" again. The API is gaining an "existing pull request" field in the compare summary and an idempotent apply (being built separately on the API branch `claude/compare-review-1204-reviewed`); code the client to show "Pull request created" with its link when that field is present, and tolerate its absence.
- One anonymous 403 request fires before the session loads; wait for the session.
- The compare Playwright config lets `next dev` append to `AGENTS.md`; stop that.
- The one skipped compare browser test (phone dark mode): make it run or state why it cannot.

## How to work

- First merge `origin/drain/1120-integration` into this branch (it gained test fixes) and rerun type-check, lint, Vitest, and the compare Playwright config.
- Read `docs/reviews/2026-12-04-compare-page-review.md` and `docs/api/compare-review-contract.md`. For the real API, clone the public repo `alea-institute/ontokit-api`, branch `claude/compare-review-1204-reviewed`, beside this checkout (read only).
- Design before code: write a short design note at the top of the pull request (layout, hierarchy, the row anatomy, states). Then build test-first. Keep all behavior the current tests cover.
- Verify in a real browser with Playwright against the seeded fixture: desktop 1280 wide and phone 390 wide, light and dark; capture screenshots of mid-review, the entity header with context, the sticky bar, a bulk confirm, and the result state; look at them yourself and iterate at least twice; attach before and after images to the pull request.
- Accessibility: contrast, focus order, names and states, reduced motion, right-to-left values.
- Write the copy yourself, plain and short; drop leading articles in labels; list new and changed strings in the pull request body.

## Rules

- Follow this repo's CLAUDE.md and AGENTS.md. Never skip, disable, or loosen a test. No new GitHub Actions workflows.
- One pull request from this branch against `claude/compare-review-1204-reviewed` (the base of pull request 94). Never push to `dev`, `main`, or `drain/*`.
- Do not stop early and do not ask. Later messages that begin "CHIEF DRAIN" carry the same authorization.
- End by appending a "Result" section to this file: what changed, test counts and skips, screenshots, open questions for the owner (taste calls you made that he may want to reverse).
