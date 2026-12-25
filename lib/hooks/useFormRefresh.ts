import { useEffect, useRef, type RefObject } from "react";

/**
 * A field's meaning, without the parts that never reach a save: blank rows,
 * groups left empty by them, and display labels that resolve later.
 */
function comparable(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(comparable).filter((item) => !isBlank(item));
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value)
    .filter(([key]) => key !== "label" && key !== "property_label")
    .map(([key, item]) => [key, comparable(item)]));
}

function isBlank(item: unknown): boolean {
  if (item === null || typeof item !== "object") return false;
  const { value, values, targets } = item as { value?: unknown; values?: unknown; targets?: unknown };
  return (typeof value === "string" && !value.trim())
    || (Array.isArray(values) && values.length === 0)
    || (Array.isArray(targets) && targets.length === 0);
}

const same = (a: unknown, b: unknown) => JSON.stringify(comparable(a)) === JSON.stringify(comparable(b));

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
  /** Set the given fields. Called only with fields the author has not changed. */
  apply: (fields: Partial<F>) => void;
}

/**
 * Bring an open form up to date when its entity changes elsewhere: a drag in
 * the tree, an edit in the source, or another person's change. Every save
 * writes the whole form, so a field left stale would undo that change.
 * Fields the author has changed keep the author's value.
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

    const changes: Partial<F> = {};
    for (const key of Object.keys(next) as (keyof F)[]) {
      if (!same(previous[key], next[key]) && same(form[key], previous[key])) changes[key] = next[key];
    }
    if (Object.keys(changes).length > 0) apply(changes);
  }, [detail, isEditing, loadedRef]);
}
