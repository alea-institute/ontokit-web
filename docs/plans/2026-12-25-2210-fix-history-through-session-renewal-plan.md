# Keep history and suggestion diffs through a session renewal

**Status:** Implemented with this plan.

## Problem

The session renews itself while a page is open. Two screens answer that by starting over:

- **Revision History** in the editor turns into a spinner. If the reload fails, an error replaces a list that was still right.
- **The Files tab** in the suggestion review queue does the same with an open diff.

Both lose the reader's scroll position.

## Approach

`PropertyTree`, `IndividualList`, and `CommitDetailView` already solve this. Follow them:

1. Remember what is on screen: the project, plus the suggestion and its pull request.
2. When the same content is asked for again, load behind it. Replace it only with an answer.
3. Take it away when the server refuses access (`isAccessRefused`).
4. Drop an answer that arrives after a newer request.

A different person starts over. The editor page and the review page already give these components a new key for each person.

## Tests

- `RevisionHistoryPanel.test.tsx`: renewal, failed reload, refused reload, and a change of project with a late answer.
- `suggestion-review.integration.test.tsx`: renewal, failed reload, and refused reload of an open diff.

## Out of scope

The Health panel also starts over on renewal. It clears its state on purpose when credentials change, and it shares that state with the live-update connection.
