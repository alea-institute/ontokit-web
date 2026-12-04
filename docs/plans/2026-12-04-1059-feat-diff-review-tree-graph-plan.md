---
title: Diff Review in Tree and Graph Views - Plan
type: feat
date: 2026-12-04
topic: diff-review-tree-graph
artifact_contract: ce-unified-plan/v1
product_contract_source: ce-brainstorm
execution: code
---

# Diff Review in Tree and Graph Views - Plan

## Goal Capsule

- **Objective:** An ontology expert reviews an AI-enriched draft of a large ontology such as FOLIO (about 18,000 classes) where they already work, in the class Tree and the Graph. They see where the changes cluster, judge a sample in context, decide the rest in bulk, and leave with a clean pull request of accepted changes only.
- **Product authority:** Damien Riehl (project owner). The decisions recorded below came from his answers on 2026-12-04.
- **Open blockers:** None for planning. Delivery depends on the compare-review API (ontokit-api PR #89) and on the new API capabilities listed under Dependencies / Assumptions.

---

## Product Contract

### Summary

Review becomes a mode of the existing editor. A review bar across the top of the Tree and Graph views carries progress, filters, navigation, bulk decisions, and Create pull request. The tree prunes to the branches that changed and shows rolled-up counts. The detail pane shows each change in place with accept, reject, and edit. The Graph view paints the same changes onto a FOLIO-style lineage graph. The existing compare list page stays as a third view, and a repair of production's broken Graph view ships first.

### Problem Frame

OntoKit's direction is to let experts assess what an AI changed in an ontology: added translations, synonyms, new classes, and new edges between classes. The API can already compare a draft branch with its base, record a decision per change, and build a pull request from accepted changes. The web's only surface for this is a compare page that lists changes as rows grouped by class. The owner rejected it as the primary view because it strips away the structure experts judge changes by. A new subclass makes sense only beside its parent and siblings, and a new edge only in the graph it joins.

The Graph view that would supply that context is broken in production. The production web calls `GET /api/v1/projects/{id}/ontology/graph/{iri}`, the production API has no such route and answers 404, and the panel shows "0 nodes, 0 edges" with no error (verified 2026-12-04 against FOLIO, signed out). Separately, `main`'s older graph hook returns no graph to signed-out viewers of public projects.

Scale shapes everything. A draft that adds a Spanish label to every FOLIO class carries about 18,000 changes, and the API accepts drafts of up to 250,000 changed statements. No expert decides those one at a time. Experts spot-check a sample in context and decide the rest by filter.

### Key Decisions

- **Review lives inside the editor's Tree and Graph views, with the list as a secondary view.** It replaces "grouped by entity" as the default view, because experts judge structural changes by their surroundings. Governs R4, R6. (session-settled: user-approved — chosen over a queue drawer beside the tree and over retiring the list page: the list keeps its value for triage without costing the tree width.)
- **The tree prunes to changed branches by default, with a switch to the full tree.** Governs R7, R9. (session-settled: user-approved — chosen over a fully expanded tree with markers and over two side-by-side trees: pruning removes the hunt across 18,000 classes, and side-by-side halves the width.)
- **Changes appear inline in the detail pane's usual sections.** Governs R13, R14. (session-settled: user-approved — chosen over a separate Changes tab and over before/after columns: the class reads as it will after merge, with context intact.)
- **One review bar across the top of Tree and Graph.** Governs R5. (session-settled: user-approved — chosen over a right-hand queue drawer: it stays put while the reviewer moves between views.)
- **Large drafts are reviewed by filter and spot-check.** Governs R10, R19. (session-settled: user-approved — chosen over a sampled queue and over deciding every change by hand: the expert samples in the tree, then decides the filtered set in one move.)
- **Graph repair ships first as its own deliverable.** The broken production graph blocks the graph half of this work and hurts every user today. Governs R1–R3.
- **Carried from the owner's earlier 2026-12-04 decisions:** per-change accept or reject, with bulk actions by filter; the AI draft arrives as a draft branch in the project; accepting builds a clean pull request of accepted changes only; AI revisions arrive as proposals the expert still accepts; filters cover change type, language, and origin. Governs R5, R15, R16, R24, R25.
- **Graph reach follows the owner's description.** The owner asked for each class in the context of its parents, with siblings and children "sometimes". The default draws lineage to the roots (as FOLIO's Entity Graph does), children, and see-also neighbours; siblings come on demand. Governs R3, R18.

