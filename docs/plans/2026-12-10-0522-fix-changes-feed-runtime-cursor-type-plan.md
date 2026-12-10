---
title: Validate changes-feed cursors at runtime
date: 2026-12-10
type: fix
artifact_contract: ce-unified-plan/v1
product_contract_source: ce-plan-bootstrap
execution: code
---

# Validate changes-feed cursors at runtime

## Goal Capsule

- **Objective** Keep malformed changes-feed cursors out of follow-up requests.
- **Means** Validate cursors at the changes API boundary (KTD1).
- **Execution** Work from the scoped task on the assigned branch. Stop if upstream already contains the fix or the wrapper issues a stop request. Hand local commits and verification evidence to the orchestrator for delivery to `alea-institute/ontokit-web` on `dev`.

## Product Contract

### Summary

The changes API should return a usable pagination token or `null` and include only usable tokens in request URLs.

### Problem Frame

The current cursor sanitizer trusts the response type. A short array passes the length check and can become a repeated `cursor` query parameter when a caller requests another page.

### Requirements

- R1. Normalize non-string, empty, and over-limit response cursors to `null`.
- R2. Omit invalid outgoing cursor values from the query string.
- R3. Preserve valid opaque cursors, including punctuation, and retain the existing 4,096-character limit.

## Planning Contract

### Key Technical Decisions

- KTD1. Put the runtime string check in the shared cursor sanitizer in `lib/api/changes.ts`. Both response normalization and request serialization already use it. Reuse the existing length check so valid pagination tokens retain their current behavior.

## Implementation Units

### U1. Guard both directions at the API boundary

- **Goal** Enforce R1–R3 through the public wrapper.
- **Dependencies** Existing fake-fetch fixtures and the installed Vitest environment.
- **Files** `lib/api/changes.ts` and `__tests__/lib/api/changes.test.ts`.
- **Approach** Apply KTD1 with the existing mock HTTP response and query assertions. This exercises JSON parsing and URL serialization in the wrapper.
- **Execution note** Capture the failing transport tests before editing the sanitizer.
- **Test scenarios**
  - Return a short array and a length-bearing object in separate fake HTTP responses. Each results in `next_cursor: null`.
  - Pass those malformed values as outgoing cursors and verify the resulting request omits the parameter.
  - Read a cursor containing `+/=` and use it to request the next page. The decoded query contains the original string.
  - Accept a 4,096-character cursor and reject a 4,097-character cursor. Retain the existing outgoing cutoff assertion.
- **Verification** The fake-fetch transport suite passes after the fix, along with the Changes page integration suite.

## Verification Contract

Run Vitest with two workers on affected files. Run the available offline repository gates before committing. Compare failures against the unchanged base and record any host-only checks in the worker report.

## Definition of Done

The regression fails against the original sanitizer and passes with the fix. The plan, tests, and wrapper change are committed locally, and the worker report records the verification and remaining delivery steps.
