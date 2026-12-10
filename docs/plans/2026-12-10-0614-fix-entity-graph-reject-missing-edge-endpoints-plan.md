---
title: Reject entity graph edges with missing endpoints
date: 2026-12-10
type: fix
artifact_contract: ce-unified-plan/v1
product_contract_source: ce-plan-bootstrap
execution: code
---

# Reject entity graph edges with missing endpoints

## Goal Capsule

- **Objective** Give the graph layout only edges it can connect to nodes in the response.
- **Means** Check endpoint membership in the API client before mapping (KTD1).
- **Execution** Make one focused change on the assigned branch and hand the verified local commit to the orchestrator for delivery.

## Product Contract

### Problem Frame

`lib/api/graph.ts` checks endpoint types and the echoed focus IRI before mapping the graph. A string endpoint can still name a missing node and reach ELK through `lib/graph/elkLayout.ts`.

### Requirements

- R1. Reject a graph through the existing `Invalid graph response` error if any edge source or target is absent from the returned node IDs.
- R2. Preserve mapping when an edge references a returned external node. Preserve valid legacy-route responses and the existing 404 fallback.

## Planning Contract

### Key Technical Decisions

- KTD1. Build a set of returned node IDs after the existing shape and focus checks. Check both endpoints of each edge against that set before mapping. The shared validation covers both routes and returns the same error as the other invalid-response checks.

## Implementation Units

### U1. Validate graph endpoints before mapping

- **Goal** Enforce R1 and R2 at the fetch boundary.
- **Dependencies** Existing mock-fetch fixtures and installed Vitest dependencies.
- **Files** `lib/api/graph.ts` and `__tests__/lib/api/graph.test.ts`.
- **Approach** Apply KTD1 in `getEntityGraph`. Use the existing mock-fetch seam to cover parsing, validation, and routing.
- **Execution note** Capture the two missing-endpoint failures against the unchanged client before implementing the check.
- **Test scenarios**
  - Return a current-route edge with a missing source and a present target. Expect the invalid-response error after one request.
  - Return a current-route edge with a present source and a missing target. Expect the same error after one request.
  - Return a current-route edge targeting an external node whose ID differs from its IRI. Expect the edge to retain the node ID.
  - Return 404 on the current route followed by a valid legacy graph. Expect mapped graph data.
- **Verification** The graph client tests and the graph hook tests pass with the fix.

## Verification Contract

Run `scout_js ontokit-web __tests__/lib/api/graph.test.ts __tests__/lib/hooks/useGraphData.test.ts --maxWorkers=1 --no-file-parallelism` before committing. Compare unexpected failures with the base and record the results in the worker report.

## Definition of Done

Both regression cases fail against the original client and pass after the fix. Valid current and legacy cases pass. The plan and change are committed locally, with verification and delivery details in the worker report.
