---
topic: Diff review inside Tree and Graph views (ce-brainstorm complete)
---
# Handoff: diff review inside Tree and Graph (brainstorm)

## State
- ce-brainstorm complete; owner confirmed the synthesis 2026-12-04. Requirements-only plan: `docs/plans/2026-12-04-1059-feat-diff-review-tree-graph-plan.md`.
- Sketch page (Claude Artifact, private): https://claude.ai/artifact/3xfqmAhfy6tkADUJzC9cMc
- Owner chose the recommended option on all four picks: 1 tree shape (rec: changed branches only, toggle to full); 2 detail pane (rec: inline in usual sections); 3 review controls (rec: one top bar in Tree and Graph); 4 large drafts (rec: bulk by filter, spot-check in tree).
- Carried forward, not re-asked (owner, 2026-12-04): per-change accept/reject with bulk by filter; AI draft arrives as a draft branch; accept builds a clean PR of accepted changes; AI revisions arrive as proposals; filters for change type, language, origin. Graph reach from owner's words: parents (lineage to roots), siblings and children on demand.

## Verified findings
- Production Graph view: web calls `GET /api/v1/projects/{id}/ontology/graph/{iri}?ancestors_depth=5...`; production API answers 404; panel shows "0 nodes, 0 edges" with no error (Playwright run 2026-12-04, anonymous, FOLIO "Area of Law").
- API branch `drain/1120-diff-generative` serves the graph at `/ontology/classes/graph` instead; web branch `entity-graph-pr` calls that path; `upstream-queue/entity-graph` and siblings call `/ontology/graph/{iri}`. Repair = align route + error state; separate first unit.
- main's graph (0.3.0) is a client-side BFS that is blank without a session (`lib/hooks/useGraphData.ts` accessToken guard) and fans out up to ~150 requests.
- Compare API (ontokit-api PR #89, `docs/api/compare.md`): 17 change types; translations and synonyms are `label_*` with language/property; no per-entity or per-subtree counts and no entity-IRI filter, so tree roll-ups need API work or client aggregation; `depends_on` ties changes to an `entity_added`.
- Tree markers exist on `drain/1120-integration` (`EntityTreeNode.tsx` CHANGE_MARKERS) fed by a 7-day event window, not base-vs-head compare; no roll-ups.
- FOLIO Explorer Entity Graph: hand-written SVG + ELK layered top-down, all ancestors to roots, subClassOf solid blue, seeAlso dashed purple, no edge text labels, single server call.

## Next
- Run `ce-doc-review` (adversarial) on the plan, then `ce-plan` to enrich it in place. Graph repair (R1-R3) is the first shippable unit.
