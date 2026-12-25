# Screens drain handoff, 2026-12-25

This is the whole handoff. There is no private companion.

## State

Fourteen fixes to screens outside the ontology forms wait for review, each in its own pull request against `dev`. None is merged. Each body holds its evidence and decisions.

| Pull request | Fix |
| --- | --- |
| #162 | Clear a project description |
| #163 | Drop the credit-settings error once settings load |
| #164 | Keep the linked class when review mode loads late |
| #165 | Show the server's words, not a JSON body |
| #166 | Keep the review queue when an action fails |
| #169 | Name the member menu and confirm a removal |
| #170 | Keep save results in view on project settings |
| #171 | Say when part of a pull request fails |
| #175 | Keep the open class after a session refresh |
| #180 | Submit the source branch the create dialog shows |
| #181 | Retry a failed pull request list |
| #182 | Show a sent join request as sent |
| #183 | Give phones the main navigation |
| #184 | Fix the dashboard header on a phone |

## Constraints

- #162, #165, #169 and #170 edit the project settings page in separate places. #182 and #184 share the dashboard page. Trial merges are clean.
- Error text reads best once #165 is in; the other fixes show whatever text the client gives them.
- `ApiError.message` is readable text after #165. Code that parses the body must read `rawBody`.

## Next step

Review and merge, starting with #165, #164 and #175.

Not reached, most valuable first:

1. My Suggestions offers no retry after a failed load.
2. Account settings replaces the page with a spinner when a session refresh reloads it.
3. On a phone, a join request's buttons crowd the requester's email on project settings.
4. The Add Member role menu has no name for screen readers, and its error is not announced.
5. After a description is cleared, the API leaves an empty `dc:description` in the ontology file.
