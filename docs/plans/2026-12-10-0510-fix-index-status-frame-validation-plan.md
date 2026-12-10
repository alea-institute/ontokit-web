---
title: Ignore index socket frames outside the event contract
type: fix
date: 2026-12-10
artifact_contract: ce-unified-plan/v1
product_contract_source: ce-plan-bootstrap
execution: code
---

# Ignore index socket frames outside the event contract

## Goal Capsule

Validate index-status frames before they reach OntoKit Web consumers. Deliver one test-first implementation unit and hand the local commit and verification results to the orchestrator for a PR targeting `alea-institute/ontokit-web:dev`.

## Product Contract

`lib/api/indexStatus.ts` passes any decoded JSON directly to consumers on `origin/dev` at `eec4d98fc11c7c2a6a9bd4e59f1ee50d82dcaec9`. The settings page uses these messages to update reindexing state and refresh its query.

### Requirements

- R1. Forward object frames with type `index_started`, `index_complete`, or `index_failed` and a `project_id` that matches the requested project.
- R2. Allow omitted `branch`, `entity_count`, and `error`. When present, require strings for `branch` and `error` and a number for `entity_count`.
- R3. Ignore a frame outside the contract and continue processing the next frame on the same connection.

### Scope Boundaries

The change is limited to index-status message handling. Existing transport tests cover URL resolution, token encoding, parse errors, and reconnect behavior.

## Planning Contract

- KTD1. Use a private type guard in `createIndexWebSocket` to narrow the decoded JSON before dispatch. The manager already uses this factory, so both entry points share the filtering behavior.
- KTD2. Forward the original validated object so extra properties can coexist with the known fields.

## Implementation Units

### U1. Validate frames before dispatch

- **Goal** — Enforce R1–R3 at the socket boundary.
- **Dependencies** — None.
- **Files** — `lib/api/indexStatus.ts` and `__tests__/lib/api/indexStatus.test.ts`.
- **Approach** — Inspect parsed JSON as an unknown value, apply KTD1, and dispatch per KTD2.
- **Execution note** — Add fake-WebSocket cases and demonstrate the invalid frames reach the callback on the base transport before implementing the guard.
- **Test scenarios**
  - Deliver well-formed JSON containing null, a primitive, or an array and observe no callback.
  - Deliver objects with an unknown or missing type, an absent or non-string project ID, or a different project ID and observe no callback.
  - Deliver a correctly typed event with an invalid value for each optional field and observe no callback.
  - Deliver valid events after an ignored frame and observe all three known types in order, using a mix of omitted and populated optional fields.
- **Verification** — The fake socket exercises the production message handler and checks the payloads delivered to the consumer.

## Verification Contract

Run the index-status and shared notification socket suites with `--maxWorkers=2` and explicit file paths. Run the other offline repository gates and compare failures against the assigned base. Record the host commands for full-suite and browser/server verification in `WORKER-REPORT.md`.

## Definition of Done

The added cases reproduce the original dispatch bug and pass with the guard. Existing URL and reconnect assertions pass. The plan, tests, and implementation are committed locally, and the untracked worker report records verification and remaining host gates.
