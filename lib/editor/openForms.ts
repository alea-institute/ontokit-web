import { useEffect, useRef } from "react";
import { useDraftStore } from "@/lib/stores/draftStore";

/** One entry for each entity form on screen: saves its waiting edit, and says whether any is left. */
const openForms = new Set<() => Promise<boolean>>();

/** Forms store an edit when its field loses the focus, which a reload or a closing tab does not cause. */
let typedIn: EventTarget | null = null;
const noteTyping = (event: Event) => { typedIn = event.target; };
const leaveField = () => {
  const field = document.activeElement;
  if (field instanceof HTMLElement && field === typedIn) field.blur();
};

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
    window.addEventListener("input", noteTyping);
    window.addEventListener("pagehide", leaveField);
    return () => {
      openForms.delete(save);
      if (openForms.size > 0) return;
      window.removeEventListener("input", noteTyping);
      window.removeEventListener("pagehide", leaveField);
    };
  }, []);
}

/** Save the edits still waiting in open forms. False if one could not be saved. */
export async function saveOpenForms(): Promise<boolean> {
  return (await Promise.all([...openForms].map((save) => save()))).every(Boolean);
}
