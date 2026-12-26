import type { AnyDraftEntry } from "@/lib/stores/draftStore";
import { getLocalName } from "@/lib/utils";

/** Tells an author who has left a form that its save failed. The form is no longer there to show it. */
export function unsavedNotice(draft: AnyDraftEntry, iri: string, reason: string): string {
  const name = draft.labels.find(({ value }) => value.trim())?.value ?? getLocalName(iri);
  const short = name.length > 80 ? `${name.slice(0, 80)}…` : name;
  return `Your edit to "${short}" was not saved. It is kept, so open it to try again. Reason: ${reason}`;
}
