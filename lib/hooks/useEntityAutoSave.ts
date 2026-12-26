/**
 * Generic auto-save hook for properties and individuals.
 *
 * Uses the same draft and completion ownership rules as class auto-save.
 */

import { useState, useRef, useCallback, useEffect } from "react";
import { useDraftStore, draftKey, type AnyDraftEntry } from "@/lib/stores/draftStore";
import { useSettledDraft } from "@/lib/hooks/useSettledDraft";
import { useEditorModeStore } from "@/lib/stores/editorModeStore";
import type { SaveOrigin } from "@/lib/editor/autoSave";
import { useOpenForm } from "@/lib/editor/openForms";
import { unsavedNotice } from "@/lib/editor/unsavedNotice";

export type SaveStatus = "idle" | "draft" | "saving" | "saved" | "error";

interface UseEntityAutoSaveOptions {
  projectId: string;
  branch: string;
  entityIri: string | null;
  canEdit: boolean;
  onFlush?: (iri: string) => Promise<void>;
  onError?: (msg: string) => void;
  /** Announces the first successful navigate-away auto-save for this browser profile. */
  onFirstAutoSave?: () => void;
  /** Build a draft entry from the current edit state */
  buildDraftEntry: () => AnyDraftEntry | null;
  /** The form that `onFlush` writes, and where to keep it once it is saved. */
  currentForm?: object;
  savedFormRef?: React.RefObject<object | null>;
  /** Validate before saving — return error message or null */
  validate?: () => string | null;
}

export interface UseEntityAutoSaveReturn {
  saveStatus: SaveStatus;
  /** True from the start of a save to its end, also while the author edits on. */
  isSaving: boolean;
  saveError: string | null;
  validationError: string | null;
  triggerSave: () => void;
  flushToGit: (origin?: SaveOrigin) => Promise<boolean>;
  discardDraft: () => void;
  restoredDraft: AnyDraftEntry | null;
  clearRestoredDraft: () => void;
}

