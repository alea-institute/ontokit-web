import { useCallback, useEffect, useRef } from "react";
import { useDraftStore, type AnyDraftEntry } from "@/lib/stores/draftStore";

const content = (entry: AnyDraftEntry) => JSON.stringify({ ...entry, updatedAt: 0 });

/**
 * Stores a form's draft. A control that changes a value and saves in one step,
 * such as the language picker, saves before the form has rendered the change.
 * So this looks once more after the next render, unless the draft has been
 * saved, discarded, or replaced by then.
 */
export function useSettledDraft() {
  const { setDraft, getDraft } = useDraftStore();
  const lastRef = useRef<{ key: string; entry: AnyDraftEntry; build: () => AnyDraftEntry | null } | null>(null);

  useEffect(() => {
    const last = lastRef.current;
    if (!last) return;
    lastRef.current = null;
    // The form's own effects run after this one and record what it now shows.
    queueMicrotask(() => {
      if (getDraft(last.key) !== last.entry) return;
      const rendered = last.build();
      if (rendered && content(rendered) !== content(last.entry)) setDraft(last.key, rendered);
    });
  });

  /** `build` reads the form as it is when called, and returns null once the form shows something else. */
  return useCallback((key: string, build: () => AnyDraftEntry | null) => {
    const entry = build();
    if (!entry) return false;
    setDraft(key, entry);
    lastRef.current = { key, entry, build };
    return true;
  }, [setDraft]);
}
