# Ontology editing, round two, 2026-12-26

This is the whole handoff. There is no private companion. It follows `2026-12-25-ontology-editing-handoff.md` and covers the eight points that file lists as not reached.

## State

Eight pull requests are open against `dev` at `7a93bc4`. Each body holds its evidence and decisions. Merge in this order, each with a merge commit.

| Order | Pull request | Fix | Needs |
| --- | --- | --- | --- |
| 1 | #298 | Keep the spaces around a new value | #296 |
| 2 | #300 | Warn when a value does not fit its datatype | #298 |
| 3 | #301 | Read each name by the declaration above it | #283, #285 |
| 4 | #302 | Drop the axiom annotation of a removed value | none |
| 5 | #304 | Stop offering a class's own subclasses as its parent | none |
| 6 | #305 | Give a new entity the line ends of its file | none |
| 7 | #306 | Drop the unsaved edit of a deleted class | #297 |
| 8 | #307 | Delete a class from a large file faster | none |

A trial of this order, with #296, #283, #285, #297, and #280 merged too, gave no conflict. The full suite passed on the result: 7,681 tests, 0 failed.

## Constraints

- Merge a parent with a merge commit. A squash makes git report a conflict in the pull request above it.
- Forms warn about a value that does not fit its datatype, and save it as typed. Keep it that way.
- A file that gives one prefix two meanings can be read since #301, but #283 still refuses to save it. The writers need one meaning for each name.

## Next step

Merge the table above. Then choose from this list, most valuable first:

1. The dialog that finds a parent for orphans can still offer a class's own subclass. It uses the same picker without a class to check against.
2. Each key typed in the source of a 20 MB file takes about 155 ms.
3. The forms cannot save a file that gives a prefix two meanings.
4. Hover text in the source editor uses the last declaration of a prefix.
5. An axiom annotation stays when it shares a line with another statement, or describes an unnamed value.
