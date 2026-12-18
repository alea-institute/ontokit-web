---
written_at: "2026-12-18"
base: "5d1c2af (dev)"
lane: "cloud drain"
---
# Handoff: OntoKit web drain (2026-12-18)

## Where it stands

- **Base:** every pull request below branches from `dev` at `5d1c2af` and targets `dev`. Each holds one fix with its own tests. None is merged; nothing is deployed.
- **Baseline on `dev`:** lint 0 errors and 23 warnings, type-check clean, Vitest 432 files and 6,464 tests passing.
- **Gates per head:** each pull request records its own `npm run lint`, `npm run type-check`, and full `npx vitest run --maxWorkers=3` result, all exit 0. Every new regression test was also run against `dev` and fails there, unless the pull request names it as a guard.
- **How work was found:** open issues hold only product and operations items, and issue 66 (the flaky webhook test) is already closed. Defects came from targeted reviews of the Turtle rewriters, API clients and hooks, persistence and extractors, components (accessibility), pages and revision UI, settings sections, and a client-side security pass. Each was reproduced with a failing test before it was fixed.

## Pull requests, by user impact

| PR | Fix |
| --- | --- |
| 141 | Turtle block parser: comments and escaped quotes no longer delete or resurrect triples on form saves |
| 146 | Property and individual saves keep IRI-valued and typed annotations |
| 142 | Only live `@prefix`/`@base` directives count; prefix names such as `my-ont:` work; new-IRI namespace detection follows |
| 145 | A named-pattern label without Latin letters no longer mints the bare namespace as an IRI |
| 153 | Settings stop saving blank, negative, or out-of-range numbers (trust threshold, AI budgets, translation threshold) |
| 143 | IRI labels resolve again after a branch switch or a cancelled lookup |
| 148 | Pull request list shows only the latest filter's results |
| 149 | Branch creation sends one request when Enter and Create both fire |
| 147 | Accessible names and dialog semantics for six components |
| 151 | Source-editor hover shows ontology labels as text, not Markdown links or images |
| 150 | Relative dates count calendar days in history and the pull request list |
| 152 | Git graph merge lines no longer run through other commits |
| 144 | `getPreferredLabel` matches regional tags; `formatTimeAgo` handles future and invalid times |
| 140 | Editor save callbacks drop an unused `session` dependency (3 lint warnings) |

## Constraints

- **Merge order:** the pull requests are independent. Two pairs touch the same file in separate places and merge cleanly in either order: 144 and 150 (`lib/utils.ts`), and 141 and 142 (`lib/ontology/turtleUtils.ts`). 142 also edits the editor page that 140 edits, in different functions.
- **Browser evidence:** the fixture browser harness serves the app signed out, so most changed components cannot be reached there. Pull request 147 ran the compare and review browser suite (32 passed, 3 skipped by design, 1 load-sensitive failure that passed 3 of 3 times alone). Pull request 152 inspected before-and-after renders of the graph in headless Chromium.
- **Flaky browser test:** `ui-tests/review-mode.spec.ts` "graph with filters on" (phone) timed out once while a full Vitest run shared the machine; it passed alone every time.

## Found and not fixed

- **Product calls:** `getLocalName` returns `""` for an IRI ending in `/` or `#` (pinned by a test); whether named IRIs should keep Unicode letters (pull request 145 keeps ASCII); clearing a project description sends no `description` key, and sending `null` or `""` needs the API's contract.
- **Follow-ups after 142 merges:** hover, Ctrl+Click, and the lint IRI index still parse prefixes with the old pattern (`lib/editor/indexWorker.ts`, `lib/hooks/useProjectViewer.ts`, `components/editor/TurtleEditor.tsx`).
- **Low value:** `CollaborationClient` reconnects after an intentional `disconnect()`, but no production code uses it; `EntitySearchCombobox` has an unnamed close button, but nothing imports it; `CommitDetailView` mislabels a diff line whose text starts with `--` or `++`; the account settings page keeps its credit-settings error banner after a later successful load.
- **Lint warnings:** 20 remain, mostly `set-state-in-effect`; each rewrite carries behaviour risk and wants its own test.

## Next step

Review and merge the pull requests above, highest impact first. There is no private companion to this handoff; everything needed to resume is in this file and the pull requests.
