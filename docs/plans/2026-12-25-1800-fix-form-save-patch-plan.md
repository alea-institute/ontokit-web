---
title: Form Saves Edit Only What Changed - Plan
type: fix
date: 2026-12-25
artifact_contract: ce-unified-plan/v1
product_contract_source: ce-plan-bootstrap
execution: code
---

# Form Saves Edit Only What Changed - Plan

## Goal Capsule

- **Objective** Saving a class, property, or individual form changes the triples the author changed. Every other byte of the file stays.
- **Means** Compare the form's description of the entity with the statement in the source, and edit the objects that differ (KTD1).
- **Delivery** One branch from `dev`, after #177, whose class writer it changes.

## Product Contract

### Problem Frame

The three updaters generate a fresh block and paste it over the old block's lines. That deletes what no form knows about:

- comments inside the block, and the author's order, layout, and CRLF line ends;
- a second statement that shares a line with the entity, which turns into broken Turtle;
- the next entity, when the `.` between the two is missing;
- `owl:deprecated false`, and blank labels and comments.

Leaving a field without editing it also starts a save, so opening an entity and moving on could commit a rewrite.

### Requirements

- R1. A save with no edits returns the source unchanged, and commits nothing.
- R2. A save with one edit changes that triple only. An independent parser confirms it.
- R3. Comments, order, spelling, and line ends survive outside the edited object.
- R4. A statement that is not well formed is refused, with the place named. Nothing is written.

## Planning Contract

- KTD1. **The generated block becomes a description.** The generators and their carry-over rules stay. Their output is parsed and compared with the source by meaning, so spelling differences are not edits. Rejected: teaching each form to emit edits, which would triple the logic.
- KTD2. **A new value takes the place of one it displaced** under the same predicate. Others follow that predicate's last value, and new predicates go last.
- KTD3. **Strict on write, lenient on read.** Forms still open a malformed entity, so the author can see it.

## Implementation Units

### U1. Read a statement with positions

- **Files** `lib/ontology/turtleBlockParser.ts`, `lib/ontology/turtleStatement.ts`, `lib/ontology/turtleUtils.ts`.

### U2. Patch the statement

- **Files** `lib/ontology/turtleBlockPatch.ts`, the three updaters, `lib/ontology/carriedTriples.ts`.

### U3. Commit nothing when nothing changed

- **Files** `app/projects/[id]/editor/page.tsx`.

## Verification Contract

- `__tests__/lib/ontology/formSavePatch.test.ts` saves 19 awkward entities and 150 generated ones through each form, with LF and CRLF, and compares graphs read by N3.js.
- Run the full suite, lint, and type check on the head.

## Definition of Done

- The new tests fail on the base and pass on the head.
- Tests that pinned the regenerated layout now pin the author's layout, as strictly as before.
