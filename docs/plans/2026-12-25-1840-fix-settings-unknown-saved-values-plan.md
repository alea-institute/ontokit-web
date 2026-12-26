---
title: Settings Sections Show Unknown Values As Saved - Plan
type: fix
date: 2026-12-25
---

# Settings Sections Show Unknown Values As Saved - Plan

## Problem

Three project settings sections treat a failed read as an answer:

- **AI settings** say "No AI provider configured" and offer a blank form. Saving it replaces the settings nobody could see.
- **Lint rules** show the default level as chosen, with "0 of N enabled". Saving stores that.
- **Search index** says "No index status available", even while the first read still runs.

## Approach

Reuse `components/projects/LoadFailure.tsx` from the failed-reads branch.

1. AI settings: a 404 still means "not configured". Any other failure shows the failure and "Try again" in place of the form.
2. Lint rules: hide the choices until rules, levels, and saved choices have all loaded. Keep today's failure text.
3. Search index: a 404 keeps today's text. A running read shows a spinner; a failed one shows the failure.

## Proof

One new test per section fails on the base. Existing tests stay as they are, apart from one fixture that answered 403 for "no status" and now answers 404.
