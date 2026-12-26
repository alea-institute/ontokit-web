import { useEffect, useRef, type RefObject } from "react";
import { commonBase, mergeForm } from "@/lib/editor/mergeForm";

interface UseFormRefreshOptions<D, F extends object> {
  /** The entity as last loaded. */
  detail: D | null;
  isEditing: boolean;
  /** Whether a save is under way. Its entity can load again before the save ends. */
  isSaving?: boolean;
  /**
   * The form as last loaded, which the author's edits build on. A panel that
   * restores a draft sets this to the draft's own base.
   */
  loadedRef: RefObject<object | null>;
  /** The form as last saved, until its entity loads again. */
  savedRef: RefObject<object | null>;
  /** The form's fields as they stand now. */
  form: F;
  toForm: (detail: D) => F;
  /** Set the given fields. The author's own edits stay in them. */
  apply: (fields: Partial<F>) => void;
}

/**
 * Bring an open form up to date when its entity changes elsewhere: a drag in
 * the tree, an edit in the source, or another person's change. Every save
 * writes the whole form, so a field left stale would undo that change.
 * Entries the author has changed keep the author's value.
 */
export function useFormRefresh<D, F extends object>({ detail, isEditing, isSaving = false, loadedRef, savedRef, ...rest }: UseFormRefreshOptions<D, F>) {
  const latest = useRef(rest);
  // Whether a reload confirmed the previous save while the next one ran.
  const confirmedRef = useRef(false);

  // Runs before the effect below, which needs this render's fields.
  useEffect(() => { latest.current = rest; });
  useEffect(() => {
    if (!isEditing) {
      loadedRef.current = null;
      savedRef.current = null;
      confirmedRef.current = false;
      return;
    }
    if (!detail) return;
    const { form, toForm, apply } = latest.current;
    // Until the save ends, nothing tells it apart from someone else's change.
    if (isSaving) {
      // But a reload that only confirms the save before this one is no news. Held back, it would undo this one.
      const saved = savedRef.current as F | null;
      const next = toForm(detail);
      if (saved && loadedRef.current && Object.keys(mergeForm(saved, saved, next)).length === 0) {
        loadedRef.current = next;
        savedRef.current = null;
        confirmedRef.current = true;
      }
      return;
    }
    const previous = loadedRef.current as F | null;
    const next = toForm(detail);
    loadedRef.current = next;
    if (!previous) return;

    const base = commonBase(previous, savedRef.current, next) as F;
    const changes = mergeForm(base, form, next);
    const hasSave = base === savedRef.current;
    if (hasSave) savedRef.current = null;
    // After a save, a waiting draft must move to the new base even if nothing in it changes.
    if (hasSave || confirmedRef.current || Object.keys(changes).length > 0) apply(changes);
    confirmedRef.current = false;
  }, [detail, isEditing, isSaving, loadedRef, savedRef]);
}
