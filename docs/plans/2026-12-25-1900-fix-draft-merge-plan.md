---
title: Unsaved Edits and Other People's Changes - Plan
type: fix
date: 2026-12-25
artifact_contract: ce-unified-plan/v1
product_contract_source: ce-plan-bootstrap
execution: code
---

# Unsaved Edits and Other People's Changes - Plan

## Goal Capsule

- **Objective** An unsaved edit survives a closed browser, and saving it changes only what its author changed.
- **Means** Restore the draft on the first render, keep the form it started from, and merge entry by entry (KTD1, KTD2).
- **Delivery** Three stacked branches: `claude/lost-drafts`, `claude/restored-drafts`, `claude/entry-merge`.

## Product Contract

### Problem Frame

Every form save writes the whole form. Three gaps let it write too little or too much:

- a property or individual form whose source was already loaded never took up its draft, then deleted it;
- a draft reopened later carried old values for every field, and a save put them back;
- an open form treated all annotations as one field, so an edit to one note held back a colleague's change to another.

### Requirements

- R1. A waiting draft shows in its form, and a save writes it.
- R2. A restored or open form takes in every change its author did not also make.
- R3. Where both changed the same text, the author's version stands, as it does today.
- R4. Drafts from older versions still open.

## Planning Contract

- KTD1. **Keep the starting form in the draft.** Rejected: a revision number, which needs a fetch that can fail.
- KTD2. **Merge lists by entry and groups by property.** Rejected: a conflict dialog, which interrupts for changes that do not conflict.

## Implementation Units

### U1. Restore on the first render

- **Files** `lib/hooks/useEntityAutoSave.ts`.

### U2. Keep the starting form

- **Files** `lib/stores/draftStore.ts`, `lib/hooks/useAutoSave.ts`, `lib/hooks/useFormRefresh.ts`, the three detail panels.

### U3. Merge by entry

- **Files** `lib/editor/mergeForm.ts`, `lib/hooks/useFormRefresh.ts`.

## Verification Contract

- `formRefresh.integration.test.tsx` runs the real panels, extractors, auto-save, and Turtle writers.
- `mergeForm.test.ts` covers each merge rule.
- Run the full suite, lint, and type check on each head.

## Definition of Done

- Each branch's new tests fail on its base and pass on its head.
