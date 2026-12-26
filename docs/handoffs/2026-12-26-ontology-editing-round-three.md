# Ontology editing, round three, 2026-12-26

This is the whole handoff. There is no private companion. It follows `2026-12-26-ontology-editing-round-two.md`, whose pull requests are all merged. This round drove the built pages in a browser against a synthetic API.

## State

Fifteen pull requests are open against `dev`. Each body holds its evidence and decisions. Use merge commits.

| Order | Pull request | Fix | Needs |
| --- | --- | --- | --- |
| 1 | #330 | Save a change of language | none |
| 2 | #319 | Keep every key typed quickly in the source editor | none |
| 3 | #322 | Leave line separators inside literals alone | none |
| 4 | #324 | Keep another author's change when a class form saves | then #333 |
| 5 | #321 | Keep the drafts that another tab stored | then #332 |
| 6 | #326 | Keep unsaved source text when the author leaves the page | none |
| 7 | #327 | Store the text being typed when the page closes | none |
| 8 | #325 | Say so when an edit fails to save after its form closes | none |
| 9 | #336 | Recognise a save whose answer was lost | none |
| 10 | #331 | Let the author save an edit that came back after a reload | none |
| 11 | #320 | Keep the class form open while it refreshes | none |
| 12 | #323 | Keep the line breaks and the focus in text fields | none |
| 13 | #328 | Show right-to-left text in its own direction | #323 |
| 14 | #334 | Return the focus when the parent picker closes | none |
| 15 | #329 | Stop offering a subclass of the class being moved | or #337 in its place |

#326 needs its second commit once #333 is merged: without it, four tests fail together that pass apart.

Two pull requests from a review of this round finish what #321 and #324 start. #332 stores drafts again after a failed write, a case #321 breaks. #333 keeps one copy of a text extended during its save. Merge each right after its parent. A third, #337, contains #329 and asks the server about fewer classes. Merge it in #329's place.

A trial with all 17 on `dev` at `be72e26` gave no conflict. The full suite passed on the result: 7,852 tests, 0 failed. That trial held #329, not #337, which also merges without conflict.

## Constraints

- A form stores a draft when a field loses the focus. A control that changes a value and saves in one step relies on `useSettledDraft` to store what the form then shows.
- Unsaved source text lives in memory, because a 20 MB file does not fit in browser storage. A reload asks first.
- A save counts as done after a lost answer only when the branch holds exactly the text that was sent.
- `next dev` stalls a second tab of the same browser. Test two tabs against a production build.

## Next step

Merge the table above. Then choose from this list, most valuable first:

1. Check these fixes against the real API. This round used a synthetic one.
2. Give the annotation property list arrow keys and Enter. Today it needs one Tab for each of about 50 properties.
3. Return the focus after a value or a parent is removed. It drops to the page.
4. Do not call a form "Draft saved" when the author only passed through a field. No commit results.
5. The conflict banner says **Load latest** discards the draft. Drafts of forms in fact stay.
6. A save message holds the whole label, however long. The commit dialog stops at 500 characters.
7. A new annotation still in its entry row is lost if the page closes.
8. The forms cannot save a file that gives a prefix two meanings, and hover text uses its last declaration.
9. An axiom annotation stays when it shares a line with another statement, or describes an unnamed value.
