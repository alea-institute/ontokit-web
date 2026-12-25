---
title: Entities Described in Several Places - Plan
type: fix
date: 2026-12-25
artifact_contract: ce-unified-plan/v1
product_contract_source: ce-plan-bootstrap
execution: code
---

# Entities Described in Several Places - Plan

## Goal Capsule

- **Objective** A form shows and saves everything the file says about an entity, however many statements say it.
- **Means** Index the file by subject once, then read and patch every statement of the entity (KTD1, KTD2).
- **Delivery** One branch, stacked on #223, whose patcher it extends.

## Product Contract

### Problem Frame

Turtle lets a file describe one entity in several statements. Merged and hand-kept files do. The forms read the first statement only:

- values from later statements never show on the property and individual forms;
- the class form, which the API fills, shows them all, and a save then copies them into the first statement;
- a value deleted from a form stays in the file when a later statement holds it.

Each lookup also scanned the file. An individual form looks up one property after another, so a 20 MB file took five seconds to open one.

### Requirements

- R1. A form shows the values from every statement.
- R2. An edit lands on the statement that holds the value. A deletion removes every copy.
- R3. A statement left empty goes. Its neighbours, comments, and line ends stay.
- R4. A lookup in a text already indexed costs no scan.

## Planning Contract

- KTD1. **Resolve each subject to its IRI** instead of guessing its spellings, so `ex:X`, `<…X>`, and `<…\u0058>` meet. Rejected: more guessed forms.
- KTD2. **Decide across statements, then edit each one.** Rejected: merging them into one block, which would move text the author did not touch.
- KTD3. **Keep the index of the last text only.** A form opens and saves against one text. Rejected: a larger cache, which would pin several copies of a large file.

## Implementation Units

### U1. Index by subject

- **Files** `lib/ontology/turtleBlockParser.ts`, `lib/ontology/turtleUtils.ts`, `lib/editor/generatedEntityPersistence.ts`.

### U2. Patch several statements

- **Files** `lib/ontology/turtleBlockPatch.ts`, `lib/ontology/turtleStatement.ts`, `lib/ontology/carriedTriples.ts`, the three updaters.

## Verification Contract

- `__tests__/lib/ontology/splitSubjects.test.ts` edits, adds, and deletes across four statements through each form, with LF and CRLF, and compares graphs read by N3.js.
- Time an individual's form on a synthetic 20 MB file before and after.
- Run the full suite, lint, and type check on the head.

## Definition of Done

- The new tests fail on the base and pass on the head.