### Requirements

**Graph repair**

- R1. The Graph view renders for any class in production, for signed-in users and for signed-out viewers of public projects.
- R2. When graph data fails to load or lay out, the panel shows an error with a retry, never an empty canvas.
- R3. The graph shows the focus class with its full lineage to the root classes, its children, and its see-also neighbours, and distinguishes subclass and see-also edges, with readable labels.

**Entering review and the review bar**

- R4. A reviewer enters review for a base and head pair from the draft-intake result, from the project page, or from the List view, and the review link is shareable.
- R5. The review bar appears in Tree and Graph and shows decided out of total, a stale-decision count, filters (change type, language, origin, entity type, decision), Previous and Next undecided within the current filter, accept or reject all shown, and Create pull request.
- R6. The compare list page (web PR #94) remains as a List view of the same pair with the same filter row, and switching between Tree, Graph, and List keeps the filters and the current change.
- R21. The review bar has an explicit Exit review control; exiting with an unsaved inline edit asks whether to keep or discard it. Create pull request leaves undecided changes out, after a confirmation that states how many remain undecided, and then opens the new pull request.
- R22. Previous and Next undecided, accept, and reject have keyboard shortcuts listed in the editor's shortcut help. Navigation moves focus to the selected change, and decisions and count changes are announced to screen readers.
- R25. Bulk accept and reject, from the bar (R5) or a tree row (R10), touch only undecided changes by default, so spot-check rejections and edits survive. Overwriting earlier decisions requires the decision filter set to include them and an explicit overwrite confirmation whose count matches the changes it will replace.
- R23. Counts show a loading placeholder until the API answers. A filter that matches nothing shows an empty message naming the active filters with a clear-filters action. A failed bulk action reports how many changes were decided and offers a retry.

**Tree**

- R7. During review the tree shows only changed entities and their ancestors, and one switch shows every class.
- R8. Tree rows mark added classes, removed classes as struck-through ghosts in their old place, classes with changed fields, and moved classes at their new parent with "moved from" plus a ghost at the old parent. AI-origin changes carry their own mark. Every mark and decision state (accepted, rejected, edited, undecided) uses a distinct shape with a text label for screen readers, never colour alone.
- R9. Every row shows the number of undecided changes in its subtree that match the current filter, so collapsed ancestors reveal where changes cluster. A subtree means the distinct descendant entities, each counted once even when reachable through several parents; ghosts count only under their old parent.
- R10. A tree row offers accept or reject for all changes in its subtree that match the current filter, after a confirmation that states the count and how many of those classes also sit under another parent.
- R11. The Properties and Individuals tabs get the same review treatment. Anonymous axioms that belong to no named entity appear only in the List view.
- R12. A row whose changes are all decided shows that state, so finished branches recede.

**Detail pane**

- R13. Selecting a changed entity shows its changes inside the usual sections (labels, translations, synonyms, definitions, annotations, relationships). Each changed row shows before and after, language, origin, and accept and reject; unchanged fields stay visible for context.
- R14. Added or changed literal values (labels, translations, synonyms, definitions, annotations) also offer edit, which records "accept with my edit" for the pull request and commits nothing. Structural rows (parents, edges, added or removed entities) and removals offer accept and reject only. Ordinary editing and saving stay off until the reviewer leaves review mode.
- R15. Rejecting an added class also rejects every change that depends on it, after a warning that names the count. Any accept, single or bulk, that includes changes depending on an added class not yet accepted names those classes in its confirmation and accepts them with it; when one was rejected, the confirmation says it reverses that rejection, and cancelling leaves the dependents undecided.
- R16. AI-origin rows offer "Ask AI to revise". The revision replaces the proposal in place as a new proposal the reviewer still decides; an earlier decision on the replaced proposal shows as superseded on it. Every other decision stays current.
- R24. Create pull request includes only proposal versions that carry a current acceptance; a superseded or stale acceptance needs renewed acceptance before its change becomes eligible.

**Graph diff**

- R17. In review mode the graph marks added nodes and edges, removed nodes and edges as ghosts, and classes with changed fields; clicking a node selects it and opens its changes in the detail pane.
- R18. The graph shows lineage to the roots, children, and see-also neighbours by default. A siblings switch adds the focus class's siblings, including new sibling classes from the draft.

**Scale and continuity**

- R19. Review stays responsive on FOLIO-sized ontologies with drafts up to the API's cap. Counts, progress, and bulk actions always cover the whole comparison, not only the rows loaded on screen.
- R20. Decisions persist across sessions and reloads, and returning to a review resumes at the reviewer's last change.

### Key Flows

- F1. Spot-check and bulk-accept a translation draft
  - **Trigger:** An AI run adds Spanish labels to most FOLIO classes and lands as a draft branch.
  - **Steps:** The expert opens review from the intake result and sets the filters to language "es" and origin "AI". The pruned tree shows counts per branch. The expert opens about twenty classes across dense branches, rejects or edits the bad labels inline, and uses accept-all-shown on the rest. Then they choose Create pull request.
  - **Covered by:** R4, R5, R7, R9, R13, R14, R19, R25
- F2. Review new subclasses in context
  - **Trigger:** A draft proposes new subclasses and one re-parented class under Patent Law.
  - **Steps:** The expert selects Patent Law in the pruned tree, sees the added children and the moved class with its ghost, and opens the Graph to judge the new classes beside their siblings. They reject one new class, which also rejects its labels, and accept the rest of the branch from the tree row.
  - **Covered by:** R8, R10, R15, R17, R18
- F3. Ask the AI to revise
  - **Trigger:** An AI-proposed definition reads poorly.
  - **Steps:** The expert chooses "Ask AI to revise" on the row. The revised proposal appears in place, marked as superseding the earlier decision, while every other decision stays current. The expert decides the new proposal.
  - **Covered by:** R16, R24

The wireframe for these flows is the directional sketch page in Sources; the requirements above govern any disagreement.

### Acceptance Examples

- AE1. **Covers R7, R9.** Given a draft that changes three classes under "Area of Law" and none elsewhere, when the expert enters review, then the tree shows "Area of Law" with a count of the matching undecided changes and hides the other root classes until the full-tree switch is on.
- AE2. **Covers R8.** Given a draft that moves "Design Patent Law" from "Industrial Design" to "Patent Law", when the expert expands both parents, then the class appears under "Patent Law" marked "moved from Industrial Design" and as a struck-through ghost under "Industrial Design".
- AE3. **Covers R10, R19.** Given the filter language "es" and 640 matching undecided changes under "Forums and Venues", of which 40 are loaded, when the expert accepts all in that branch, then the confirmation states 640 and all 640 are marked.
- AE4. **Covers R15.** Given an added class with four dependent label and edge changes, when the expert rejects the class, then the warning names four dependent changes and all five end rejected.
- AE8. **Covers R15, R24.** Given the filter language "es" and an undecided added class whose Spanish label matches, when the expert accepts all shown, then the confirmation names the added class, accepts it with the label, and Create pull request succeeds.
- AE5. **Covers R14.** Given an AI-added Spanish label, when the expert edits it and confirms, then the change reads accepted with the edited value, and no commit lands on any branch until Create pull request.
- AE6. **Covers R1, R2.** Given a signed-out visitor on the public FOLIO project, when they open the Graph for "Patent Law", then the lineage graph renders. If the graph service fails, an error with Retry appears instead of an empty canvas.
- AE7. **Covers R16, R24.** Given 500 accepted changes including one AI definition, when an AI revision replaces that definition, then the new proposal shows the earlier acceptance as superseded, the other 499 acceptances stay current, and the pull request omits the definition until the expert accepts the new version.

### Success Criteria

- An expert reviewing a FOLIO-scale translation draft reaches a pull request through the Tree view alone, without opening the List view.
- Production's Graph view renders the lineage graph for FOLIO classes, matching the structure of FOLIO's public Entity Graph.
- On a 50,000-change draft, the review bar's counts and bulk actions match the API's totals exactly.

### Scope Boundaries

- **Deferred for later:**
  - a sampled review queue ("review 50 drawn across branches")
  - two side-by-side trees
  - live presence of several reviewers on one draft
  - graph editing, such as dragging to re-parent
  - a phone-optimised graph
  - per-predicate bulk scope (for example, all see-also edges) beyond the existing filters
- **Not in this work:**
  - changing the compare API's change model (an IRI rename still reads as one removal plus one addition)
  - comparing arbitrary refs outside the draft-review flow
  - retiring the compare list page

### Dependencies / Assumptions

- The compare-review API (ontokit-api PR #89, `docs/api/compare.md` on `claude/compare-review-1204-reviewed`) merges and deploys: compare, decisions, bulk decisions, apply, and draft intake.
- The API gains capabilities it lacks today (verified absent on 2026-12-04):
  - change counts per entity and per subtree, with a subtree counted as distinct descendants (R9);
  - filtering compare results by entity and by subtree, and bulk decisions scoped to a subtree (R10);
  - a revise action for one change that commits the model's new value to the draft head and records it as an AI proposal, so it reads origin "ai" (R16);
  - per-change staleness: a decision goes stale only when its own change, or the added class it depends on, differs from what the reviewer saw, whether the head or the base moved. A revised proposal on the same entity, property, and language carries the earlier decision forward as superseded rather than orphaned, and apply accepts current decisions on unchanged changes (R16, R24). Today every decision goes stale whenever either commit moves, and apply then answers 409.
- Removed-class ghosts and "moved from" need the base side's parent links, which the compare items carry as `parent_removed` and `parent_added` changes.
- Assumption: "siblings" in the owner's request means new classes beside existing ones (new subclasses under a shared parent). They render as added classes in the tree, and the graph's siblings switch shows them.

### Outstanding Questions

**Deferred to Planning**

- Which web branch is the base for this work: `main` (0.3.0), `drain/1120-integration` (which carries PR #94 and the November tree markers), or the build production runs? Find out which branch production was built from.
- Which graph route becomes canonical? Production's web calls `/ontology/graph/{iri}`; the API's `drain/1120-diff-generative` serves `/ontology/classes/graph`; the web's `entity-graph-pr` calls the latter.
- Should subtree roll-up counts be computed by the API or aggregated in the client from per-entity counts? R9 and R19 constrain either way. The API caches only eight comparisons in memory and allows two fresh computations per process, at about 2 s each for 55,000 items, so per-row count requests must not force recomputation.
- Should the November time-window tree markers (`EntityTreeNode` change markers on `drain/1120-integration`) be reused, generalised, or replaced by the compare-driven markers?

### Sources / Research

- Directional sketches and the four picks (Claude Artifact, private to the owner): https://claude.ai/artifact/3xfqmAhfy6tkADUJzC9cMc
- API contract: ontokit-api `docs/api/compare.md` and `ontokit/schemas/compare.py` on `claude/compare-review-1204-reviewed`. These cover 17 change types; translations and synonyms (including `skos:altLabel`) are `label_*` changes carrying a language; and `depends_on` links a change to its `entity_added`.
- Compare page: web PR #94, `app/projects/[id]/compare/page.tsx` and `components/compare/` on `claude/compare-review-1204-reviewed`. Its UX critique is `docs/handoffs/2026-12-04-compare-ux-pass-cloud.md` on `claude/compare-ux-1204`.
- Graph code: `components/graph/OntologyGraph.tsx`, `lib/hooks/useGraphData.ts` (main; the signed-out guard is at line 226), `lib/api/graph.ts` on `entity-graph-pr` and `upstream-queue/entity-graph`. The API route is `ontokit/api/routes/projects.py:711` on ontokit-api `drain/1120-diff-generative`.
- Tree markers: `components/editor/shared/EntityTreeNode.tsx` (`draftIris` badge on main; `CHANGE_MARKERS` on `drain/1120-integration`).
- Visual reference: FOLIO Ontology Explorer's Entity Graph (https://folio.openlegalstandard.org/explore/tree). It uses a top-down layered layout with every ancestor drawn to the roots, solid subclass edges, dashed see-also edges, and one server call per graph.
- Prior plan: `docs/plans/2026-11-20-1545-feat-diff-and-generative-expansion-plan.md` on `drain/1120-integration`. Its U6 tree markers and A5 diff-model limits apply here.
