# Ontology editing handoff, 2026-12-25

This is the whole handoff. There is no private companion.

## State

Thirty fixes to how the editor reads and saves ontology data wait for review, each in its own pull request against `dev`. None is merged. Each body holds its evidence and decisions.

Merge in this order. **Merge commit** marks a pull request that others build on: merge it with a merge commit, because a squash makes the ones above it conflict. Squash the rest. A trial of this order and these methods on `dev` at `4c743c3` gave no conflict.

| Order | Pull request | Fix | Needs | Method |
| --- | --- | --- | --- | --- |
| 1 | #223 | Change only what a form save changes | none | Merge commit |
| 2 | #225 | Read \b and \f in Turtle strings | none | Squash |
| 3 | #226 | Save entities that carry private language tags | none | Squash |
| 4 | #228 | Name added entities the way the ontology numbers them | none | Squash |
| 5 | #229 | Save text that only starts like a web address | none | Squash |
| 6 | #230 | Check the IRI before adding an entity | none | Merge commit |
| 7 | #233 | Read and edit every statement about an entity | #223 | Merge commit |
| 8 | #234 | Add no type the author did not write | #233 | Squash |
| 9 | #239 | Remove a blank node or empty value the author takes off | #223 | Squash |
| 10 | #236 | Open the entity whose problem marker was clicked | none | Squash |
| 11 | #238 | Keep an added entity as unsaved work | #230 | Merge commit |
| 12 | #240 | Index the source once typing pauses | none | Squash |
| 13 | #242 | Keep the line ends of lines the author did not edit | none | Squash |
| 14 | #244 | Let the author choose a new annotation's language | none | Squash |
| 15 | #246 | Resolve a prefix declared relative to the base | #230 | Merge commit |
| 16 | #248 | Read directives in any legal layout | #233, #246 | Merge commit |
| 17 | #283 | Refuse an edit when a prefix has two meanings | #248 | Merge commit |
| 18 | #285 | Read escaped characters in a prefix address | #283 | Squash |
| 19 | #251 | Bring back an unsaved property or individual edit | none | Merge commit |
| 20 | #252 | Keep later changes by others when a draft comes back | #251 | Merge commit |
| 21 | #254 | Merge an open form with others' changes entry by entry | #252 | Squash |
| 22 | #255 | Move a class from the parent whose row was dragged | none | Squash |
| 23 | #263 | Read an empty list as rdf:nil | none | Squash |
| 24 | #268 | Write a new entity with the prefixes its file declares | #238 | Merge commit |
| 25 | #272 | Save an entity that a suggester adds | #268 | Merge commit |
| 26 | #275 | Save the open form before submitting | none | Squash |
| 27 | #276 | Refuse to move a class below its own subclass | none | Squash |
| 28 | #280 | Keep the tree in step with a moved class | none | Squash |
| 29 | #278 | Drop a dragged class on the row under the pointer | none | Squash |
| 30 | #282 | Run entity saves one at a time | #223, #272 | Squash |

All thirty merged together pass 7,543 tests, with 0 lint errors and 0 type errors.

## Constraints

- If an earlier parent was squashed, merge `dev` into the pull request above it and resolve each conflict in favor of that pull request, after you check that no other merged change is lost. Then run the full suite.
- #223 adds the `n3` parser as a development dependency. Tests in the pull requests above it need it.
- Several of these change the editor page. Rebase nothing: fix forward with a merge.

## Next step

Review #223 first. It changes how every form saves, and seven others need it.

Not reached, most valuable first:

1. A property assertion saves when the author leaves the value box, before they can choose a language. It also trims the text. The file belonged to other open work.
2. Deleting a class from a 20 MB file takes about 2 seconds, and opening the file in the source editor still leaves about 155 ms for each key.
3. Values are not checked against their datatype, so a form accepts `abc` as an integer.
4. The class form's parent picker can still place a class below itself. OWL allows that, but the tree cannot show it.
5. A new entity added to a file with CRLF line ends arrives with LF line ends.
6. Removing a property, or a value that is an address, can leave an axiom annotation behind that describes it.
7. A deleted class's unsaved draft stays in the browser's storage.
8. A form still shows the mixed values of two entities when a prefix has two meanings. #283 blocks the save, not the display.
