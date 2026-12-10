---
title: Normalize the WebSocket Base URL - Plan
type: fix
date: 2026-12-10
artifact_contract: ce-unified-plan/v1
product_contract_source: ce-plan-bootstrap
execution: code
---

# Normalize the WebSocket Base URL - Plan

## Goal Capsule

- **Objective** Index, lint, and quality clients connect to the configured WebSocket endpoint with a single separator before its API path.
- **Means** Normalize configured URLs at the shared base URL helper.
- **Delivery** Commit the plan and fix locally and record verification for the orchestrator.

## Product Contract

### Summary

Allow a trailing slash in an explicit WebSocket base or an API-derived base.

### Problem Frame

On `origin/dev` at `eec4d98f`, both configuration branches in `lib/api/websocketUrl.ts` preserve a trailing slash. Socket clients add a path beginning with `/api`, which produces a double slash at the join.

### Requirements

- R1. Join the base and endpoint with one slash while preserving any configured path prefix.
- R2. Preserve explicit WebSocket URL precedence, HTTP and HTTPS scheme mapping, the TLS page origin fallback, and the localhost fallback.
- R3. Verify the exact endpoint and encoded synthetic token for each constructor with explicit and API-derived bases ending in a slash.

## Planning Contract

- KTD1. Remove trailing slashes from configured bases at `getWebSocketUrl`. Keep the existing precedence and use the callers’ leading slash as the separator.

## Implementation Units

### U1. Normalize configured socket bases

- **Goal** Satisfy R1–R3 at the shared boundary.
- **Files** `lib/api/websocketUrl.ts` and `__tests__/lib/api/websocketUrl.test.ts`.
- **Approach** Extend the existing table-driven constructor doubles, then apply KTD1. The doubles capture URL construction before any network activity.
- **Execution note** Observe the new cases fail on the base implementation before editing the helper.
- **Test scenarios**
  - For each constructor, set a prefixed explicit base ending in a slash alongside a different API URL. Assert the full endpoint selected from the explicit base, including the encoded token.
  - For each constructor, test HTTPS with a port and path prefix and HTTP without a prefix, both ending in a slash. Assert the mapped scheme, complete endpoint, and encoded token.
  - Keep the existing no-slash and fallback cases in the focused run.
- **Verification** The new cases expose the doubled separator with the base helper and pass after normalization.

## Verification Contract

Run affected Vitest files with at most two workers. Run available offline repository gates before committing. Compare unexpected failures with the starting base and record pending host gates.

## Definition of Done

The plan and implementation are committed by explicit path. The untracked worker report includes the commit and verification evidence. Remove the temporary dependency symlink.
