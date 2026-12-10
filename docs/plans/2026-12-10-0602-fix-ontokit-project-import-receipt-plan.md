---
title: Reject invalid project import receipts
type: fix
date: 2026-12-10
artifact_contract: ce-unified-plan/v1
product_contract_source: ce-plan-bootstrap
execution: code
---

# Reject invalid project import receipts

## Goal Capsule

An ontology file import succeeds in OntoKit Web only when the caller has a project ID it can use to open the imported project. The worker implements and verifies the change locally. The orchestrator owns publication to the `dev` branch through a PR.

## Product Contract

### Summary

Validate the receipt in `projectApi.import()` for both the regular and progress uploads.

### Problem Frame

Both upload paths return their transport result directly. The new project page uses its `id` for navigation. An empty body or an invalid ID can turn an HTTP success into an import error or invalid destination.

### Requirements

- **R1.** Reject empty or unreadable successful responses and receipts without a usable project ID as an `ApiError` on both transports.
- **R2.** Return valid receipts intact and preserve upload progress callbacks, existing transport errors, and the generic upload helpers’ response handling.

## Planning Contract

### Key Technical Decisions

- **KTD1.** Await the chosen transport and validate at the single point where the two paths converge. Treat IDs as opaque, non-blank strings, consistent with `Project.id` and the existing import test fixture.
- **KTD2.** Use `ApiError` with a message that describes the invalid receipt. Normalize a successful fetch response's JSON parse failure within the project import boundary. The XHR helper already turns empty or malformed bodies into `undefined`.

## Implementation Units

### U1. Validate the successful import response

**Requirements** R1, R2

**Files** `lib/api/projects.ts`, `__tests__/lib/api/projects.test.ts`, and the existing coverage in `__tests__/lib/api/client.test.ts`

**Approach** Add failing mocked-response tests first, then implement KTD1 and KTD2. Exercise the API through its regular and progress transports.

**Test scenarios**

- Both transports reject an empty body, malformed JSON, JSON null, a missing ID, a non-string ID, and empty or whitespace-only IDs.
- Both transports return a valid receipt intact. The progress path still calls the supplied callback.
- Both transports surface an HTTP error with its original status and message. The client suite continues to pin the generic empty-response behavior.

## Verification Contract

Run the projects and generic API client Vitest suites with a maximum of two workers, including the documented coverage mode where available. Run the documented offline Node test suites, lint, and type checking. Compare any verification failures against the base. The orchestrator owns server and browser verification on the host.

## Definition of Done

The new tests demonstrate the defect before the fix and pass afterward. Existing transport tests pass. The local commits contain only the plan, receipt validation, and regression tests. The worker report records the evidence and remaining host checks.
