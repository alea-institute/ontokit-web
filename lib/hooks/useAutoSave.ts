import { useState, useRef, useCallback, useEffect } from "react";
import { useDraftStore, draftKey, type DraftEntry } from "@/lib/stores/draftStore";
import type { LocalizedString, AnnotationUpdate, ClassUpdatePayload } from "@/lib/api/client";
import type { RelationshipGroup } from "@/components/editor/standard/RelationshipSection";
import type { OWLClassDetail } from "@/lib/api/client";
import { useSettledDraft } from "@/lib/hooks/useSettledDraft";
import { useEditorModeStore } from "@/lib/stores/editorModeStore";
import { annotationsToSave } from "@/lib/ontology/annotationUpdates";
import { RELATIONSHIP_PROPERTY_IRIS } from "@/lib/ontology/annotationProperties";
import type { SaveOrigin, UpdateClassHandler } from "@/lib/editor/autoSave";
import { commonBase, mergeForm } from "@/lib/editor/mergeForm";
import { useOpenForm } from "@/lib/editor/openForms";
import { unsavedNotice } from "@/lib/editor/unsavedNotice";

export type SaveStatus = "idle" | "draft" | "saving" | "saved" | "error";

export type SaveMode = "commit" | "suggest";
interface UseAutoSaveOptions {
  projectId: string;
  branch: string;
  classIri: string | null;
  classDetail: OWLClassDetail | null;
  /** The form as last loaded, kept with each draft so that a later restore can tell what the author changed. */
  loadedFormRef?: React.RefObject<object | null>;
  /** The form as last saved, for the edits that go on from it. */
  savedFormRef?: React.RefObject<object | null>;
  /** When `classDetail` was requested, on the `performance.now()` clock. */
  detailLoadedAt?: number;
  /** The form that a class fills in. */
  toForm?: (detail: OWLClassDetail) => EditState;
  canEdit: boolean;
  onUpdateClass?: UpdateClassHandler;
  onError?: (msg: string) => void;
  /** Announces the first successful navigate-away auto-save for this browser profile. */
  onFirstAutoSave?: () => void;
  /** When "suggest", flushes go through onSuggestSave instead of onUpdateClass */
  saveMode?: SaveMode;
  /** Called when saveMode is "suggest" — saves to suggestion branch */
  onSuggestSave?: (classIri: string, data: ClassUpdatePayload, label: string) => Promise<void>;
}

export interface EditState {
  labels: LocalizedString[];
  comments: LocalizedString[];
  parentIris: string[];
  parentLabels: Record<string, string>;
  annotations: AnnotationUpdate[];
  relationships: RelationshipGroup[];
}

export interface UseAutoSaveReturn {
  saveStatus: SaveStatus;
  /** True from the start of a save to its end, also while the author edits on. */
  isSaving: boolean;
  saveError: string | null;
  validationError: string | null;
  triggerSave: () => void;
  flushToGit: (origin?: SaveOrigin) => Promise<boolean>;
  discardDraft: () => void;
  editStateRef: React.MutableRefObject<EditState | null>;
  classDetailRef: React.MutableRefObject<OWLClassDetail | null>;
  restoredDraft: DraftEntry | null;
  clearRestoredDraft: () => void;
}

/** Everything a save writes: the form, and what the class holds that the form does not show. */
function toPayload(form: EditState, detail: OWLClassDetail | null): ClassUpdatePayload {
  const cleanAnnotations = annotationsToSave(form.annotations, detail?.annotations);

  // Explicit empty updates remove managed predicates after a group is
  // cleared or changes property. Omitted unrelated annotations stay intact.
  const relationshipAnnotations: AnnotationUpdate[] = form.relationships
    .map((g) => ({
      property_iri: g.property_iri,
      values: g.targets.map((t) => ({ value: t.iri, lang: "" })),
    }));

  for (const annotation of detail?.annotations ?? []) {
    if (RELATIONSHIP_PROPERTY_IRIS.has(annotation.property_iri)
      && !relationshipAnnotations.some((group) => group.property_iri === annotation.property_iri)) {
      relationshipAnnotations.push({ property_iri: annotation.property_iri, values: [] });
    }
  }

  return {
    labels: form.labels.filter((l) => l.value.trim()),
    comments: form.comments.filter((c) => c.value.trim()),
    parent_iris: form.parentIris,
    annotations: [...cleanAnnotations, ...relationshipAnnotations],
    deprecated: detail?.deprecated,
    equivalent_iris: detail?.equivalent_iris ?? undefined,
    disjoint_iris: detail?.disjoint_iris ?? undefined,
  };
}

