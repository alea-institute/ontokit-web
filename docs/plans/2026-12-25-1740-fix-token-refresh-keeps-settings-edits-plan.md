---
title: Keep Settings Edits Through a Token Refresh - Plan
type: fix
date: 2026-12-25
---

# Keep Settings Edits Through a Token Refresh - Plan

## Goal Capsule

A session token renews by itself while someone works. That renewal must not change what is on the page: no lost edits, no lost focus, and no loading state in place of content.

## Product Contract

At `origin/dev` (`1e74acaa`), fourteen React Query keys hold the raw access token. Each renewal is a new key with an empty cache, so the page falls back to its loading state and the forms refill from the server.

- **R1** — Edits in the Sync from Remote, AI / LLM, and reviewer-language forms survive a renewal.
- **R2** — The translation coverage table, the review queue, and the queue's selection stay on screen, and focus stays where it was.
- **R3** — A different project, branch, or account starts over. No account sees another's answer.
- **R4** — Settings changed elsewhere still reach a form nobody has touched.

## Planning Contract

- **KTD1** — Keep the token in the keys, and carry the last answer across with `placeholderData`. Taking the token out would let one account read another's cache.
- **KTD2** — Key each section by account id. The repository already does this on the suggestions page.
- **KTD3** — Give the two forms that refill on every load the baseline check that `TranslationSettingsSection` already uses.
- **Out of scope** — Token renewal itself, the live-update connections, the editor's own queries, and lists that load in an effect.

## Implementation Units

### U1 — Carry answers across a renewal

**Covers** R2 and R3. **Files** `lib/query/tokenRefresh.ts`, the six hooks that use it, `TranslationSettingsSection.tsx`, and both translation pages.

### U2 — Leave touched forms alone

**Covers** R1 and R4. **Files** `components/projects/LLMSettingsSection.tsx` and `RemoteSyncSection` in `app/projects/[id]/settings/page.tsx`.

**Test scenarios** Type in each form, renew the token, wait for the new answer, then check the value and the focus. Cancel an edit and reopen it. Change a setting elsewhere with the form untouched. Switch accounts on the review queue.

## Verification Contract

- The new regressions fail on `1e74acaa` and pass with the fix.
- `npx vitest run`, `npx tsc --noEmit`, and `npx eslint .` pass on the pushed head.
