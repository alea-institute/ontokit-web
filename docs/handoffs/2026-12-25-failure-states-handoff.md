# Failure states handoff, 2026-12-25

This is the whole handoff. There is no private companion.

## State

Eighteen fixes wait for review, each in its own pull request against `dev`. None is merged. Each body holds its evidence, new interface strings, and decisions. All eighteen merge together, and with the other pull requests that were open when they were tested, except #2, #45, and #117, which already conflict with `dev`. The merged set passes the full test suite.

Ready for the coming server responses, on the old and the new server:

| Pull request | Fix | Merge after |
| --- | --- | --- |
| #190 | Treat an already deleted branch as deleted | – |
| #191 | Show a failed quality check as a failure | – |
| #192 | Explain a refused merge or reopen, with a next step | – |
| #193 | Refresh the review queue when a suggestion was already decided | #166 |
| #194 | Stop polling a failed normalization and show why | #170 |
| #195 | Show a stopped GitHub sync, its reason, and a retry | #170 |
| #196 | Explain a refused resume, with a next step | #185 |

Other hidden failures, keyboard use, and phone layout:

| Pull request | Fix | Merge after |
| --- | --- | --- |
| #197 | Show embedding failures and keep an unsaved provider | #170 |
| #198 | Retry a failed suggestions list | – |
| #199 | Say when settings did not load | #170 |
| #203 | Name the editor toolbar's buttons on phones | #185 |
| #204 | Say when a lint issue could not be dismissed | #191 |
| #205 | Stop waiting for a check that never reports back | #191 |
| #206 | Fit the Health and History panels to a phone | #185 |
| #207 | Retry failed property and individual lists | – |
| #208 | Make the branch menu work from the keyboard | – |
| #209 | Stop reporting a failed search as "no results" | #186 |
| #210 | Name the settings controls that had no name | #170 |

## Constraints

- The server's code was out of reach. The response shapes come from the written brief, not from the server's pull requests. Check `sync_status`, `sync_error`, and the job `error` field against the server before release.
- Nothing here builds on #171 or #175. #202 replaces #171, and #201 replaces #175; both newer pull requests merge cleanly with this set.
- `components/projects/LoadFailure.tsx` (#199) and `components/editor/shared/SearchFailure.tsx` (#209) are the shared failure notices. Reuse them.

## Next step

Merge #190, #191, #192, #198, #207, and #208 first; they depend on nothing.

Not reached, most valuable first:

1. Account settings replaces the page with a spinner when a session refresh reloads it.
2. On a phone, project settings scrolls sideways by 12 px because of the "Add" preference button. The normalization buttons and join-request rows are also cramped.
3. The Health panel's tabs lack tab semantics.
4. On a phone, the "Files Changed" tab of a pull request runs past its card. #202 changes the same page, so start from it.
5. The branch menu has no arrow-key movement.
