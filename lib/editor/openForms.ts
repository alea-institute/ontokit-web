import { useEffect, useRef } from "react";
import { useDraftStore } from "@/lib/stores/draftStore";

/** One entry for each entity form on screen: saves its waiting edit, and says whether any is left. */
const openForms = new Set<() => Promise<boolean>>();

/** Lets `saveOpenForms` reach a form that auto-saves only when the author leaves it. */
export function useOpenForm(flush: () => Promise<boolean>, draftKey: string | null) {
  const latest = useRef({ flush, draftKey });
  useEffect(() => { latest.current = { flush, draftKey }; });
  useEffect(() => {
    const save = async () => {
      const { flush, draftKey } = latest.current;
      if (!draftKey || !useDraftStore.getState().hasDraft(draftKey)) return true;
      await flush();
      return !useDraftStore.getState().hasDraft(draftKey);
    };
    openForms.add(save);
    return () => { openForms.delete(save); };
  }, []);
}

/** Save the edits still waiting in open forms. False if one could not be saved. */
export async function saveOpenForms(): Promise<boolean> {
  return (await Promise.all([...openForms].map((save) => save()))).every(Boolean);
}
