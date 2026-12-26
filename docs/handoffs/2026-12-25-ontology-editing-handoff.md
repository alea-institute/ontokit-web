# Ontology editing handoff, 2026-12-25

This is the whole handoff. There is no private companion.

## State

Thirty fixes to how the editor reads and saves ontology data each got their own pull request against `dev`. As of `dev` at `7a93bc4`, twenty-five are merged: #223, #225, #226, #228, #229, #230, #233, #234, #236, #238, #239, #240, #242, #246, #248, #251, #252, #254, #255, #263, #268, #272, #275, #276, and #278. #244 is closed, because #231 fixed the same defect. Each body holds its evidence and decisions.

Four remain. Merge them in this order, each with a merge commit.

| Order | Pull request | Fix | Needs |
| --- | --- | --- | --- |
| 1 | #280 | Keep the tree in step with a moved class | none |
| 2 | #283 | Refuse an edit when a prefix has two meanings | none |
| 3 | #285 | Read escaped characters in a prefix address | #283 |
| 4 | #282 | Run entity saves one at a time | none |

A trial of this order on `dev` at `7a93bc4` gave no conflict.

## Constraints

- If an earlier parent was squashed, merge `dev` into the pull request above it and resolve each conflict in favor of that pull request, after you check that no other merged change is lost. Then run the full suite.
- GitHub can report a conflict on a stacked pull request where git finds none. Merge `dev` into that branch, run the full suite, and push. No history rewrite is needed.
- Several of these change the editor page. Rebase nothing: fix forward with a merge.

## Next step

Merge the four above. Then start on the list below.

Not reached, most valuable first:

1. A new property assertion loses the spaces at both ends of its text.
2. Deleting a class from a 20 MB file takes about 2 seconds, and each key typed in its source still takes about 155 ms.
3. Values are not checked against their datatype, so a form accepts `abc` as an integer.
4. The class form's parent picker can still place a class below itself. OWL allows that, but the tree cannot show it.
5. A new entity added to a file with CRLF line ends arrives with LF line ends.
6. Removing a property, or a value that is an address, can leave an axiom annotation behind that describes it.
7. A deleted class's unsaved draft stays in the browser's storage.
8. A form still shows the mixed values of two entities when a prefix has two meanings. #283 blocks the save, not the display.
