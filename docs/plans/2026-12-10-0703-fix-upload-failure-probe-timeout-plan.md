---
title: Bound the upload failure probe - Plan
date: 2026-12-10
type: fix
artifact_contract: ce-unified-plan/v1
product_contract_source: ce-plan-bootstrap
execution: code
---

# Bound the upload failure probe - Plan

## Goal Capsule

- **Objective** Give users an error promptly when an upload fails and the API stops responding.
- **Means** Limit the diagnostic HEAD request with an abort timer (KTD1).
- **Execution** Make one focused local commit on the assigned branch and hand it to the orchestrator for host verification.

## Product Contract

### Problem Frame

After an XHR upload error, `lib/api/client.ts` waits for a HEAD request before rejecting the upload promise. A stalled probe can leave that promise pending indefinitely.

### Requirements

- R1. Cancel a stalled probe at its deadline and reject the upload with the existing unreachable-server `ApiError`.
- R2. Release the probe timer when HEAD settles. Preserve both existing messages for an immediate network failure and a reachable API.

## Planning Contract

### Key Technical Decisions

- KTD1. Give the probe two seconds with an `AbortController` and clear its timer in `finally`. Start the timer in the XHR error handler. Keep the probe as one direct HEAD fetch so the regular API client's retry policy stays separate.

## Implementation Units

### U1. Bound the HEAD probe

- **Requirements** R1 and R2.
- **Files** `lib/api/client.ts` and `__tests__/lib/api/client.test.ts`.
- **Approach** Write the fake-timer regression first using the existing mock XHR and a fetch mock that rejects on signal abort. Run it against the unchanged client before adding the timer.
- **Test scenarios** The stalled probe leaves the upload pending at 1,999 ms. At 2,000 ms the signal is aborted and the upload rejects with the unreachable-server `ApiError`. The immediate network-failure and responding-server cases retain their messages and leave no timer pending.
- **Verification** Run the upload tests and then the containing client test file.

## Verification Contract

Run the following serially with the worker's offline dependencies before committing.

```bash
scout_js ontokit-web __tests__/lib/api/client.test.ts -t 'api.uploadWithProgress' --maxWorkers=1 --no-file-parallelism
scout_js ontokit-web __tests__/lib/api/client.test.ts --maxWorkers=1 --no-file-parallelism
```

Compare any unexpected failures with the base. Record the focused results and remaining host gates in the worker report. The worker's memory limit reserves the full suite for the orchestrator.

## Definition of Done

The new regression fails against the unchanged client and passes with the timeout. Both focused commands pass, temporary dependency links are removed, and the local commit and verification results appear in the untracked worker report.
