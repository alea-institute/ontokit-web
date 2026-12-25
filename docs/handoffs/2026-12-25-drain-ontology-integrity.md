---
written_at: "2026-12-25"
base: "4bed64b6 (dev)"
lane: "cloud drain"
---
# Handoff: ontology data integrity (2026-12-25)

## Where it stands

- **Scope:** Turtle parsing, the class, property, and individual forms, tree moves, and the diff views. Every fix has a test that fails on `dev`.
- **Open for review:** the pull requests below, all against `dev`. None is merged; nothing is deployed.
- **Evidence:** each pull request records lint, type-check, and the full Vitest suite on its exact head. A pull request marked pending waits for its full suite to finish.

## Pull requests, in suggested merge order

| PR | Fix | Depends on |
| --- | --- | --- |
| pending: `claude/drain-1224-branch-switch-form` | Property and individual forms no longer carry one branch's values into another | none |
| 161 | Changed lines whose text starts with `--` or `++` are marked | none |
| 160 | Hover, Ctrl+Click, and the lint index share one prefix reader | none |
| 167 | Form saves carry every triple the form does not hold | none |
| pending: `claude/drain-1224-typed-annotations` | Typed annotation values are shown and edited | 167 |
| pending: `claude/drain-1224-class-terms` | Class saves keep datatypes, links, and untagged text | pending: `claude/drain-1224-typed-annotations` |
| 173 | Escaped names, nested strings, and any-scheme IRIs are read whole | 160, 167 |
| pending: `claude/drain-1224-stale-form` | An open form keeps changes made elsewhere | none |
| pending: `claude/drain-1224-undo-parents` | Undoing a class move restores every parent | none |
| pending: `claude/drain-1224-suggest-again` | A second suggestion on a class keeps the first | pending: `claude/drain-1224-undo-parents` |
| 168 | Clearing the last value deletes the annotation | none |
| pending: `claude/drain-1224-proposal-draft` | A failed anonymous proposal keeps its draft | none |
| pending: `claude/drain-1224-snippet-names` | New entities are written as valid Turtle | none |

## Constraints

- **Stacks:** a dependent pull request contains its parents' commits, added by merge. Merge the parents first and its diff shrinks. No branch needs a rebase.
- **Every form save rewrites the whole entity.** The writers now carry forward what a form does not hold (`lib/ontology/carriedTriples.ts`). A new form field needs an entry there, or its removal will not stick.
- **The class endpoint reports a value and a language only.** `turtleClassUpdater.ts` matches values back to the source to recover datatypes, links, and untagged text. An optional `datatype` on each annotation value, and a mark for links, would remove that guesswork.

## Found and not fixed

- **Split subjects:** an entity described in two separate blocks is read and saved through its first block only.
- **Blank-node assertions on individuals:** deleting one in the form has no lasting effect. Existing tests require an omitted one to survive the save.
- **Typed values are not validated:** the forms accept `"tomorrow"` as an `xsd:date`.
- **Relative IRIs:** the reader joins `@base` and `<Foo>` as text, which differs from RFC 3986 for some bases. Existing tests pin this, and changing it changes entity identity.
- **Restored drafts:** a draft reopened days later can still overwrite what others changed since, without a warning. Fixing it needs a design: store the revision a draft started from, then warn or merge.
- **Annotations merge as one field:** an open form that holds an annotation edit does not take in someone else's change to a different annotation.

## Next step

Review and merge in the order above. Then try one suggestion session against a live API: rename a class, open another, return, and check that the new name shows. There is no private companion to this handoff; everything needed to resume is in this file and the pull requests.