export function useEntityAutoSave({
  projectId,
  branch,
  entityIri,
  canEdit,
  onFlush,
  onError,
  onFirstAutoSave,
  buildDraftEntry,
  currentForm,
  savedFormRef,
  validate,
}: UseEntityAutoSaveOptions): UseEntityAutoSaveReturn {
  const storeDraft = useSettledDraft();
  const { clearDraft, getDraft, ownerId } = useDraftStore();
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;
  const onFirstAutoSaveRef = useRef(onFirstAutoSave);
  onFirstAutoSaveRef.current = onFirstAutoSave;
  const onFlushRef = useRef(onFlush);
  onFlushRef.current = onFlush;
  const buildDraftEntryRef = useRef(buildDraftEntry);
  buildDraftEntryRef.current = buildDraftEntry;
  const currentFormRef = useRef(currentForm);
  currentFormRef.current = currentForm;
  const validateRef = useRef(validate);
  validateRef.current = validate;

  const [saveStatus, setSaveStatus] = useState<SaveStatus>("idle");
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);
  // Read on the first render: a form whose entity is already loaded fills itself
  // in before any effect could hand it the draft.
  const [restoredDraft, setRestoredDraft] = useState<AnyDraftEntry | null>(
    () => (entityIri && branch && getDraft(draftKey(projectId, branch, entityIri))) || null,
  );

  const scopeKey = JSON.stringify([projectId, branch, entityIri]);
  const scopeRef = useRef({ key: scopeKey });
  if (scopeRef.current.key !== scopeKey) scopeRef.current = { key: scopeKey };
  const mountedRef = useRef(true);
  const editGenerationRef = useRef(0);
  const flushingRef = useRef<object | null>(null);
  const savedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Check for restored draft on entity change, and once the session says whose drafts these are
  useEffect(() => {
    if (savedTimerRef.current) clearTimeout(savedTimerRef.current);
    setRestoredDraft(null);
    setSaveStatus("idle");
    setSaveError(null);
    setValidationError(null);
    if (!entityIri || !branch) return;
    const key = draftKey(projectId, branch, entityIri);
    const draft = getDraft(key);
    if (draft) {
      setRestoredDraft(draft);
      setSaveStatus("draft");
    }
  }, [entityIri, branch, projectId, getDraft, ownerId]);

  const clearRestoredDraft = useCallback(() => {
    setRestoredDraft(null);
  }, []);

  const discardDraft = useCallback(() => {
    editGenerationRef.current++;
    // The form goes back to what was loaded, so its last save is a change to take in.
    if (savedFormRef) savedFormRef.current = null;
    if (savedTimerRef.current) clearTimeout(savedTimerRef.current);
    if (!entityIri || !branch) return;
    const key = draftKey(projectId, branch, entityIri);
    clearDraft(key);
    setSaveStatus("idle");
    setSaveError(null);
    setValidationError(null);
    setRestoredDraft(null);
  }, [entityIri, branch, projectId, savedFormRef, clearDraft]);

  // Save edit state to draft store (Tier 1: instant, local)
  const triggerSave = useCallback(() => {
    editGenerationRef.current++;
    if (!entityIri || !branch || !canEdit) return;

    // Validate
    const error = validateRef.current?.();
    if (error) {
      setValidationError(error);
      return;
    }
    setValidationError(null);

    const key = draftKey(projectId, branch, entityIri);
    const scope = scopeRef.current;
    if (!storeDraft(key, () => (scopeRef.current === scope ? buildDraftEntryRef.current() : null))) return;
    setSaveStatus("draft");
    setSaveError(null);

    if (savedTimerRef.current) clearTimeout(savedTimerRef.current);
  }, [entityIri, branch, projectId, canEdit, storeDraft]);

  // Flush draft to git (Tier 2: commit on navigate away)
  // Returns true on success, false on error or no-op
  const flushToGit = useCallback(async (origin: SaveOrigin = "auto"): Promise<boolean> => {
    if (flushingRef.current === scopeRef.current) return false;
    if (!entityIri || !branch || !canEdit || !onFlushRef.current) return false;

    // Re-validate current edit state to prevent flushing a stale draft
    // after triggerSave() aborted on validation
    const error = validateRef.current?.();
    if (error) {
      setValidationError(error);
      return false;
    }
    setValidationError(null);

    const key = draftKey(projectId, branch, entityIri);
    const draft = getDraft(key);
    if (!draft) return false;

    const scope = scopeRef.current;
    const generation = editGenerationRef.current;
    const isCurrent = () => mountedRef.current && scopeRef.current === scope
      && editGenerationRef.current === generation;
    flushingRef.current = scope;
    setIsSaving(true);
    setSaveStatus("saving");
    setSaveError(null);

    const submitted = currentFormRef.current;
    try {
      await onFlushRef.current(entityIri);
      // A successful write owns only the exact draft it submitted. A timestamp
      // cannot distinguish edits made in the same clock tick.
      const ownsDraft = getDraft(key) === draft;
      if (ownsDraft) clearDraft(key);
      if (submitted && savedFormRef && mountedRef.current && scopeRef.current === scope) savedFormRef.current = submitted;
      if (!isCurrent() || !ownsDraft) return true;
      setSaveStatus("saved");

      if (origin === "auto") {
        const claimed = await useEditorModeStore.getState().claimAutoSaveTeachingToast();
        if (!isCurrent() || getDraft(key)) return true;
        if (claimed) onFirstAutoSaveRef.current?.();
      }

      // The teaching announcement can itself cause navigation or another edit.
      if (isCurrent() && !getDraft(key)) {
        savedTimerRef.current = setTimeout(() => {
          if (isCurrent() && !getDraft(key)) setSaveStatus("idle");
        }, 2000);
      }
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to save";
      if (isCurrent() && getDraft(key) === draft) {
        setSaveStatus("error");
        setSaveError(msg);
        onErrorRef.current?.(msg);
      } else if (!mountedRef.current && getDraft(key) === draft) {
        onErrorRef.current?.(unsavedNotice(draft, entityIri, msg));
      }
      return false;
    } finally {
      if (flushingRef.current === scope) {
        flushingRef.current = null;
        setIsSaving(false);
      }
    }
  }, [entityIri, branch, projectId, canEdit, savedFormRef, getDraft, clearDraft]);

  useOpenForm(flushToGit, entityIri && branch ? draftKey(projectId, branch, entityIri) : null);

  // Cleanup timer on unmount
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (savedTimerRef.current) clearTimeout(savedTimerRef.current);
    };
  }, []);

  return {
    saveStatus,
    isSaving,
    saveError,
    validationError,
    triggerSave,
    flushToGit,
    discardDraft,
    restoredDraft,
    clearRestoredDraft,
  };
}
