import { create } from "zustand";
import type { SourceDraft } from "@/components/editor/OntologySourceEditor";

interface SourceDraftState {
  /** Unsaved source text, by account, project, branch, and file. */
  drafts: Map<string, SourceDraft>;
  setDrafts: (update: (current: Map<string, SourceDraft>) => Map<string, SourceDraft>) => void;
}

/**
 * Unsaved source text outlives the editor page, so that a visit to another page
 * does not discard it. It stays in memory, since a large file does not fit in the
 * browser's storage. The browser asks before a reload or a close drops it.
 */
export const useSourceDraftStore = create<SourceDraftState>()((set) => ({
  drafts: new Map(),
  // An update that changes nothing must not render the page in the middle of a save.
  setDrafts: (update) => set((state) => {
    const drafts = update(state.drafts);
    return drafts === state.drafts ? state : { drafts };
  }),
}));

const askFirst = (event: BeforeUnloadEvent) => event.preventDefault();

if (typeof window !== "undefined") {
  useSourceDraftStore.subscribe(({ drafts }) => {
    if (drafts.size > 0) window.addEventListener("beforeunload", askFirst);
    else window.removeEventListener("beforeunload", askFirst);
  });
}
