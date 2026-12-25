---
title: Keep Lists and Diffs Through a Token Refresh - Plan
type: fix
date: 2026-12-25
---

# Keep Lists and Diffs Through a Token Refresh - Plan

## Goal Capsule

A session token renews by itself while someone reads. The list or diff they are reading stays where it is.

## Product Contract

At `origin/dev` (`1e74acaa`), the pull request list, the Properties and Individuals lists, and the commit diff load in an effect that depends on the token. A renewal swaps each one for a spinner, opens collapsed property groups again, and opens closed files again.

- **R1** — A renewal reloads behind the content. The content changes only when an answer arrives.
- **R2** — A failed reload leaves the content alone, unless the server refuses access. Then the content goes and the page says why.
- **R3** — A different project, branch, filter, page, or commit still shows the loading state. So does signing in.

## Planning Contract

- **KTD1** — Each component remembers what its content answers, and compares that with what it is about to ask.
- **KTD2** — Reload on renewal instead of skipping the load. These components do not know which account is reading, and a new account must get its own answer.
- **Out of scope** — Token renewal itself, React Query screens, and the revision history list, which two open pull requests change.

## Implementation Units

### U1 — Load behind the content

**Files** `components/pr/PRList.tsx`, `components/editor/standard/PropertyTree.tsx`, `components/editor/standard/IndividualList.tsx`, `components/revision/CommitDetailView.tsx`, and their tests.

**Test scenarios** Renew the token with a list open, with a group collapsed, and with a file closed. Fail the reload. Refuse the reload. Fail the first load, then renew.

## Verification Contract

- The new regressions fail on the base and pass with the fix.
- `npx vitest run`, `npx tsc --noEmit`, and `npx eslint .` pass on the pushed head.
