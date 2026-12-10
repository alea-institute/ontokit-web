---
title: Member search combobox accessibility - Plan
type: fix
date: 2026-12-10
artifact_contract: ce-unified-plan/v1
product_contract_source: ce-plan-bootstrap
execution: code
---

# Member search combobox accessibility - Plan

## Goal Capsule

People using a screen reader can identify the member search and hear which result is highlighted before choosing it. Use the existing input and results popup (KTD1). The task and repository instructions govern the work. If the fix is already on `origin/dev`, stop with evidence. Deliver local commits and a verification report for the orchestrator.

## Product Contract

### Summary

Give the project member picker a named combobox, a named listbox, and a clear-search button with an accessible name.

### Problem Frame

The input in `components/projects/user-search-input.tsx` exposes no combobox state, and its suggestions are standalone options. The highlighted row changes visually without an accessible focus target. The clear button has only an icon. The checked `dev` branch has the same component blob as local `origin/dev` at `f76e7742`.

### Requirements

- R1. Expose the input's expanded state and associate it with its visible result list. Give each option a stable, instance-specific ID.
- R2. Keep the active descendant in sync with arrow keys and hover. Clear it on dismissal, selection, result replacement, and query clear.
- R3. Preserve search timing, keyboard navigation boundaries, mouse selection, and the project-admin notice.

## Planning Contract

### Key Technical Decisions

- KTD1. Follow the instance-scoped React ID pattern used in `components/revision/BranchSelector.tsx`. Derive option IDs from the listbox ID and user ID so that reopening or reordering results preserves identity.
- KTD2. Derive the accessible open state from the presence of a visible, nonempty list. Use the current highlight to identify the active option. Reset the highlight on close and when new results arrive so cached or delayed results open without carrying a previous highlight. Keep DOM focus on the input during navigation.

## Implementation Units

### U1. Cover the combobox before implementing it

- **Files** `__tests__/components/projects/user-search-input.coverage.test.tsx`.
- **Requirements** R1–R3. Extend the existing Testing Library tests with mocked HTTP responses and fake timers. Run the focused suite against the original component to see the new assertions fail.
- **Test scenarios**
  - Check the combobox and clear button names, the listbox relationship, and the matching active descendant and selected option through arrow navigation and Enter.
  - Highlight an option, dismiss with Escape or an outside click, and refocus. Check that the cached options keep their IDs and reopen without an active descendant.
  - Hover and select with the mouse, then clear. Check focus and collapsed state. Also focus and activate Clear while an option is highlighted. Verify that focus returns to the input and that the list stays closed.
  - Render two inputs with the same results and verify that each owns its own listbox and option IDs.
  - Replace highlighted results with delayed, reordered results and check that the active descendant is absent until the next navigation. Keep the existing debounce and forbidden-response coverage.

### U2. Expose and synchronize the accessibility state

- **Files** `components/projects/user-search-input.tsx`. Start after U1 has demonstrated the gap.
- **Requirements** R1–R3. Attach the named listbox and option IDs to the existing popup, label the input and clear control, and reset the highlight on close and result changes. Run the U1 scenarios again and check the existing component and settings integration coverage.

## Verification Contract

Run `node node_modules/vitest/vitest.mjs run --maxWorkers=2 __tests__/components/projects/user-search-input.coverage.test.tsx` with individual links to the installed packages in a worktree-local `node_modules` directory. Keep generated test caches in that local directory. Before each commit, run the full documented Vitest suite offline, including its coverage mode, and compare any failures to the base. Use jsdom for the interaction checks.

## Definition of Done

The focused suite passes, full-suite results and any pre-existing failures are recorded, and the plan and implementation are committed by explicit path. Remove the temporary dependency links and local caches and leave the worker report untracked.
