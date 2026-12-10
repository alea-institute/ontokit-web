---
title: Show graph siblings as parents respond
type: fix
date: 2026-12-10
artifact_contract: ce-unified-plan/v1
product_contract_source: ce-plan-bootstrap
execution: code
---

# Show graph siblings as parents respond

## Goal Capsule

Graph users can see the siblings already available for the focused class while other parent requests are pending. The worker verifies the change offline and hands the commits to the orchestrator.

## Product Contract

### Summary

Publish each parent's siblings when its request succeeds and group the visible entries in the original parent order.

### Problem Frame

At the verified `origin/dev` tip `62eb5669`, `lib/hooks/useGraphSiblings.ts` waits for every parent request to settle before returning any siblings to `components/graph/OntologyGraph.tsx`. One slow parent holds up all the available results.

### Requirements

- R1. Publish successful parent results independently, even while another parent is pending or has failed.
- R2. Group visible children in the original parent order and request at most eight parents.
- R3. Hide results from the previous parent or branch selection and ignore its late responses.

## Planning Contract

- KTD1. Keep the parallel requests in the existing effect. Collect successful results by parent position and publish a fresh flattened snapshot on each success.
- KTD2. Scope each snapshot to the active request inputs and use effect cleanup to retire in-flight callbacks. The hook identifies focus changes through the selected parent list. Classes sharing those inputs can use the same children because the graph view filters the focus class itself.

### High-Level Technical Design

Each effect run starts the capped request batch. A successful response fills its parent's position and publishes the available groups in order. A rejection leaves that position empty. When inputs change, render hides the previous snapshot and effect cleanup prevents retired requests from publishing again.

## Implementation Units

### U1. Verify and implement progressive siblings

Cover R1–R3 in `__tests__/lib/hooks/useGraphSiblings.test.ts` at the hook boundary with deferred API responses. Run the new test against the original hook first. Implement KTD1 and KTD2 in `lib/hooks/useGraphSiblings.ts`.

- Resolve the second parent while the first is pending. Expect the second group immediately, then expect both groups in input order after the first responds.
- Resolve one parent while another is pending. Expect the successful group to stay visible after the pending request rejects.
- Change parents or branch while a response is pending. Resolve the old response after the current request succeeds and verify that current results survive.
- Supply more than eight parents and verify the request count and selected parents.

## Verification Contract

Run the targeted Vitest hook suite for the initial failure and the passing implementation. Before each commit, run the full Vitest suite with coverage and the offline release checks using the installed dependencies. Compare failures with the assigned base. Record test counts, exit statuses, and pending host checks in the worker report.

## Definition of Done

The hook tests prove progressive results, parent ordering and cap, partial failure, and stale response handling. Commit the plan separately from the hook and regression tests. Record both SHAs and hand the worktree to the orchestrator.
