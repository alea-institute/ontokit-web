# Ontology editing handoff, 2026-12-25

This is the whole handoff. There is no private companion.

## State

Thirty fixes to how the editor reads and saves ontology data each got their own pull request against `dev`. As of this handoff, fourteen are merged: #223, #225, #226, #228, #229, #230, #233, #234, #236, #238, #239, #240, #242, and #246. Fifteen are open, and merging is under way. #244 is closed, because #231 fixed the same defect. Each body holds its evidence and decisions.

Merge in this order. **Merge commit** marks a pull request that others build on: merge it with a merge commit, because a squash makes the ones above it conflict. Squash the rest. A trial of this order and these methods on `dev` at `0c6f703` gave no conflict.

| Order | Pull request | Fix | Needs | Method |
| --- | --- | --- | --- | --- |
| 1 | #248 | Read directives in any legal layout | none | Merge commit |
| 2 | #283 | Refuse an edit when a prefix has two meanings | #248 | Merge commit |
| 3 | #285 | Read escaped characters in a prefix address | #283 | Squash |
| 4 | #251 | Bring back an unsaved property or individual edit | none | Merge commit |
| 5 | #252 | Keep later changes by others when a draft comes back | #251 | Merge commit |
| 6 | #254 | Merge an open form with others' changes entry by entry | #252 | Squash |
| 7 | #255 | Move a class from the parent whose row was dragged | none | Squash |
| 8 | #263 | Read an empty list as rdf:nil | none | Squash |
| 9 | #268 | Write a new entity with the prefixes its file declares | none | Merge commit |
| 10 | #272 | Save an entity that a suggester adds | #268 | Merge commit |
| 11 | #275 | Save the open form before submitting | none | Squash |
| 12 | #276 | Refuse to move a class below its own subclass | none | Squash |
| 13 | #280 | Keep the tree in step with a moved class | none | Squash |
| 14 | #278 | Drop a dragged class on the row under the pointer | none | Squash |
| 15 | #282 | Run entity saves one at a time | #272 | Squash |

All fifteen merged together pass 7,600 tests, with 0 lint errors and 0 type errors.

## Constraints

- If an earlier parent was squashed, merge `dev` into the pull request above it and resolve each conflict in favor of that pull request, after you check that no other merged change is lost. Then run the full suite.
- GitHub can report a conflict on a stacked pull request where git finds none. Merge `dev` into that branch, run the full suite, and push. No history rewrite is needed.
- Several of these change the editor page. Rebase nothing: fix forward with a merge.

## Next step

Merge #248, #251, and #268 next. Six others build on them.

Not reached, most valuable first:

1. A new property assertion loses the spaces at both ends of its text.
2. Deleting a class from a 20 MB file takes about 2 seconds, and each key typed in its source still takes about 155 ms.
3. Values are not checked against their datatype, so a form accepts `abc` as an integer.
4. The class form's parent picker can still place a class below itself. OWL allows that, but the tree cannot show it.
5. A new entity added to a file with CRLF line ends arrives with LF line ends.
6. Removing a property, or a value that is an address, can leave an axiom annotation behind that describes it.
7. A deleted class's unsaved draft stays in the browser's storage.
8. A form still shows the mixed values of two entities when a prefix has two meanings. #283 blocks the save, not the display.
