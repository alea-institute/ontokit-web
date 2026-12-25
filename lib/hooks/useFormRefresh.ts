import { useEffect, useRef, type RefObject } from "react";
import { mergeForm } from "@/lib/editor/mergeForm";

interface UseFormRefreshOptions<D, F extends object> {
  /** The entity as last loaded. */
  detail: D | null;
  isEditing: boolean;
  /**
   * The form as last loaded, which the author's edits build on. A panel that
   * restores a draft sets this to the draft's own base.
   */
  loadedRef: RefObject<object | null>;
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
export function useFormRefresh<D, F extends object>({ detail, isEditing, loadedRef, ...rest }: UseFormRefreshOptions<D, F>) {
  const latest = useRef(rest);

  // Runs before the effect below, which needs this render's fields.
  useEffect(() => { latest.current = rest; });
  useEffect(() => {
    if (!isEditing) {
      loadedRef.current = null;
      return;
    }
    if (!detail) return;
    const { form, toForm, apply } = latest.current;
    const previous = loadedRef.current as F | null;
    const next = toForm(detail);
    loadedRef.current = next;
    if (!previous) return;

    const changes = mergeForm(previous, form, next);
    if (Object.keys(changes).length > 0) apply(changes);
  }, [detail, isEditing, loadedRef]);
}
