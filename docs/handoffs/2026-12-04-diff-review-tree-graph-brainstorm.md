---
topic: Diff review inside Tree and Graph views (ce-plan complete)
---
# Handoff: diff review inside Tree and Graph

## State
- ce-brainstorm and ce-plan complete on 2026-12-04. The plan is implementation-ready: `docs/plans/2026-12-04-1059-feat-diff-review-tree-graph-plan.md` (Product Contract R1-R25, KTD1-KTD13, units U1-U12, Verification Contract, Definition of Done).
- Document review ran on the enriched plan (coherence, feasibility, scope-guardian, design-lens, security-lens, adversarial, plus a cross-model pass): 17 fixes applied; 1 proposed fix recorded under the plan's "Deferred / Open Questions" (the graph diff should also load the base-side neighbourhood so removed child classes appear as ghosts).
- Sketch page (Claude Artifact, private): https://claude.ai/artifact/3xfqmAhfy6tkADUJzC9cMc
- Owner decisions (2026-12-04) live in the plan's Key Decisions with session-settled labels; do not re-ask them.

## Delivery shape
- PR1 (web): U1 graph repair, already in flight on `fix/graph-view-route-1204` from `drain/1120-integration`.
- PR2 (ontokit-api, base `claude/compare-review-1204-reviewed` @ 5dda8f7b): U2 then U4 then U3 in one worktree; U5 in parallel, then U6.
- PR3 (web, base `claude/compare-review-1204-reviewed`, PR #94's head): U7 starts at once against the plan's contracts; U8; then U9, U10, U11 in parallel (U11 after the branch merges U1's branch); U12 runs on the home box with a browser. PR3 merges only after PR2 deploys.

## Verified facts that shaped the plan
- PR #94 is not an ancestor of `drain/1120-integration` (checked 2026-12-04), so the web review units base on PR #94's head (KTD1).
- `fix/graph-view-route-1204` was not visible on origin at planning time.
- Production Graph view calls `/ontology/graph/{iri}` and gets 404; the API serves `/ontology/classes/graph` on `drain/1120-diff-generative`.
- The API's `change_id` hashes the change's content, and the `entity_added` id hashes only the declaration; hence the dependency fingerprint in KTD7.

## Next
- The orchestrating session dispatches the units. Implementation has not started; do not start ce-work from this handoff without that dispatch.