export function useAutoSave({
  projectId,
  branch,
  classIri,
  classDetail,
  loadedFormRef,
  savedFormRef,
  detailLoadedAt,
  toForm,
  canEdit,
  onUpdateClass,
  onError,
  onFirstAutoSave,
  saveMode = "commit",
  onSuggestSave,
}: UseAutoSaveOptions): UseAutoSaveReturn {
  const storeDraft = useSettledDraft();
  const { clearDraft, getDraft, ownerId } = useDraftStore();
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;
  const onFirstAutoSaveRef = useRef(onFirstAutoSave);
  onFirstAutoSaveRef.current = onFirstAutoSave;

  const [saveStatus, setSaveStatus] = useState<SaveStatus>("idle");
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [restoredDraft, setRestoredDraft] = useState<DraftEntry | null>(null);

  // Refs to hold current edit state so flush closure reads latest values
  const editStateRef = useRef<EditState | null>(null);
  const classDetailRef = useRef<OWLClassDetail | null>(null);
  const detailLoadedAtRef = useRef(detailLoadedAt);
  const scopeKey = JSON.stringify([projectId, branch, classIri]);
  const scopeRef = useRef({ key: scopeKey });
  if (scopeRef.current.key !== scopeKey) scopeRef.current = { key: scopeKey };
  const mountedRef = useRef(true);
  const editGenerationRef = useRef(0);
  const flushingRef = useRef<object | null>(null);
  const savedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Keep the last detail loaded for this class. A reload (a refreshed session,
  // a failed refetch) blanks `classDetail` while the draft lives on, and a save
  // in that gap still needs the values the form shows but does not edit.
  const detailScopeRef = useRef(scopeKey);
  useEffect(() => {
    if (classDetail || detailScopeRef.current !== scopeKey) {
      classDetailRef.current = classDetail;
      detailLoadedAtRef.current = detailLoadedAt;
    }
    detailScopeRef.current = scopeKey;
  }, [classDetail, detailLoadedAt, scopeKey]);

  // Check for restored draft on class change, and once the session says whose drafts these are
  useEffect(() => {
    if (savedTimerRef.current) clearTimeout(savedTimerRef.current);
    setRestoredDraft(null);
    setSaveStatus("idle");
    setSaveError(null);
    setValidationError(null);
    if (!classIri || !branch) return;
    const key = draftKey(projectId, branch, classIri);
    const draft = getDraft(key);
    // Only restore class drafts (no entityType or entityType === "class")
    if (draft && (!draft.entityType || draft.entityType === "class")) {
      setRestoredDraft(draft as DraftEntry);
      setSaveStatus("draft");
    }
  }, [classIri, branch, projectId, getDraft, ownerId]);

  const clearRestoredDraft = useCallback(() => {
    setRestoredDraft(null);
  }, []);

  // Discard draft for current classIri (used by Cancel)
  const discardDraft = useCallback(() => {
    editGenerationRef.current++;
    // The form goes back to what was loaded, so its last save is a change to take in.
    if (savedFormRef) savedFormRef.current = null;
    if (savedTimerRef.current) clearTimeout(savedTimerRef.current);
    if (!classIri || !branch) return;
    const key = draftKey(projectId, branch, classIri);
    clearDraft(key);
    setSaveStatus("idle");
    setSaveError(null);
    setValidationError(null);
    setRestoredDraft(null);
    editStateRef.current = null;
  }, [classIri, branch, projectId, savedFormRef, clearDraft, editStateRef]);

  // Save edit state to draft store (Tier 1: instant, local)
  const triggerSave = useCallback(() => {
    editGenerationRef.current++;
    const canSave = canEdit || saveMode === "suggest";
    if (!classIri || !branch || !canSave) return;
    const state = editStateRef.current;
    if (!state) return;

    // Validate: at least one non-empty label
    const validLabels = state.labels.filter((l) => l.value.trim());
    if (validLabels.length === 0) {
      setValidationError("At least one label is required");
      return;
    }
    setValidationError(null);

    const key = draftKey(projectId, branch, classIri);
    const scope = scopeRef.current;
    storeDraft(key, (): DraftEntry | null => {
      const form = editStateRef.current;
      return form && scopeRef.current === scope ? {
        labels: form.labels,
        comments: form.comments,
        parentIris: form.parentIris,
        parentLabels: form.parentLabels,
        annotations: form.annotations,
        relationships: form.relationships,
        base: loadedFormRef?.current ?? undefined,
        updatedAt: Date.now(),
      } : null;
    });
    setSaveStatus("draft");
    setSaveError(null);

    // Clear any "saved" fade timer
    if (savedTimerRef.current) clearTimeout(savedTimerRef.current);
  }, [classIri, branch, projectId, canEdit, saveMode, loadedFormRef, storeDraft]);

  // Flush draft to git (Tier 2: commit on navigate away)
  // Returns true on success, false on error or no-op
  const flushToGit = useCallback(async (origin: SaveOrigin = "auto"): Promise<boolean> => {
    if (flushingRef.current === scopeRef.current) return false;
    const canFlush = canEdit || saveMode === "suggest";
    const hasHandler = saveMode === "suggest" ? !!onSuggestSave : !!onUpdateClass;
    if (!classIri || !branch || !canFlush || !hasHandler) return false;

    // Re-validate current edit state to prevent flushing a stale draft
    // after triggerSave() aborted on validation
    const state = editStateRef.current;
    if (state && state.labels.every((l) => !l.value.trim())) {
      setValidationError("At least one label is required");
      return false;
    }
    setValidationError(null);

    const key = draftKey(projectId, branch, classIri);
    const rawDraft = getDraft(key);
    if (!rawDraft) return false;
    // Only flush class drafts
    if (rawDraft.entityType && rawDraft.entityType !== "class") return false;
    const draft = rawDraft as DraftEntry;

    const detail = classDetailRef.current;

    const scope = scopeRef.current;
    const generation = editGenerationRef.current;
    const isCurrent = () => mountedRef.current && scopeRef.current === scope
      && editGenerationRef.current === generation;
    flushingRef.current = scope;
    setIsSaving(true);
    setSaveStatus("saving");
    setSaveError(null);

    try {
      const payload = toPayload(draft, detail);

      if (saveMode === "suggest" && onSuggestSave) {
        const label = payload.labels[0]?.value || classIri;
        await onSuggestSave(classIri, payload, label);
      } else if (onUpdateClass) {
        const { base } = draft;
        const saved = savedFormRef?.current;
        const loadedAt = classDetailRef.current ? detailLoadedAtRef.current : undefined;
        if (base && toForm && loadedAt !== undefined) {
          await onUpdateClass(classIri, payload, {
            loadedAt,
            rebase: (current) => {
              const theirs = toForm(current);
              return toPayload({ ...draft, ...mergeForm(commonBase(base, saved, theirs) as EditState, draft, theirs) }, current);
            },
          });
        } else {
          await onUpdateClass(classIri, payload);
        }
      }
      // A successful write owns only the exact draft it submitted. A timestamp
      // cannot distinguish edits made in the same clock tick.
      const ownsDraft = getDraft(key) === draft;
      if (ownsDraft) clearDraft(key);
      if (savedFormRef && mountedRef.current && scopeRef.current === scope) savedFormRef.current = draft;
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
        onErrorRef.current?.(unsavedNotice(draft, classIri, msg));
      }
      return false;
    } finally {
      if (flushingRef.current === scope) {
        flushingRef.current = null;
        setIsSaving(false);
      }
    }
  }, [classIri, branch, projectId, canEdit, saveMode, savedFormRef, toForm, onUpdateClass, onSuggestSave, getDraft, clearDraft]);

  useOpenForm(flushToGit, classIri && branch ? draftKey(projectId, branch, classIri) : null);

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
    editStateRef,
    classDetailRef,
    restoredDraft,
    clearRestoredDraft,
  };
}
