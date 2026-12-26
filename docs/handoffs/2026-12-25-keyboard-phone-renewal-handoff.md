# Keyboard, phone, and session renewal handoff, 2026-12-25

This is the whole handoff. There is no private companion.

## State

Twenty-eight pull requests came out of a walk through the whole app: at desktop and phone widths, by keyboard alone, and with failing, slow, and empty responses. The API was simulated.

Merged into `dev`: #220, #221, #222, #224, #227, #231, #232, #235, #237, #250, #253, #256, #264, #267, #270, #274, and #277.

Open, each with its evidence, decisions, and interface text in its body:

| Pull request | Fix | Merge after |
| --- | --- | --- |
| #279 | Keep unsaved settings when the session renews | – |
| #284 | Fit the review queue's filter on phones | – |
| #286 | Name the close buttons in both search boxes | – |
| #287 | Tell screen readers which option is chosen | – |
| #289 | Fit project settings to a phone | – |
| #290 | Stop showing defaults as saved values | #279 |
| #291 | Give keyboard focus back to a button after it saves | – |
| #292 | Leave space between buttons in dialogs and on Translation Coverage | – |
| #293 | Keep repository results in step with the search. It replaces #281 | – |
| #294 | Keep history and suggestion diffs on screen when the session renews | – |
| #299 | Load the class tree once in the viewer | – |

The open ones merge together on `dev` without a conflict. The merged set passes the full test suite, the type check, lint, and the browser layout suite.

## Constraints

- **Session renewal.** A screen that reloads when the token changes keeps its content until an answer arrives, and drops it when access is refused. Compare what was asked for with what is on screen, as `CommitDetailView` does. The parent gives the component a new key for each person.
- **Layout.** `npm run test:ui:layout` measures real layout at phone and desktop widths. It needs no API. A cold dev server can redraw a page during a test, so measure inside `expect.poll`. Add a `ui-tests/layout-*.spec.ts` file for each new defect.
- **Real services.** No fix was tried against the real API, or in Safari.
- **Language tags.** Before #253, typing "german" could save that word as a language tag. Existing ontologies may still hold such tags. Nothing here repairs them.

## Next step

Merge #279, then #290. Merge #293 and close #281. The rest can merge in any order.

Not reached, most valuable first:

1. The Health panel clears its results when the session renews. It shares that state with the live-update connection, which was out of bounds.
2. About thirty links wrap a button, so the keyboard stops twice on each.
3. Three places still use the browser's own confirm box: project settings, branch deletion, and comment deletion.
4. Remote sync and the translation filters use dropdowns for a few choices. The design rules prefer buttons.
5. In dark mode, the notification badge and the primary button have low text contrast: about 2.1 and 2.8 to 1.
6. The relationship search box is narrow at 780 px.
