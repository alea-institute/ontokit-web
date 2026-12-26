"use client";

import { useState, useEffect, useLayoutEffect, useCallback, useRef, useMemo } from "react";
import { useSession, signIn } from "next-auth/react";
import { useParams, useSearchParams, useRouter, usePathname } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, Settings, GitPullRequest, Activity, RefreshCw, Lightbulb, Eye, Keyboard, LogIn, Pencil } from "lucide-react";
import { Header } from "@/components/layout/header";
import { Button } from "@/components/ui/button";
import { NoOntologyFileEmptyState } from "@/components/projects/NoOntologyFileEmptyState";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { CommitMessageDialog } from "@/components/editor/CommitMessageDialog";
import { SourceRevisionConflictBanner } from "@/components/editor/SourceRevisionConflictBanner";
import { ReviewModeProvider, type ReviewActions } from "@/components/review/ReviewModeProvider";
import { ReviewBarSlot } from "@/components/review/ReviewBarSlot";
import { readReviewParams, writeReviewParams } from "@/lib/review/reviewUrl";
import { AddEntityDialog, type NewEntityInfo } from "@/components/editor/AddEntityDialog";
import { useToast } from "@/lib/context/ToastContext";
import { ModeSwitcher } from "@/components/editor/ModeSwitcher";
import { ClassCount } from "@/components/editor/ClassCount";
import { ViewerEditorSwitcher } from "@/components/editor/ViewerEditorSwitcher";
import { readSelectionFromSearchParams } from "@/lib/utils/selectionUrl";
import { DeveloperEditorLayout } from "@/components/editor/developer/DeveloperEditorLayout";
import { StandardEditorLayout } from "@/components/editor/standard/StandardEditorLayout";
import { UnsavedSourceBar } from "@/components/editor/standard/UnsavedSourceBar";
import { BranchSelector, RevisionHistoryPanel, HistoryButton } from "@/components/revision";
import { HealthCheckPanel } from "@/components/editor/HealthCheckPanel";
import { useQueryClient } from "@tanstack/react-query";
import { BranchProvider, branchQueryKeys } from "@/lib/context/BranchContext";
import { useProject } from "@/lib/hooks/useProject";
import { useProjectViewer } from "@/lib/hooks/useProjectViewer";
import { useLLMGate } from "@/lib/hooks/useLLMGate";
import { ConnectionStatus } from "@/components/ui/ConnectionStatus";
import { draftKey, useDraftStore } from "@/lib/stores/draftStore";
import { useEditorModeStore } from "@/lib/stores/editorModeStore";
import { useSelectionStore } from "@/lib/stores/selectionStore";
import { revisionsApi } from "@/lib/api/revisions";
import type { UpdateClassHandler } from "@/lib/editor/autoSave";
import { ApiError, projectOntologyApi, type ClassUpdatePayload } from "@/lib/api/client";
import { getLocalName } from "@/lib/utils";
import { isSinglePaneViewport } from "@/lib/editor/mobilePane";
import type { AcceptedSuggestionProvenance } from "@/lib/ontology/suggestionProvenance";
import { generateTurtleSnippet } from "@/lib/ontology/turtleSnippetGenerator";
import {
  createGeneratedEntityPersistenceQueue,
  GeneratedEntitySaveError,
  persistGeneratedEntity,
  type AcceptedClassSuggestion,
  type GeneratedEntityInput,
  type GeneratedEntityPersistenceMode,
} from "@/lib/editor/generatedEntityPersistence";
import { saveOpenForms } from "@/lib/editor/openForms";
import { saveSuggestionUpdate } from "@/lib/editor/suggestionSessionPersistence";
import { isSameOrDescendant } from "@/lib/ontology/superclasses";
import { updateClassInTurtle } from "@/lib/ontology/turtleClassUpdater";
import { removeClassFromTurtle } from "@/lib/ontology/turtleClassRemover";
import { updatePropertyInTurtle, type TurtlePropertyUpdateData } from "@/lib/ontology/turtlePropertyUpdater";
import { updateIndividualInTurtle, type TurtleIndividualUpdateData } from "@/lib/ontology/turtleIndividualUpdater";
import { describesEntity, isUsableIri, parseDeclarations } from "@/lib/ontology/turtleUtils";
import {
  detectPatternFromIriIndex,
  numericAfter,
  numericLocalName,
  type IriSuffixPattern,
  type NumericFormat,
} from "@/lib/ontology/iriGeneration";
import { commonPrefixes } from "@/lib/editor/languages/turtle";

import { useKeyboardShortcuts, type ShortcutDefinition } from "@/lib/hooks/useKeyboardShortcuts";
import { KeyboardShortcutDialog } from "@/components/editor/KeyboardShortcutDialog";
import { SuggestionSubmitDialog } from "@/components/editor/SuggestionSubmitDialog";
import { useSuggestionSession } from "@/lib/hooks/useSuggestionSession";
import { useSuggestionBeacon } from "@/lib/hooks/useSuggestionBeacon";
import { ResumeFailureBanner } from "@/components/editor/ResumeFailureBanner";
import { DeleteImpactAnalysis } from "@/components/editor/DeleteImpactAnalysis";
import { RemoteSyncIndicator } from "@/components/editor/RemoteSyncIndicator";
import { ShareButton } from "@/components/editor/ShareButton";
import type { ReparentHandler } from "@/lib/hooks/useTreeDragDrop";
import { useAnonymousSuggestion } from "@/lib/hooks/useAnonymousSuggestion";
import { CreditModal } from "@/components/suggestions/CreditModal";
import { ProposalSubmittedDialog } from "@/components/editor/ProposalSubmittedDialog";
import { useTrustCapabilities } from "@/lib/hooks/useTrustCapabilities";
import { isClientAuthDisabled, shouldShowAuthUI } from "@/lib/auth-mode";
import { mintingLockReason, type TrustGate } from "@/components/editor/TrustExplainer";

import type { OntologySourceEditorRef, SourceDraft } from "@/components/editor/OntologySourceEditor";
import { useSourceDraftStore } from "@/lib/stores/sourceDraftStore";
import {
  SourceRevisionConflictError,
  useSourceRevisionGuard,
} from "@/lib/hooks/useSourceRevisionGuard";


/**
 * True when a suggestion card (role="listitem") currently owns focus. Used to
 * gate the bare-key suggestion shortcuts so they only fire — and only consume
 * the event — when the user is actually reviewing a suggestion (H-1).
 */
const SAVE_CANCELLED = "Save cancelled";
const ENTITY_IRI_IN_USE = "An entity with this IRI already exists. Change the label or the IRI.";
const INVALID_ENTITY_IRI = "This IRI is not valid. Enter a full address with no spaces, such as https://example.org/Name.";

function suggestionCardHasFocus(): boolean {
  return !!document.activeElement?.closest('[role="listitem"]');
}

export default function EditorPage() {
  const { data: session, status } = useSession();
  const params = useParams();
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const projectId = params.id as string;
  const { isRetiredRedirecting } = useProject(projectId, session?.accessToken);
  const resumeSessionParam = searchParams.get("resumeSession") || undefined;
  const resumeBranchParam = searchParams.get("branch") || undefined;
  // Memoize the parsed URL selection so its identity is stable across renders
  // when the URL hasn't changed — otherwise the URL-restore effect would re-fire
  // every render and risk clobbering the user's in-page selection.
  const searchParamsString = searchParams.toString();
  const initialSelection = useMemo(
    () => readSelectionFromSearchParams(new URLSearchParams(searchParamsString)),
    [searchParamsString],
  );
  // Tracks the URL selection we've already applied. Each unique
  // `${type}:${iri}` is consumed at most once per page-instance — if the URL
  // changes mid-session, we apply the new key, but we never re-apply a key.
  const consumedSelectionRef = useRef<string | null>(null);
  // The class on screen when review moves the editor to its draft. The tree resets with the
  // branch, so the class is selected again once the draft's tree is in.
  const carriedSelectionRef = useRef<{ iri: string; branch: string } | null>(null);
  const initialBranch = resumeBranchParam
    || (() => { try { return sessionStorage.getItem(`ontokit:branch:${projectId}`); } catch { return null; } })()
    || undefined;

  const editorMode = useEditorModeStore((s) => s.editorMode);

  // Mark this surface as the user's most recent project view so side-page
  // Back-to-project links route them back to the editor — regardless of
  // whether their global preferEditMode preference says viewer or editor.
  const setProjectViewMode = useSelectionStore((s) => s.setMode);
  useEffect(() => {
    setProjectViewMode("editor");
  }, [setProjectViewMode]);

  // Auth mode — set at build time by next.config.ts
  // Sign-in affordances need an identity provider that can actually complete
  // sign-in. This is the same client predicate the header uses, so disabled mode
  // with stale provider flags never offers sign-in.
  const showAuthUI = shouldShowAuthUI();
  const authMode = process.env.NEXT_PUBLIC_AUTH_MODE || "required";
  const settingsUnavailable = isClientAuthDisabled();

  // Branch state
  const queryClient = useQueryClient();
  const [activeBranch, setActiveBranch] = useState<string | undefined>(undefined);
  // One save at a time for forms, deletes, moves, and accepted suggestions: each
  // builds on the text and revision that the one before it left.
  const entitySaves = useRef(createGeneratedEntityPersistenceQueue());
  const queueEntitySave = useCallback(<T,>(save: () => Promise<T>) => entitySaves.current.run("entity", save), []);

  const toast = useToast();

  // Post-submit success state for anonymous proposals (R7, KTD12). A dialog
  // rather than a toast, because this is the one moment the account nudge has
  // the contributor's attention — and a toast that vanishes cannot carry a CTA.
  const [submittedProposal, setSubmittedProposal] = useState<
    { prNumber: number; prUrl: string | null } | null
  >(null);

  const anonymousSuggestion = useAnonymousSuggestion({
    projectId,
    onSubmitted: (prNumber, prUrl) => {
      setSubmittedProposal({ prNumber, prUrl });
    },
    onError: (msg) => toast.error("Proposal error", msg),
  });

  // Shared project/tree/source state from hook
  const viewer = useProjectViewer({
    projectId,
    accessToken: session?.accessToken,
    userId: session?.user?.id,
    sessionStatus: status,
    activeBranch,
    proposalBranch: authMode !== "required" && anonymousSuggestion.isActive ? anonymousSuggestion.branch ?? undefined : undefined,
    enableWebSocket: true,
  });

  const {
    project, isLoading, error, errorKind,
    openPRCount, pendingSuggestionCount, lintSummary, normalizationStatus,
    canManage, canEdit, canSuggest, isSuggestionMode,
    hasValidAccess, hasOntology,
    nodes, totalClasses, isTreeLoading, treeError,
    selectedIri, loadRootClasses, expandNode, collapseNode, selectNode,
    navigateToNode, addOptimisticNode, removeOptimisticNode, updateNodeLabel,
    collapseAll, collapseOneLevel, expandOneLevel, expandAllFully,
    hasExpandableNodes, hasExpandedNodes, isExpandingAll,
    reparentOptimistic, rollbackReparent,
    selectedNodeFallback,
    sourceContent, setSourceContent, sourceRevision, setSourceSnapshot,
    isLoadingSource, sourceError, isPreloading,
    loadSourceContent, reloadSourceContent, sourceIriIndex, setSourceIriIndex,
    connectionStatus, wsEndpoint, wsPurpose,
    resetSourceState,
  } = viewer;

  // Shared write guard: direct mutations require a bearer token in every mode.
  const canWrite = !!session?.accessToken;

  // LLM access gate — shared (React Query dedupes) with the layouts. Used here
  // to scope the suggestion keyboard shortcuts so they only register when the
  // project actually has LLM access (H-1).
  const llmGate = useLLMGate(projectId, project?.user_role);
  const canUseLLM = llmGate.canUseLLM;

  // Trust ladder (R8, KTD3) — the single client-side source of tier truth.
  // Minting stays locked while capabilities are loading and when the fetch
  // failed: an affordance that appears before its permission is known invites
  // a contributor into an action the server will refuse.
  const {
    tier: trustTier,
    canMintEntities,
    isLoading: isTrustLoading,
    isError: isTrustError,
    promotionProgress,
    refetch: refetchTrust,
  } = useTrustCapabilities(projectId);

  const trustGate: TrustGate = useMemo(
    () => ({
      tier: trustTier,
      locked: !canMintEntities,
      isLoading: isTrustLoading,
      isError: isTrustError,
      onRetry: () => { void refetchTrust(); },
      progress: promotionProgress,
      onSignIn:
        trustTier === "anonymous" && showAuthUI
          ? () => signIn("zitadel", { callbackUrl: window.location.href })
          : undefined,
    }),
    [
      trustTier,
      canMintEntities,
      isTrustLoading,
      isTrustError,
      promotionProgress,
      refetchTrust,
      showAuthUI,
    ],
  );

  // UI state (editor-only)
  const [showHistory, setShowHistory] = useState(false);
  const [showHealthCheck, setShowHealthCheck] = useState(false);
  const sourceEditorRef = useRef<OntologySourceEditorRef>(null);
  const entityNavigationRef = useRef<((iri: string, type?: string) => void) | null>(null);

  // Restore selected entity from URL query param. For classes we wait for the
  // class tree to load; for properties and individuals we dispatch through the
  // layout's nav handler (entityNavigationRef), which switches the active tab
  // and selects the entity directly. Each URL-derived selection is applied at
  // most once via consumedSelectionRef — that way an in-page selection change
  // (which doesn't update the URL) isn't undone on the next render.
  useEffect(() => {
    const carried = carriedSelectionRef.current;
    if (carried) {
      if (activeBranch !== carried.branch || isTreeLoading || !nodes.length) return;
      if (selectedIri === null) {
        carriedSelectionRef.current = null;
        void navigateToNode(carried.iri);
        return;
      }
      // Still the old branch's tree, or the reviewer has already moved on.
      if (selectedIri === carried.iri) return;
      carriedSelectionRef.current = null;
    }
    if (!initialSelection || !activeBranch) return;
    const key = `${initialSelection.type}:${initialSelection.iri}`;
    if (consumedSelectionRef.current === key) return;

    if (initialSelection.type === "class") {
      if (isTreeLoading || !nodes.length) return;
      if (selectedIri === initialSelection.iri) {
        consumedSelectionRef.current = key;
        return;
      }
      // Await the navigation so we only mark this URL key consumed when the
      // tree-side restore actually succeeds. If it throws, leave the key
      // unconsumed so a later render (e.g. once data is healthy) can retry.
      let cancelled = false;
      navigateToNode(initialSelection.iri)
        .then(() => {
          if (!cancelled) consumedSelectionRef.current = key;
        })
        .catch((err) => {
          if (!cancelled) console.error("Failed to restore selection from URL:", err);
        });
      return () => {
        cancelled = true;
      };
    }
    if (isLoading) return; // layout not yet mounted
    if (!entityNavigationRef.current) return; // layout's ref not yet populated
    entityNavigationRef.current(initialSelection.iri, initialSelection.type);
    consumedSelectionRef.current = key;
  }, [initialSelection, activeBranch, isTreeLoading, nodes.length, selectedIri, navigateToNode, isLoading]);

  // Track accepted suggestion IRIs for sparkle badges (D-07)
  const [acceptedSuggestionIris, setAcceptedSuggestionIris] = useState<Set<string>>(new Set());

  // Commit dialog
  const [commitDialogOpen, setCommitDialogOpen] = useState(false);
  const [pendingSave, setPendingSave] = useState<{ content: string; baseRevision: string; scope: string } | null>(null);

  // The shared snapshot follows branch commits. A raw draft keeps the revision it was edited from.
  const sourceDraftScope = JSON.stringify([session?.user?.id ?? session?.user?.email, viewer.sourceScope]);
  const { drafts: sourceDrafts, setDrafts: setSourceDrafts } = useSourceDraftStore();
  const sourceDraft = sourceDrafts.get(sourceDraftScope);
  const setSourceDraft = useCallback((draft: SourceDraft | undefined) => {
    setSourceDrafts((current) => {
      if (!draft && !current.has(sourceDraftScope)) return current;
      const next = new Map(current);
      if (draft) next.set(sourceDraftScope, draft);
      else next.delete(sourceDraftScope);
      return next;
    });
  }, [setSourceDrafts, sourceDraftScope]);

  // A queued save must see the save before it, which may not have rendered yet.
  // `readAt` is when this revision arrived. A form loaded earlier may be older.
  const latestSource = useRef({ scope: sourceDraftScope, content: sourceContent, revision: sourceRevision, readAt: 0 });
  useLayoutEffect(() => {
    const { scope, revision, readAt } = latestSource.current;
    const isSame = scope === sourceDraftScope && revision === sourceRevision;
    latestSource.current = { scope: sourceDraftScope, content: sourceContent, revision: sourceRevision, readAt: isSame ? readAt : performance.now() };
  }, [sourceDraftScope, sourceContent, sourceRevision]);
  const noteSavedSource = useCallback((content: string, revision?: string | null) => {
    if (latestSource.current.scope !== sourceDraftScope) return;
    latestSource.current = { ...latestSource.current, content, revision: revision ?? latestSource.current.revision, readAt: performance.now() };
  }, [sourceDraftScope]);

  // Add entity dialog
  const [addEntityDialogOpen, setAddEntityDialogOpen] = useState(false);
  const [addEntityParentIri, setAddEntityParentIri] = useState<string | undefined>(undefined);
  const [addEntityParentLabel, setAddEntityParentLabel] = useState<string | undefined>(undefined);

  // IRI pattern detection
  const [iriPattern, setIriPattern] = useState<IriSuffixPattern>("uuid");
  const [nextNumeric, setNextNumeric] = useState<number | undefined>(undefined);
  const [numericFormat, setNumericFormat] = useState<NumericFormat | undefined>(undefined);
  const [ontologyNamespace, setOntologyNamespace] = useState("http://example.org/ont#");
  const [ontologyPrefix, setOntologyPrefix] = useState<string | undefined>(undefined);
  const iriPatternDetectedRef = useRef(false);

  // Detail panel refresh key (bumped after class update)
  const [detailRefreshKey, setDetailRefreshKey] = useState(0);

  // Delete class state
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deleteTargetIri, setDeleteTargetIri] = useState<string | null>(null);
  const [deleteTargetLabel, setDeleteTargetLabel] = useState<string>("");
  const [deleteImpactAcknowledged, setDeleteImpactAcknowledged] = useState(true);

  // Toast

  // Pending scroll IRI for source navigation
  const [pendingScrollIri, setPendingScrollIri] = useState<string | null>(null);

  const handleLoadLatestSource = useCallback((content: string) => {
    setSourceDraft(undefined);
    sourceEditorRef.current?.replaceValue(content);
    setSourceIriIndex(new Map());
    iriPatternDetectedRef.current = false;
    setDetailRefreshKey((key) => key + 1);
  }, [setSourceDraft, setSourceIriIndex]);

  const {
    conflict: sourceRevisionConflict,
    isLoadingLatest,
    saveSource: saveDirectSource,
    loadLatest,
    captureConflict: captureSourceConflict,
    checkDraftRevision,
  } = useSourceRevisionGuard({
    projectId,
    accessToken: session?.accessToken,
    activeBranch,
    ontologyPath: project?.git_ontology_path,
    sourceRevision,
    setSourceSnapshot,
    reloadSourceContent,
    onLoadLatest: handleLoadLatestSource,
  });
  const sourceRevisionConflictRef = useRef(sourceRevisionConflict);
  useEffect(() => {
    sourceRevisionConflictRef.current = sourceRevisionConflict;
  }, [sourceRevisionConflict]);

  const handleLoadLatest = useCallback(async () => {
    await loadLatest();
    toast.success("Latest source loaded", "The stale draft was discarded after your confirmation.");
  }, [loadLatest, toast]);

  // Keyboard shortcut help dialog
  const [shortcutDialogOpen, setShortcutDialogOpen] = useState(false);

  // Suggestion session (only active for suggesters who can't directly edit)
  const [submitDialogOpen, setSubmitDialogOpen] = useState(false);

  // Anonymous proposal mode: available when AUTH_MODE != required, the user is
  // NOT signed in as editor/suggester, and the project is PUBLIC (the api only
  // allows anonymous sessions on public projects — hiding the affordance on
  // private projects avoids a guaranteed 403 loop). Evaluated after the
  // isLoading early-return, so project is resolved wherever this gates.
  const canPropose = authMode !== "required" && !canEdit && !canSuggest && !!project?.is_public;
  const [creditModalOpen, setCreditModalOpen] = useState(false);
  const [discardProposalConfirmOpen, setDiscardProposalConfirmOpen] = useState(false);

  const isAnonymousProposalMode = canPropose && anonymousSuggestion.isActive;

  const suggestionSession = useSuggestionSession({
    projectId,
    viewerId: session?.user?.id,
    accessToken: session?.accessToken,
    resumeSessionId: isSuggestionMode ? resumeSessionParam : undefined,
    resumeBranch: isSuggestionMode ? resumeBranchParam : undefined,
    onSubmitted: (prNumber) => {
      toast.success(`Suggestions submitted as PR #${prNumber}`);
      if (resumeSessionParam) {
        const next = new URLSearchParams(searchParamsString);
        next.delete("resumeSession");
        if (activeBranch) next.set("branch", activeBranch);
        const qs = next.toString();
        router.replace(qs ? `${pathname}?${qs}` : pathname);
      }
    },
    onError: (msg) => toast.error("Suggestion error", msg),
  });

  const isResumeReadOnly = isSuggestionMode && !!resumeSessionParam
    && (suggestionSession.sessionId !== resumeSessionParam || (!suggestionSession.isActive && suggestionSession.status !== "submitting"));
  const canEditSuggestion = isSuggestionMode && !isResumeReadOnly;
  const resumeAcceptanceLockedReason = isResumeReadOnly
    ? suggestionSession.error
      ? "This suggestion session is read-only. Return to My Suggestions to try again."
      : "This suggestion session is read-only while it is being verified."
    : undefined;
  const classAcceptanceLockedReasonRef = useRef<string | undefined>(undefined);
  classAcceptanceLockedReasonRef.current = resumeAcceptanceLockedReason || mintingLockReason(trustGate);

  // Adopt each verified snapshot once, without undoing later branch navigation.
  const adoptedSuggestionRef = useRef<string | null>(null);
  useEffect(() => {
    if (!suggestionSession.isResumed || !suggestionSession.branch) {
      adoptedSuggestionRef.current = null;
      return;
    }
    const adoptionKey = JSON.stringify([suggestionSession.sessionId, suggestionSession.branch]);
    if (adoptedSuggestionRef.current === adoptionKey) return;
    adoptedSuggestionRef.current = adoptionKey;
    // The reopened response is authoritative even when the history link is stale.
    if (suggestionSession.branch !== activeBranch) {
      resetSourceState();
      setActiveBranch(suggestionSession.branch);
    }
  }, [suggestionSession.isResumed, suggestionSession.sessionId, suggestionSession.branch, activeBranch, resetSourceState]);

  // Beacon safety net for browser close
  useSuggestionBeacon({
    projectId,
    sessionId: suggestionSession.sessionId,
    beaconToken: suggestionSession.beaconToken,
    getCurrentContent: () => sourceContent || null,
    enabled: isSuggestionMode && suggestionSession.isActive,
  });

  // Save refs for commit promise
  const pendingSaveResolveRef = useRef<(() => void) | null>(null);
  const pendingSaveRejectRef = useRef<((error: Error) => void) | null>(null);

  const handleSaveSource = useCallback(async (newContent: string, baseRevision?: string | null) => {
    if (!projectId || !canWrite) {
      throw new Error("Not authenticated");
    }
    setPendingSave({ content: newContent, baseRevision: checkDraftRevision(newContent, baseRevision), scope: sourceDraftScope });
    setCommitDialogOpen(true);
    return new Promise<void>((resolve, reject) => {
      pendingSaveResolveRef.current = resolve;
      pendingSaveRejectRef.current = reject;
    });
  }, [projectId, canWrite, checkDraftRevision, sourceDraftScope]);

  const handleCommitConfirm = useCallback(async (commitMessage: string) => {
    if (!projectId || !canWrite || !pendingSave || pendingSave.scope !== sourceDraftScope) {
      throw new Error("Not authenticated or no content to save");
    }

    try {
      const { content, baseRevision, scope } = pendingSave;
      checkDraftRevision(content, baseRevision);
      const response = await saveDirectSource(content, commitMessage, baseRevision);
      setSourceDrafts((current) => {
        const draft = current.get(scope);
        if (!draft) return current;
        const next = new Map(current);
        if (draft.content === content) next.delete(scope);
        else next.set(scope, { ...draft, baseContent: content, baseRevision: response.commit_hash });
        return next;
      });
    } catch (error) {
      if (error instanceof SourceRevisionConflictError) {
        // A stale raw save is terminal for this commit attempt. Reject the
        // source editor's pending promise so its draft stays editable, close
        // the dialog, and require the explicit reconcile action.
        pendingSaveRejectRef.current?.(error);
        pendingSaveResolveRef.current = null;
        pendingSaveRejectRef.current = null;
        setPendingSave(null);
        setCommitDialogOpen(false);
      }
      throw error;
    }
    setSourceIriIndex(new Map());
    loadRootClasses();
    // An open entity may be one that this save just wrote.
    setDetailRefreshKey((key) => key + 1);
    iriPatternDetectedRef.current = false;
    queryClient.invalidateQueries({ queryKey: branchQueryKeys.list(projectId, session?.accessToken) });

    pendingSaveResolveRef.current?.();
    pendingSaveResolveRef.current = null;
    pendingSaveRejectRef.current = null;
    setPendingSave(null);
  }, [projectId, session, canWrite, pendingSave, loadRootClasses, queryClient, setSourceIriIndex, saveDirectSource, checkDraftRevision, setSourceDrafts, sourceDraftScope]);

  // Standard mode has no Source panel, so its bar saves what Source would.
  const unsavedBarRef = useRef<HTMLDivElement>(null);
  const handleSaveUnsaved = async () => {
    if (!sourceDraft) return;
    try {
      await handleSaveSource(sourceDraft.content, sourceDraft.baseRevision);
    } catch (error) {
      // A conflict has its own banner, and the author knows about a cancel.
      const known = error instanceof SourceRevisionConflictError
        || (error instanceof Error && error.message === SAVE_CANCELLED);
      if (!known) toast.error("Changes not saved", error instanceof Error ? error.message : undefined);
    }
  };

  const handleCommitDialogClose = useCallback((open: boolean) => {
    setCommitDialogOpen(open);
    if (!open && pendingSave) {
      pendingSaveRejectRef.current?.(new Error(SAVE_CANCELLED));
      pendingSaveResolveRef.current = null;
      pendingSaveRejectRef.current = null;
      setPendingSave(null);
    }
  }, [pendingSave]);

  // Detect IRI pattern
  useEffect(() => {
    if (iriPatternDetectedRef.current || sourceIriIndex.size === 0 || !sourceContent) return;
    iriPatternDetectedRef.current = true;

    const { prefixes, base } = parseDeclarations(sourceContent);
    const prefixMap = new Map(Object.entries(prefixes));
    const externalNamespaces = new Set(commonPrefixes.map((p) => p.namespace));
    const ownNamespaces = [...prefixMap.values()].filter((ns) => !externalNamespaces.has(ns));
    // The base leads when names can be added to it. `https://example.org/ont`
    // names the document, so it comes after the prefixes.
    const internalNamespaces = new Set(!base ? ownNamespaces
      : /[/#]$/.test(base) ? [base, ...ownNamespaces] : [...ownNamespaces, base]);

    const defaultNs = prefixMap.get("") ?? [...internalNamespaces][0];
    if (defaultNs) {
      setOntologyNamespace(defaultNs);
    }

    for (const [pfx, ns] of prefixMap) {
      if (ns === defaultNs && pfx !== "") {
        setOntologyPrefix(pfx);
        break;
      }
    }

    const result = detectPatternFromIriIndex(sourceIriIndex, internalNamespaces);
    setIriPattern(result.pattern);
    if (result.nextNumeric !== undefined) {
      setNextNumeric(result.nextNumeric);
      setNumericFormat(result.numericFormat);
    }
  }, [sourceIriIndex, sourceContent]);

  // Handle "Add Entity"
  const handleAddEntity = useCallback((parentIri?: string) => {
    setAddEntityParentIri(parentIri);
    if (parentIri) {
      const findLabel = (items: typeof nodes): string | undefined => {
        for (const node of items) {
          if (node.iri === parentIri) return node.label;
          const found = findLabel(node.children);
          if (found) return found;
        }
        return undefined;
      };
      setAddEntityParentLabel(findLabel(nodes));
    } else {
      setAddEntityParentLabel(undefined);
    }
    setAddEntityDialogOpen(true);
  }, [nodes]);

  // The text the new entity joins: the open editor, else its kept draft, else the saved source.
  const checkNewEntityIri = useCallback((iri: string) => {
    if (!isUsableIri(iri)) return INVALID_ENTITY_IRI;
    const current = (canEdit && (sourceEditorRef.current?.getValue() ?? sourceDraft?.content)) || sourceContent;
    return describesEntity(current, iri) ? ENTITY_IRI_IN_USE : null;
  }, [canEdit, sourceDraft, sourceContent]);

  /** Change the source as it stands once earlier saves finish, then add it to the suggestion. False if that changes nothing. */
  const saveSuggestedEdit = useCallback((edit: (source: string) => string, entityIri: string, entityLabel: string) => queueEntitySave(async () => {
    if (!session?.accessToken) throw new Error("Not authenticated");
    if (!activeBranch) throw new Error("No branch selected");
    const latest = latestSource.current;
    const source = (latest.scope === sourceDraftScope && latest.content) || (await revisionsApi.getFileAtVersion(
      projectId, activeBranch, session.accessToken, project?.git_ontology_path,
    )).content;
    const content = edit(source);
    if (content === source) return false;
    await saveSuggestionUpdate({
      isSessionActive: Boolean(suggestionSession.sessionId),
      session: suggestionSession,
      content,
      entityIri,
      entityLabel,
      onSaved: () => {
        noteSavedSource(content);
        setSourceContent(content);
        setSourceIriIndex(new Map());
        iriPatternDetectedRef.current = false;
      },
    });
    return true;
  }), [activeBranch, noteSavedSource, project?.git_ontology_path, projectId, queueEntitySave, session?.accessToken, setSourceContent, setSourceIriIndex, sourceDraftScope, suggestionSession]);

  const handleEntityConfirm = useCallback(
    async (entity: NewEntityInfo) => {
      if (!canSuggest) return;
      // Trust gate (R8): the dialog already disables Create, but the confirm
      // path is the one the server would refuse, so it carries the guard too.
      if (trustGate.locked) return;
      const snippetFor = (source: string) => generateTurtleSnippet({
        iri: entity.iri,
        label: entity.label,
        entityType: entity.entityType,
        parentIri: entity.parentIri,
        source,
      });

      // The forms read the entity from the source, and the draft marks it as
      // unsaved, so Source offers to save or revert it.
      const addToSource = (content: string, revision: string | null) => {
        const snippet = snippetFor(content);
        if (canEdit) setSourceDraft({ content: content + snippet, baseContent: content, baseRevision: revision });
        if (content === sourceContent) setSourceContent(content + snippet);
        else setSourceSnapshot(content + snippet, revision!);
      };

      if (isSuggestionMode) {
        // A suggester has no Save button for the source. Like a form edit, the
        // entity goes to the suggestion at once, or it would be lost on leaving.
        try {
          if (resumeAcceptanceLockedReason) throw new Error(resumeAcceptanceLockedReason);
          await saveSuggestedEdit((source) => {
            if (describesEntity(source, entity.iri)) throw new Error(ENTITY_IRI_IN_USE);
            return source + snippetFor(source);
          }, entity.iri, entity.label);
          toast.success(`Suggested new entity "${entity.label}"`);
        } catch (err) {
          toast.error("Entity not added", err instanceof Error ? err.message : undefined);
          return;
        }
      } else if (canEdit && sourceEditorRef.current) {
        sourceEditorRef.current.insertAtEnd(snippetFor(sourceEditorRef.current.getValue()));
      } else if (canEdit && sourceDraft) {
        const snippet = snippetFor(sourceDraft.content);
        setSourceDraft({ ...sourceDraft, content: sourceDraft.content + snippet });
        // While the draft holds nothing but added entities, the forms read them too.
        if (sourceDraft.content === sourceContent) setSourceContent(sourceContent + snippet);
      } else if (sourceContent) {
        addToSource(sourceContent, sourceRevision);
      } else {
        // Source not yet loaded — fetch it first to avoid overwriting with just the snippet
        if (!projectId || !canWrite || !activeBranch) return;
        try {
          const response = await revisionsApi.getFileAtVersion(
            projectId,
            activeBranch,
            session?.accessToken,
            project?.git_ontology_path
          );
          if (describesEntity(response.content, entity.iri)) {
            toast.error(ENTITY_IRI_IN_USE);
            return;
          }
          addToSource(response.content, response.revision);
        } catch {
          toast.error("Failed to load source before adding entity");
          return;
        }
      }

      // The pattern is detected once per saved source, so a number used here
      // would be offered again to the next entity, and merge the two.
      setNextNumeric((next) => (next === undefined ? next : numericAfter(entity.iri, next)));

      if (entity.entityType === "class") {
        addOptimisticNode(entity.iri, entity.label, entity.parentIri);
      }
    },
    [canSuggest, trustGate.locked, addOptimisticNode, sourceContent, sourceRevision, sourceDraft, projectId, session, canEdit, isSuggestionMode, resumeAcceptanceLockedReason, saveSuggestedEdit, canWrite, activeBranch, project, toast, setSourceContent, setSourceSnapshot, setSourceDraft],
  );

  const generatedEntityAccessToken = session?.accessToken;
  const generatedSaveScope = useMemo(() => ({ projectId, activeBranch }), [projectId, activeBranch]);
  const activeGeneratedSaveScope = useRef<typeof generatedSaveScope | null>(null);
  useLayoutEffect(() => {
    activeGeneratedSaveScope.current = generatedSaveScope;
    return () => { activeGeneratedSaveScope.current = null; };
  }, [generatedSaveScope]);

  const persistAcceptedGeneratedEntity = useCallback(async (
    entity: GeneratedEntityInput,
  ) => {
    const mode: GeneratedEntityPersistenceMode = isAnonymousProposalMode
      ? "anonymous-suggestion"
      : isSuggestionMode
        ? "authenticated-suggestion"
        : "direct";
    if (mode === "direct" && !canWrite) throw new Error("Not authenticated");
    if (mode === "direct" && sourceRevisionConflictRef.current) {
      throw new SourceRevisionConflictError(sourceRevisionConflictRef.current);
    }
    let result;
    try {
      result = await queueEntitySave(
        async () => {
          if (mode === "direct" && sourceRevisionConflictRef.current) {
            throw new SourceRevisionConflictError(sourceRevisionConflictRef.current);
          }
          const saved = await persistGeneratedEntity({
            mode,
            projectId,
            branch: activeBranch,
            accessToken: generatedEntityAccessToken,
            ontologyPath: project?.git_ontology_path,
            entity,
            ontologyPrefix,
            ontologyNamespace,
            suggestionSession: {
              startSession: suggestionSession.startSession,
              saveToSession: suggestionSession.saveToSession,
            },
            anonymousSession: {
              startSession: anonymousSuggestion.startSession,
              saveToSession: anonymousSuggestion.saveToSession,
            },
          });
          noteSavedSource(saved.content, saved.revision);
          return saved;
        },
      );
    } catch (error) {
      if (mode === "direct" && error instanceof GeneratedEntitySaveError) {
        const conflictError = captureSourceConflict(error.cause, error.draftContent);
        if (conflictError instanceof SourceRevisionConflictError) {
          sourceRevisionConflictRef.current = conflictError.conflict;
        }
        throw conflictError ?? error;
      }
      throw error;
    }

    if (mode === "direct") {
      void queryClient.invalidateQueries({
        queryKey: branchQueryKeys.list(projectId, generatedEntityAccessToken),
      });
    }
    // The completed save still advances its branch head. Apply editor updates
    // only while that save's branch is open.
    if (activeGeneratedSaveScope.current !== generatedSaveScope) return;
    if (mode === "direct" && result.revision) {
      setSourceSnapshot(result.content, result.revision);
    } else {
      setSourceContent(result.content);
    }
    setSourceIriIndex(new Map());
    iriPatternDetectedRef.current = false;
    setDetailRefreshKey((key) => key + 1);
    if (entity.entityType === "class") {
      // Stay on the class under review so the rest of its batch remains in view.
      addOptimisticNode(entity.iri, entity.label, entity.parentIri, { select: false });
    }
    setAcceptedSuggestionIris((prev) => new Set(prev).add(entity.iri));
  }, [
    isAnonymousProposalMode,
    isSuggestionMode,
    canWrite,
    projectId,
    activeBranch,
    generatedEntityAccessToken,
    project?.git_ontology_path,
    ontologyPrefix,
    ontologyNamespace,
    noteSavedSource,
    queueEntitySave,
    suggestionSession.startSession,
    suggestionSession.saveToSession,
    anonymousSuggestion.startSession,
    anonymousSuggestion.saveToSession,
    setSourceContent,
    setSourceSnapshot,
    setSourceIriIndex,
    queryClient,
    captureSourceConflict,
    generatedSaveScope,
    addOptimisticNode,
  ]);

  const getDirectSourceSnapshot = useCallback(async () => {
    const latest = latestSource.current;
    if (latest.scope === sourceDraftScope && latest.revision) {
      return { content: latest.content, revision: latest.revision, readAt: latest.readAt };
    }
    if (!activeBranch) throw new Error("No branch selected");

    const response = await revisionsApi.getFileAtVersion(
      projectId,
      activeBranch,
      session?.accessToken,
      project?.git_ontology_path,
    );
    setSourceSnapshot(response.content, response.revision);
    return { content: response.content, revision: response.revision, readAt: performance.now() };
  }, [activeBranch, project?.git_ontology_path, projectId, session?.accessToken, setSourceSnapshot, sourceDraftScope]);

  /** Change the source as it stands once earlier saves finish, then commit it. False if that changes nothing. */
  const saveEntityEdit = useCallback((edit: (source: string, readAt: number) => string | Promise<string>, commitMessage: string) => queueEntitySave(async () => {
    const snapshot = await getDirectSourceSnapshot();
    const content = await edit(snapshot.content, snapshot.readAt);
    if (content === snapshot.content) return false;
    const { commit_hash } = await saveDirectSource(content, commitMessage, snapshot.revision);
    noteSavedSource(content, commit_hash);
    // This save also committed any entities added since the last one. A draft
    // that holds nothing else is no longer unsaved.
    setSourceDrafts((current) => {
      if (current.get(sourceDraftScope)?.content !== snapshot.content) return current;
      const next = new Map(current);
      next.delete(sourceDraftScope);
      return next;
    });
    return true;
  }), [getDirectSourceSnapshot, noteSavedSource, queueEntitySave, saveDirectSource, setSourceDrafts, sourceDraftScope]);

  // Undoing a draft in Source also takes back the entities it added.
  const handleSourceDraftChange = useCallback((draft: SourceDraft | undefined) => {
    if (!draft && sourceDraft && sourceDraft.baseRevision === sourceRevision && sourceDraft.baseContent !== sourceContent) {
      setSourceContent(sourceDraft.baseContent);
      setSourceIriIndex(new Map());
      loadRootClasses();
    }
    setSourceDraft(draft);
  }, [sourceDraft, sourceRevision, sourceContent, setSourceContent, setSourceIriIndex, loadRootClasses, setSourceDraft]);

  const refreshAfterDirectEntitySave = useCallback(() => {
    setDetailRefreshKey((key) => key + 1);
    setSourceIriIndex(new Map());
    iriPatternDetectedRef.current = false;
    void queryClient.invalidateQueries({
      queryKey: branchQueryKeys.list(projectId, session?.accessToken),
    });
  }, [projectId, queryClient, session?.accessToken, setSourceIriIndex]);

  // Handle accepted child suggestion — persist first, then update the tree (D-07)
  const handleAddSuggestedChild = useCallback(async (
    iri: string,
    label: string,
    parentIri: string,
    suggestion?: AcceptedClassSuggestion,
  ) => {
    if (classAcceptanceLockedReasonRef.current) throw new Error(classAcceptanceLockedReasonRef.current);
    const { definition, ...provenance } = suggestion ?? {};
    await persistAcceptedGeneratedEntity({ iri, label, definition, parentIri, entityType: "class", provenance: provenance.model ? provenance : undefined });
  }, [persistAcceptedGeneratedEntity]);

  // Handle accepted sub-PROPERTY suggestion (B-1). Distinct from
  // handleAddSuggestedChild (classes): emits the correct OWL property rdf:type
  // and does NOT push a node into the class tree — properties live in the
  // property tree, which re-derives from the ontology source.
  const handleAddSuggestedProperty = useCallback((
    iri: string,
    label: string,
    parentIri: string,
    propertyType: "object" | "data" | "annotation" = "object",
    provenance?: AcceptedSuggestionProvenance,
  ) => {
    const entityType =
      propertyType === "data"
        ? "dataProperty"
        : propertyType === "annotation"
          ? "annotationProperty"
          : "objectProperty";

    return persistAcceptedGeneratedEntity({ iri, label, parentIri, entityType, provenance });
  }, [persistAcceptedGeneratedEntity]);

  // Handle copy IRI
  const handleCopyIri = useCallback(async (iri: string) => {
    try {
      await navigator.clipboard.writeText(iri);
      toast.success("IRI copied to clipboard");
    } catch {
      toast.error("Failed to copy IRI");
    }
  }, [toast]);

  // Handle delete class
  const handleDeleteClass = useCallback((iri: string, label: string) => {
    setDeleteTargetIri(iri);
    setDeleteTargetLabel(label);
    setDeleteDialogOpen(true);
  }, []);

  // Routes through source save, like form edits: the API serves no
  // project-scoped class DELETE, so the class's own statements are removed
  // from the Turtle text and committed via PUT /source under the revision guard.
  const handleDeleteConfirm = useCallback(async () => {
    if (!deleteTargetIri || !canWrite) return;

    // An unsaved draft goes with the class. Taken out first, so that a form closing
    // on it saves nothing, and put back if the class stays.
    const { getDraft, clearDraft, setDraft } = useDraftStore.getState();
    const deletedDraftKey = draftKey(projectId, activeBranch || "main", deleteTargetIri);
    const draft = getDraft(deletedDraftKey);
    if (draft) clearDraft(deletedDraftKey);

    // Optimistic removal
    removeOptimisticNode(deleteTargetIri);

    try {
      if (!session?.accessToken) throw new Error("Not authenticated");
      if (!activeBranch) throw new Error("No branch selected");

      await saveEntityEdit((source) => {
        const modifiedSource = removeClassFromTurtle(source, deleteTargetIri);
        if (modifiedSource === source) {
          throw new Error(
            `Could not find class "${deleteTargetIri}" in ontology source.`,
          );
        }
        return modifiedSource;
      }, `Delete class ${deleteTargetLabel}`);
      toast.success(`Deleted "${deleteTargetLabel}"`);
      // Reload tree to ensure consistency
      loadRootClasses();
      refreshAfterDirectEntitySave();
    } catch (err) {
      // A stale revision is captured by the source guard, which shows the
      // conflict recovery UI; the toast explains why the class came back.
      if (draft && !getDraft(deletedDraftKey)) setDraft(deletedDraftKey, draft);
      toast.error(
        "Failed to delete class",
        err instanceof Error ? err.message : "Unknown error"
      );
      // Reload tree to restore state
      loadRootClasses();
    }
  }, [projectId, deleteTargetIri, deleteTargetLabel, session?.accessToken, canWrite, activeBranch, removeOptimisticNode, toast, loadRootClasses, saveEntityEdit, refreshAfterDirectEntitySave]);

  // Handle update class (form-based editing)
  // Routes through source save: modifies the Turtle text and commits via PUT /source
  const handleUpdateClass = useCallback<UpdateClassHandler>(async (classIri, data, base) => {
    if (!canWrite) {
      throw new Error("Not authenticated");
    }
    if (!activeBranch) {
      throw new Error("No branch selected");
    }

    // Save via the source endpoint (the only project-level write path)
    let label = data.labels[0]?.value || getLocalName(classIri);
    if (!(await saveEntityEdit(async (source, readAt) => {
      // The revision check covers the source, not the form. A form loaded before this
      // source may miss a change that the source holds, and would undo it.
      if (!base || base.loadedAt >= readAt) return updateClassInTurtle(source, classIri, data);
      const merged = base.rebase(await projectOntologyApi.getClassDetail(projectId, classIri, session?.accessToken, activeBranch));
      label = merged.labels[0]?.value || label;
      return updateClassInTurtle(source, classIri, merged);
    }, `Update class ${label}`))) return;
    toast.success(`Updated "${label}"`);

    // Update the tree node label in-place (preserves expansion state)
    updateNodeLabel(classIri, label);
    refreshAfterDirectEntitySave();
  }, [canWrite, activeBranch, projectId, session?.accessToken, toast, updateNodeLabel, saveEntityEdit, refreshAfterDirectEntitySave]);

  // Handle update property (form-based editing)
  const handleUpdateProperty = useCallback(async (propertyIri: string, data: TurtlePropertyUpdateData) => {
    if (!canWrite) {
      throw new Error("Not authenticated");
    }
    if (!activeBranch) {
      throw new Error("No branch selected");
    }

    const label = data.labels[0]?.value || getLocalName(propertyIri);
    if (!(await saveEntityEdit((source) => updatePropertyInTurtle(source, propertyIri, data), `Update property ${label}`))) return;
    toast.success(`Updated "${label}"`);
    refreshAfterDirectEntitySave();
  }, [canWrite, activeBranch, toast, saveEntityEdit, refreshAfterDirectEntitySave]);

  // Handle update individual (form-based editing)
  const handleUpdateIndividual = useCallback(async (individualIri: string, data: TurtleIndividualUpdateData) => {
    if (!canWrite) {
      throw new Error("Not authenticated");
    }
    if (!activeBranch) {
      throw new Error("No branch selected");
    }

    const label = data.labels[0]?.value || getLocalName(individualIri);
    if (!(await saveEntityEdit((source) => updateIndividualInTurtle(source, individualIri, data), `Update individual ${label}`))) return;
    toast.success(`Updated "${label}"`);
    refreshAfterDirectEntitySave();
  }, [canWrite, activeBranch, toast, saveEntityEdit, refreshAfterDirectEntitySave]);

  // Handle suggestion-mode updates
  // Instead of directly committing, sends modified source to the suggestion branch
  const handleSuggestClassUpdate = useCallback(async (classIri: string, data: ClassUpdatePayload) => {
    const label = data.labels[0]?.value || getLocalName(classIri);
    if (!(await saveSuggestedEdit((source) => updateClassInTurtle(source, classIri, data), classIri, label))) return;
    toast.success(`Suggested update to "${label}"`);
    updateNodeLabel(classIri, label);
    setDetailRefreshKey((k) => k + 1);
  }, [saveSuggestedEdit, toast, updateNodeLabel]);

  const handleSuggestPropertyUpdate = useCallback(async (propertyIri: string, data: TurtlePropertyUpdateData) => {
    const label = data.labels[0]?.value || getLocalName(propertyIri);
    if (!(await saveSuggestedEdit((source) => updatePropertyInTurtle(source, propertyIri, data), propertyIri, label))) return;
    toast.success(`Suggested update to "${label}"`);
    setDetailRefreshKey((k) => k + 1);
  }, [saveSuggestedEdit, toast]);

  const handleSuggestIndividualUpdate = useCallback(async (individualIri: string, data: TurtleIndividualUpdateData) => {
    const label = data.labels[0]?.value || getLocalName(individualIri);
    if (!(await saveSuggestedEdit((source) => updateIndividualInTurtle(source, individualIri, data), individualIri, label))) return;
    toast.success(`Suggested update to "${label}"`);
    setDetailRefreshKey((k) => k + 1);
  }, [saveSuggestedEdit, toast]);

  // Anonymous proposal saves route through anonymousSuggestion.saveToSession()
  // instead of any commit path. Every entity kind shares this helper so no
  // form edit made while proposing can reach a direct base-branch write.
  const saveAnonymousProposal = useCallback(async (
    entityIri: string,
    label: string,
    modify: (source: string) => string,
    options: { updateTreeLabel?: boolean } = {},
  ) => {
    if (!activeBranch && !anonymousSuggestion.branch) {
      throw new Error("No branch selected");
    }

    const changed = await queueEntitySave(async () => {
      // Ensure session exists before saving
      if (!anonymousSuggestion.sessionId) {
        await anonymousSuggestion.startSession();
      }

      // Load source from the anonymous suggestion branch (or current active branch as fallback)
      const branchToLoad = anonymousSuggestion.branch || activeBranch;
      const latest = latestSource.current;
      let source = latest.scope === sourceDraftScope ? latest.content : "";
      if (!source) {
        const response = await revisionsApi.getFileAtVersion(
          projectId,
          branchToLoad!,
          undefined, // no Bearer token needed for anonymous
          project?.git_ontology_path,
        );
        source = response.content;
      }

      const modifiedSource = modify(source);
      if (modifiedSource === source) return false;

      const saved = await anonymousSuggestion.saveToSession(modifiedSource, entityIri, label);
      if (!saved) {
        // The save failed (errors already toast via onError). Do NOT report success or update local state for a
        // change that never reached the session branch. Throwing keeps the
        // author's draft: returning would tell the form it was saved.
        const reason = "A previous save was still in progress or the save failed — please retry.";
        toast.error("Change not saved", reason);
        throw new Error(reason);
      }

      noteSavedSource(modifiedSource);
      setSourceContent(modifiedSource);
      return true;
    });
    if (!changed) return;
    toast.success(`Proposed update to "${label}"`);
    if (options.updateTreeLabel) updateNodeLabel(entityIri, label);
    setDetailRefreshKey((k) => k + 1);
    setSourceIriIndex(new Map());
    iriPatternDetectedRef.current = false;
  }, [activeBranch, anonymousSuggestion, projectId, project?.git_ontology_path, sourceDraftScope, noteSavedSource, queueEntitySave, toast, updateNodeLabel, setSourceContent, setSourceIriIndex]);

  const handleAnonymousClassUpdate = useCallback(
    (classIri: string, data: ClassUpdatePayload) =>
      saveAnonymousProposal(
        classIri,
        data.labels[0]?.value || getLocalName(classIri),
        (source) => updateClassInTurtle(source, classIri, data),
        { updateTreeLabel: true },
      ),
    [saveAnonymousProposal],
  );

  const handleAnonymousPropertyUpdate = useCallback(
    (propertyIri: string, data: TurtlePropertyUpdateData) =>
      saveAnonymousProposal(
        propertyIri,
        data.labels[0]?.value || getLocalName(propertyIri),
        (source) => updatePropertyInTurtle(source, propertyIri, data),
      ),
    [saveAnonymousProposal],
  );

  const handleAnonymousIndividualUpdate = useCallback(
    (individualIri: string, data: TurtleIndividualUpdateData) =>
      saveAnonymousProposal(
        individualIri,
        data.labels[0]?.value || getLocalName(individualIri),
        (source) => updateIndividualInTurtle(source, individualIri, data),
      ),
    [saveAnonymousProposal],
  );

  // Handle anonymous proposal "Propose Edit" button click
  const handleProposeEdit = useCallback(async () => {
    if (!anonymousSuggestion.isActive) {
      await anonymousSuggestion.startSession();
    }
    // After session starts, isAnonymousProposalMode becomes true (canPropose && isActive),
    // which re-renders ClassDetailPanel with canEdit=true allowing form editing
  }, [anonymousSuggestion]);

  // `?propose=1` is the viewer's "Suggest an edit" entry point: once the
  // project and session state settle, start the anonymous proposal session
  // exactly as the "Propose Edit" button would, then drop the one-shot param
  // (keeping ?classIri= and the rest). Waiting for the session status keeps
  // a signed-in editor from briefly looking anonymous and starting a session.
  const proposeRequested = searchParams.get("propose") === "1";
  const proposeConsumedRef = useRef(false);
  useEffect(() => {
    if (!proposeRequested || proposeConsumedRef.current) return;
    if (isLoading || status === "loading" || !project) return;
    proposeConsumedRef.current = true;
    const next = new URLSearchParams(searchParamsString);
    next.delete("propose");
    const qs = next.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname);
    if (canPropose && !anonymousSuggestion.isActive) {
      void handleProposeEdit();
    }
  }, [proposeRequested, isLoading, status, project, canPropose, anonymousSuggestion.isActive, handleProposeEdit, searchParamsString, router, pathname]);

  // A form saves when the author leaves it, so its last edit may still be
  // waiting. A submission without that edit would be missing it silently.
  const submitAfterSaving = useCallback(async (openDialog: () => void) => {
    if (await saveOpenForms()) openDialog();
    else toast.error("Your last edit is not saved yet", "Check the open form, then submit again.");
  }, [toast]);

  // Handle "Submit Proposal" — called by CreditModal for EVERY exit path
  // (save / skip / dismiss). The honeypot value is forwarded verbatim so the
  // server-side control (filled honeypot -> silent fake success) actually
  // receives the bot signal (PR-7 /ce:review BLOCKER fix).
  const handleAnonymousSubmit = useCallback(async (
    name: string | null,
    email: string | null,
    website: string = "",
    note?: string,
  ) => {
    setCreditModalOpen(false);
    // The optional reviewer note becomes the submission summary; CreditModal
    // omits it entirely when empty, so the API never receives a blank summary.
    await anonymousSuggestion.submitSession(note || undefined, name ?? undefined, email ?? undefined, website);
  }, [anonymousSuggestion]);

  // Where to read a class from while proposing changes: the session's branch
  // once it holds a save. Every class save rewrites all of the class's values,
  // so values read from the base branch would undo what was already suggested.
  const classSourceBranch = isAnonymousProposalMode && anonymousSuggestion.branch
    ? anonymousSuggestion.branch
    : isSuggestionMode && suggestionSession.changesCount > 0 && suggestionSession.branch
    ? suggestionSession.branch
    : activeBranch;

  // Handle drag-and-drop reparent class
  // Fetches full class detail, modifies parent_iris, then routes through the appropriate save handler
  const handleReparentClass = useCallback<ReparentHandler>(async (classIri, _oldParentIris, newParentIris, mode, restoreParentIris) => {
    if (!isAnonymousProposalMode && !isSuggestionMode && !canWrite) throw new Error("Not authenticated");
    if (isSuggestionMode && !session?.accessToken) throw new Error("Not authenticated");

    // An edit to this class may still be saving, and the detail must include it.
    await queueEntitySave(async () => {});

    // Fetch the full class detail to get authoritative parent_iris
    const detail = await projectOntologyApi.getClassDetail(projectId, classIri, session?.accessToken, classSourceBranch);

    // Build new parent list based on mode
    let updatedParentIris: string[];
    if (restoreParentIris) {
      updatedParentIris = restoreParentIris;
    } else if (newParentIris.length === 0) {
      // Dropped on root zone — remove all parents
      updatedParentIris = [];
    } else if (mode === "add") {
      // Add mode — keep existing, add new (deduplicated)
      const parentSet = new Set(detail.parent_iris);
      for (const iri of newParentIris) parentSet.add(iri);
      updatedParentIris = [...parentSet];
    } else {
      // Move mode — replace old tree parent with new
      const oldTreeParent = _oldParentIris[0] || null;
      if (oldTreeParent && detail.parent_iris.includes(oldTreeParent)) {
        updatedParentIris = detail.parent_iris.map((p) =>
          p === oldTreeParent ? newParentIris[0] : p,
        );
      } else {
        // Old parent not in actual parents (e.g., node was at root) — just add new
        updatedParentIris = [...detail.parent_iris, ...newParentIris];
      }
      // Deduplicate
      updatedParentIris = [...new Set(updatedParentIris)];
    }

    // The tree checks only the rows it has loaded, so a class can look like a
    // free place to drop while it sits below the moved class out of sight.
    const parentsOf = (iri: string) =>
      projectOntologyApi.getClassDetail(projectId, iri, session?.accessToken, classSourceBranch).then(
        ({ parent_iris }) => parent_iris,
        (error) => {
          // A class from another ontology has no detail here, so no parents to follow.
          if (error instanceof ApiError && error.status === 404) return [];
          throw error;
        },
      );
    // An undo gives back parents the class had, so it needs no check.
    for (const parent of restoreParentIris ? [] : updatedParentIris) {
      if (!detail.parent_iris.includes(parent) && await isSameOrDescendant(parent, classIri, parentsOf)) {
        throw new Error("A class cannot move below itself. Choose a class outside its own subclasses.");
      }
    }

    // Build ClassUpdatePayload from the fetched detail
    const payload: ClassUpdatePayload = {
      labels: detail.labels,
      comments: detail.comments,
      parent_iris: updatedParentIris,
      annotations: detail.annotations.map((a) => ({
        property_iri: a.property_iri,
        values: a.values,
      })),
      deprecated: detail.deprecated,
      equivalent_iris: detail.equivalent_iris ?? undefined,
      disjoint_iris: detail.disjoint_iris ?? undefined,
    };

    // Route through the appropriate save handler
    const saveHandler = isAnonymousProposalMode
      ? handleAnonymousClassUpdate
      : isSuggestionMode
      ? handleSuggestClassUpdate
      : handleUpdateClass;
    await saveHandler(classIri, payload);
    return detail.parent_iris;
  }, [session, canWrite, projectId, classSourceBranch, isAnonymousProposalMode, isSuggestionMode, queueEntitySave, handleUpdateClass, handleSuggestClassUpdate, handleAnonymousClassUpdate]);

  // Handle branch change
  const handleBranchChange = useCallback((branchName: string) => {
    if (branchName === activeBranch) return;
    // Initial synchronization must preserve a resumed session.
    if (activeBranch && suggestionSession.isActive) {
      suggestionSession.discardSession();
    }
    setActiveBranch(branchName);
    resetSourceState();
    // Merge into existing search params instead of replacing — BranchSelector
    // fires this on mount, and replacing would wipe ?classIri= / ?propertyIri=
    // / ?individualIri= / ?resumeSession= that the page also depends on.
    const next = new URLSearchParams(searchParamsString);
    next.set("branch", branchName);
    const qs = next.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname);
  }, [activeBranch, pathname, router, suggestionSession, resetSourceState, searchParamsString]);

  // --- Review mode (diff review inside the editor) ---
  const reviewState = useMemo(() => readReviewParams(new URLSearchParams(searchParamsString)), [searchParamsString]);
  const reviewActive = reviewState.active;
  const reviewActions = useRef<ReviewActions | null>(null);
  const [reviewBranch, setReviewBranch] = useState<string>();
  // The review provider writes the URL itself, so this only points the editor at the branch.
  const switchBranchForReview = useCallback((branchName: string) => {
    // Review's code can load after the tree has opened a link's class; entering keeps that class.
    carriedSelectionRef.current = selectedIri && branchName === reviewState.head ? { iri: selectedIri, branch: branchName } : null;
    setActiveBranch(branchName);
    resetSourceState();
    // The branch selector follows through `requestedBranch`.
    setReviewBranch(branchName);
  }, [resetSourceState, selectedIri, reviewState.head]);
  const navigateForReview = useCallback((iri: string, type?: string) => {
    entityNavigationRef.current?.(iri, type);
  }, []);
  const setReviewView = useCallback((view: "tree" | "graph") => {
    const next = writeReviewParams(new URLSearchParams(searchParamsString), { view });
    router.replace(`${pathname}?${next}`, { scroll: false });
  }, [searchParamsString, router, pathname]);
  const reviewView = reviewActive ? (reviewState.view === "graph" ? "graph" : "tree") : undefined;

  // --- Keyboard shortcuts ---
  const keyboardShortcuts = useMemo((): ShortcutDefinition[] => [
    {
      id: "save",
      key: "s",
      modifiers: { ctrl: true },
      description: "Finish editing the focused field",
      category: "Editing",
      action: () => {
        // Ordinary editing is off in review; the key still does not reach the browser.
        if (reviewActive) return;
        // Trigger a blur on active element to flush auto-save drafts
        if (document.activeElement instanceof HTMLElement) {
          document.activeElement.blur();
        }
      },
      global: true,
      ignoreWhenEditorFocused: true,
    },
    ...(canSuggest ? [{
      id: "add-entity",
      key: "n",
      modifiers: { ctrl: true },
      description: "Add new entity",
      category: "Editing",
      action: () => { if (!reviewActive) handleAddEntity(); },
      global: true,
    }] : []),
    // Review shortcuts fire only in review mode and never while typing in a field.
    ...([
      ["review-next", "j", "Next undecided change", "next"],
      ["review-previous", "k", "Previous undecided change", "previous"],
      ["review-accept", "a", "Accept current change", "accept"],
      ["review-reject", "r", "Reject current change", "reject"],
    ] as const).map(([id, key, description, action]): ShortcutDefinition => ({
      id, key, description,
      category: "Review",
      action: () => reviewActions.current?.[action](),
      ignoreWhenEditorFocused: true,
      shouldFire: () => reviewActive && reviewActions.current !== null && !document.querySelector('[role="dialog"]'),
    })),
    {
      id: "help",
      key: "?",
      description: "Show keyboard shortcuts",
      category: "General",
      action: () => setShortcutDialogOpen(true),
    },
    {
      id: "escape",
      key: "Escape",
      description: "Close topmost overlay",
      category: "General",
      action: () => {
        if (shortcutDialogOpen) {
          setShortcutDialogOpen(false);
        } else if (showHistory) {
          setShowHistory(false);
        }
      },
      global: true,
      ignoreWhenEditorFocused: false,
    },
    // Suggestion curation shortcuts (D-16). Only registered when the project
    // has LLM access, and each is gated (shouldFire) on a suggestion card
    // actually owning focus — so a bare Enter/Delete/e never hijacks a focused
    // button/link elsewhere in the editor (H-1).
    ...(canUseLLM ? [
      {
        id: "suggestion-accept",
        key: "Enter",
        description: "Accept focused suggestion",
        category: "Suggestions",
        shouldFire: suggestionCardHasFocus,
        action: () => {
          const focused = document.activeElement?.closest('[role="listitem"]');
          if (focused) {
            const acceptBtn = focused.querySelector('[aria-label="Accept suggestion"]') as HTMLButtonElement | null;
            acceptBtn?.click();
          }
        },
      },
      {
        id: "suggestion-reject",
        key: "Delete",
        description: "Reject focused suggestion",
        category: "Suggestions",
        shouldFire: suggestionCardHasFocus,
        action: () => {
          const focused = document.activeElement?.closest('[role="listitem"]');
          if (focused) {
            const rejectBtn = focused.querySelector('[aria-label="Reject suggestion"]') as HTMLButtonElement | null;
            rejectBtn?.click();
          }
        },
      },
      {
        id: "suggestion-edit",
        key: "e",
        description: "Edit focused suggestion",
        category: "Suggestions",
        shouldFire: suggestionCardHasFocus,
        action: () => {
          const focused = document.activeElement?.closest('[role="listitem"]');
          if (focused) {
            const editBtn = focused.querySelector('[aria-label="Edit suggestion before accepting"]') as HTMLButtonElement | null;
            editBtn?.click();
          }
        },
      },
    ] : []),
  ], [handleAddEntity, shortcutDialogOpen, showHistory, canSuggest, canUseLLM, reviewActive]);

  useKeyboardShortcuts(keyboardShortcuts);

  // --- Render ---

  if (isLoading || isRetiredRedirecting || (status === "loading" && authMode === "required")) {
    return (
      <>
        <Header />
        <main id="main-content" className="min-h-[calc(100vh-4rem)] bg-slate-50 dark:bg-slate-900">
          <div role="status" className="flex h-[calc(100vh-4rem)] flex-col items-center justify-center gap-3">
            <div aria-hidden="true" className="h-8 w-8 animate-spin rounded-full border-4 border-primary-200 border-t-primary-600 motion-reduce:animate-none" />
            <p className="text-sm text-slate-600 dark:text-slate-400">
              {isRetiredRedirecting ? "Opening the current project…" : status === "loading" && authMode === "required" ? "Checking your session…" : "Loading editor…"}
            </p>
          </div>
        </main>
      </>
    );
  }

  if (error || !project) {
    return (
      <>
        <Header />
        <main id="main-content" className="min-h-[calc(100vh-4rem)] bg-slate-50 dark:bg-slate-900">
          <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6 lg:px-8">
            <Link
              href="/"
              className="mb-6 inline-flex items-center gap-2 text-sm text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
            >
              <ArrowLeft className="h-4 w-4" />
              Back to projects
            </Link>
            <div className="rounded-lg border border-red-200 bg-red-50 p-8 text-center dark:border-red-900/50 dark:bg-red-900/20">
              <h2 className="text-xl font-semibold text-red-700 dark:text-red-400">
                {errorKind === "private-403" && !showAuthUI
                  ? "This is a private project"
                  : error || "Project not found"}
              </h2>
              {errorKind === "private-403" && !showAuthUI && (
                <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
                  Sign-in is unavailable in this configuration, so private projects can&apos;t be opened here.
                </p>
              )}
              <div className="mt-4 flex items-center justify-center gap-3">
                {errorKind === "private-403" && showAuthUI && (
                  <Button onClick={() => signIn("zitadel", { callbackUrl: window.location.href })} className="gap-2">
                    <LogIn className="h-4 w-4" />
                    Sign In
                  </Button>
                )}
                <Link href="/">
                  <Button variant="outline">Back to Projects</Button>
                </Link>
              </div>
            </div>
          </div>
        </main>
      </>
    );
  }

  // Auth guard: redirect unauthenticated or unauthorized users to the viewer —
  // UNLESS anonymous proposal mode applies (AUTH_MODE != required + public
  // project): those users are this page's audience in propose mode (PR-7).
  // Anonymous visitors can propose on public projects in provider-less modes.
  // A member who can only read stays for review: review mode is read-only for them.
  if (((status === "unauthenticated" && !hasValidAccess) || (project && !canSuggest && !reviewActive)) && !canPropose) {
    router.replace(`/projects/${projectId}`);
    return (
      <>
        <Header />
        <main id="main-content" className="min-h-[calc(100vh-4rem)] bg-slate-50 dark:bg-slate-900">
          <div role="status" className="flex h-[calc(100vh-4rem)] flex-col items-center justify-center gap-3">
            <div aria-hidden="true" className="h-8 w-8 animate-spin rounded-full border-4 border-primary-200 border-t-primary-600 motion-reduce:animate-none" />
            <p className="text-sm text-slate-600 dark:text-slate-400">Opening project viewer…</p>
          </div>
        </main>
      </>
    );
  }

  if (!hasOntology) {
    return (
      <>
        <Header />
        <main id="main-content" className="min-h-[calc(100vh-4rem)] bg-slate-100 dark:bg-slate-900">
          <div className="border-b border-slate-200 bg-white px-4 py-3 dark:border-slate-700 dark:bg-slate-800">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-4">
                <Link
                  href={`/projects/${projectId}`}
                  className="flex items-center gap-2 text-sm text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
                >
                  <ArrowLeft className="h-4 w-4" />
                  Back
                </Link>
                <div className="h-5 w-px bg-slate-200 dark:bg-slate-700" />
                <h1 className="font-semibold text-slate-900 dark:text-white">{project.name}</h1>
              </div>
              {canManage && !settingsUnavailable && (
                <Link href={`/projects/${projectId}/settings`}>
                  <Button variant="ghost" size="sm" title="Project settings" className="text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white">
                    <Settings className="h-4 w-4" />
                  </Button>
                </Link>
              )}
            </div>
          </div>
          <NoOntologyFileEmptyState projectId={projectId} settingsAvailable={!settingsUnavailable} canManage={canManage} />
        </main>
      </>
    );
  }

  return (
    <BranchProvider projectId={projectId} accessToken={session?.accessToken} initialBranch={initialBranch} adoptedBranch={suggestionSession.isResumed ? suggestionSession.branch ?? undefined : undefined}>
      <ReviewModeProvider
        projectId={projectId}
        accessToken={session?.accessToken}
        sessionStatus={status}
        userId={session?.user?.id ?? session?.user?.email ?? undefined}
        userRole={project?.user_role}
        ontologyPath={project?.git_ontology_path ?? undefined}
        activeBranch={activeBranch}
        onSwitchBranch={switchBranchForReview}
        onNavigate={navigateForReview}
        actionsRef={reviewActions}
      >
      <Header />
      <main id="main-content" className="min-h-[calc(100vh-4rem)] bg-slate-100 dark:bg-slate-900 md:flex md:h-[calc(100vh-4rem-1px)] md:min-h-0 md:flex-col md:overflow-hidden">
        {sourceRevisionConflict && (
          <SourceRevisionConflictBanner
            conflict={sourceRevisionConflict}
            isLoadingLatest={isLoadingLatest}
            onLoadLatest={handleLoadLatest}
          />
        )}
        {/* Editor Header — one row on desktop; on phones it wraps and keeps
            only the controls a proposer needs (desktop-only tools hide). */}
        <div className="border-b border-slate-200 bg-white px-4 py-3 max-md:px-3 max-md:py-2 dark:border-slate-700 dark:bg-slate-800">
          <div
            data-testid="editor-header-row"
            className="flex flex-wrap items-center justify-between gap-y-2"
          >
            <div className="flex min-w-0 flex-wrap items-center gap-4 max-md:w-full max-md:gap-2">
              <h1
                title={project.name}
                className="font-semibold text-slate-900 max-md:min-w-0 max-md:flex-1 max-md:truncate dark:text-white"
              >
                {project.name}
              </h1>
              <ClassCount total={totalClasses} className="text-sm text-slate-500 max-md:text-xs dark:text-slate-400" />
              {/* Viewer / Editor switcher */}
              <ViewerEditorSwitcher projectId={projectId} />
              {/* Standard / Developer mode switcher — stays on phones so a stored Developer preference is never a dead end */}
              <ModeSwitcher />
              {/* Suggestion mode indicator */}
              {isSuggestionMode && (
                <span className="flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-700 dark:bg-amber-900/30 dark:text-amber-400">
                  <Lightbulb className="h-3 w-3" />
                  Suggesting
                </span>
              )}

              {/* Anonymous proposal mode indicator */}
              {isAnonymousProposalMode && (
                <span className="flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400">
                  <Pencil className="h-3 w-3" />
                  Proposing
                </span>
              )}

              {/* Sign-in CTA for unauthenticated users (only when an identity provider is active) */}
              {!hasValidAccess && showAuthUI && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => signIn("zitadel", { callbackUrl: window.location.href })}
                  className="gap-1 rounded-full bg-primary-50 px-3 py-1 text-xs font-medium text-primary-700 hover:bg-primary-100 dark:bg-primary-900/20 dark:text-primary-400 dark:hover:bg-primary-900/30"
                >
                  <LogIn className="h-3 w-3" />
                  Sign in to edit
                </Button>
              )}
            </div>
            <div className="flex min-w-0 flex-wrap items-center gap-2 max-md:w-full">
              {/* Submit Suggestions button */}
              {canEditSuggestion && suggestionSession.changesCount > 0 && (
                <Button
                  variant="primary"
                  size="sm"
                  className="gap-2 bg-amber-600 hover:bg-amber-700"
                  onClick={() => void submitAfterSaving(() => setSubmitDialogOpen(true))}
                  disabled={suggestionSession.status === "saving" || suggestionSession.status === "submitting"}
                >
                  <Lightbulb className="h-4 w-4" />
                  {suggestionSession.isResumed ? "Resubmit Suggestions" : "Submit Suggestions"}
                  <span className="rounded-full bg-amber-500/30 px-1.5 py-0.5 text-xs">
                    {suggestionSession.changesCount}
                  </span>
                </Button>
              )}

              {/* Submit Proposal button (anonymous mode) */}
              {isAnonymousProposalMode && anonymousSuggestion.changesCount > 0 && (
                <Button
                  variant="primary"
                  size="sm"
                  className="gap-2 bg-emerald-600 hover:bg-emerald-700 max-md:min-h-11 max-md:flex-1 max-md:justify-center"
                  onClick={() => void submitAfterSaving(() => setCreditModalOpen(true))}
                >
                  <Pencil className="h-4 w-4" />
                  Submit Proposal
                  <span className="rounded-full bg-emerald-500/30 px-1.5 py-0.5 text-xs">
                    {anonymousSuggestion.changesCount}
                  </span>
                </Button>
              )}

              {/* Discard Proposal button (anonymous mode) */}
              {isAnonymousProposalMode && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="gap-2 text-red-600 hover:text-red-700 max-md:min-h-11 dark:text-red-400 dark:hover:text-red-300"
                  onClick={() => setDiscardProposalConfirmOpen(true)}
                >
                  Discard
                </Button>
              )}

              {/* Suggestions link */}
              {isSuggestionMode && (
                <Link href={`/projects/${projectId}/suggestions`}>
                  <Button variant="ghost" size="sm" className="gap-2 text-amber-700 dark:text-amber-400">
                    <Lightbulb className="h-4 w-4" />
                    <span className="max-sm:sr-only">My Suggestions</span>
                  </Button>
                </Link>
              )}

              {/* Review Suggestions link (editors/admins only) */}
              {canEdit && pendingSuggestionCount > 0 && (
                <Link href={`/projects/${projectId}/suggestions/review`}>
                  <Button variant="ghost" size="sm" className="gap-2">
                    <Eye className="h-4 w-4" />
                    <span className="max-sm:sr-only">Review</span>
                    <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-xs font-medium text-amber-700 dark:bg-amber-900/30 dark:text-amber-400">
                      {pendingSuggestionCount}
                    </span>
                  </Button>
                </Link>
              )}

              {/* Tools an anonymous proposer doesn't need: `contents` keeps the
                  desktop flex layout unchanged while phones drop them as one
                  group. Signed-in users keep them (the row wraps). */}
              <div className={hasValidAccess ? "contents" : "contents max-md:hidden"}>
                {/* WebSocket Connection Status */}
                <div className="flex items-center gap-1">
                  <ConnectionStatus
                    state={connectionStatus}
                    purpose={wsPurpose}
                    endpoint={wsEndpoint}
                  />
                </div>

                {/* Branch Selector */}
                <BranchSelector onBranchChange={handleBranchChange} canCreateBranch={canEdit} readOnly={!hasValidAccess} requestedBranch={reviewBranch} lockedReason={reviewActive ? "Exit review to switch branches" : undefined} />
              </div>

              {/* Share */}
              <ShareButton
                projectId={projectId}
                selectedIri={selectedIri}
                selectedLabel={selectedNodeFallback?.label}
              />

              <div className={hasValidAccess ? "contents" : "contents max-md:hidden"}>
                {/* History Button */}
                <HistoryButton onClick={() => setShowHistory(!showHistory)} isOpen={showHistory} />

                {/* Remote Sync Status (auth-only) */}
                {hasValidAccess && (
                  <RemoteSyncIndicator
                    projectId={projectId}
                    accessToken={session?.accessToken}
                    canManage={canManage}
                  />
                )}

                {/* Normalization Status (auth-only) */}
                {hasValidAccess && normalizationStatus?.needs_normalization && (
                  <Link href={`/projects/${projectId}/settings#normalization`}>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="gap-2 text-amber-600 hover:text-amber-700 dark:text-amber-400 dark:hover:text-amber-300"
                      title="Ontology normalization recommended"
                    >
                      <RefreshCw className="h-4 w-4" />
                      <span className="max-sm:sr-only">Normalize</span>
                    </Button>
                  </Link>
                )}

                {/* Health Check */}
                <Button
                  variant={showHealthCheck ? "secondary" : "ghost"}
                  size="sm"
                  onClick={() => setShowHealthCheck(!showHealthCheck)}
                  className="gap-2"
                >
                  <Activity className="h-4 w-4" />
                  <span className="max-sm:sr-only">Health</span>
                  {lintSummary && lintSummary.total_issues > 0 && (
                    <span className={`rounded-full px-1.5 py-0.5 text-xs font-medium ${
                      lintSummary.error_count > 0
                        ? "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400"
                        : lintSummary.warning_count > 0
                        ? "bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400"
                        : "bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400"
                    }`}>
                      {lintSummary.total_issues}
                    </span>
                  )}
                </Button>

                {/* PR Link */}
                <Link href={`/projects/${projectId}/pull-requests`}>
                  <Button variant="ghost" size="sm" className="gap-2">
                    <GitPullRequest className="h-4 w-4" />
                    <span className="max-sm:sr-only">PRs</span>
                    {openPRCount > 0 && (
                      <span className="rounded-full bg-primary-100 px-1.5 py-0.5 text-xs font-medium text-primary-700 dark:bg-primary-900/30 dark:text-primary-400">
                        {openPRCount}
                      </span>
                    )}
                  </Button>
                </Link>
              </div>

              <Button
                variant="ghost"
                size="sm"
                onClick={() => setShortcutDialogOpen(true)}
                aria-label="Keyboard shortcuts"
                className="gap-2"
              >
                <Keyboard aria-hidden="true" className="h-4 w-4" />
                <span className="hidden lg:inline">Shortcuts</span>
              </Button>

              {canManage && !settingsUnavailable && (
                <Link href={`/projects/${projectId}/settings`}>
                  <Button variant="ghost" size="sm" title="Project settings" className="text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white">
                    <Settings className="h-4 w-4" />
                  </Button>
                </Link>
              )}
            </div>
          </div>
        </div>

        {isResumeReadOnly && (
          <ResumeFailureBanner
            key={resumeSessionParam}
            error={suggestionSession.error}
            suggestionsHref={`/projects/${projectId}/suggestions`}
            onRetry={suggestionSession.retryResume}
          />
        )}

        {/* Review bar — present only in review mode; the panes below give up its height. */}
        {reviewActive && <ReviewBarSlot />}

        {/* Main Editor Layout — mode-dependent */}
        {/* Phones: the page itself scrolls instead of fixed-height panes. */}
        {/* The panes take what the header rows and the review bar leave, however those wrap. */}
        <div className="relative flex max-md:h-auto max-md:min-h-[calc(100dvh-4rem)] md:min-h-0 md:flex-1">
          <div className="flex-1 flex min-w-0 overflow-hidden max-md:overflow-visible">
            {editorMode === "developer" ? (
              <div className="flex min-w-0 flex-1 flex-col">
                <DeveloperEditorLayout
                  projectId={projectId}
                  accessToken={session?.accessToken}
                  userId={session?.user?.id}
                  activeBranch={isAnonymousProposalMode && anonymousSuggestion.branch ? anonymousSuggestion.branch : activeBranch}
                  classSourceBranch={reviewActive ? undefined : classSourceBranch}
                  canEdit={reviewActive ? false : isAnonymousProposalMode ? true : !!canEdit}
                  reviewView={reviewView}
                  onReviewViewChange={setReviewView}
                  userRole={project?.user_role}
                  entityNavigationRef={entityNavigationRef}
                  canSuggest={!reviewActive && !!canSuggest && !isResumeReadOnly}
                  trustGate={trustGate}
                  isSuggestionMode={!reviewActive && (isAnonymousProposalMode || canEditSuggestion)}
                  nodes={nodes}
                  isTreeLoading={isTreeLoading}
                  treeError={treeError}
                  selectedIri={selectedIri}
                  selectNode={selectNode}
                  expandNode={expandNode}
                  collapseNode={collapseNode}
                  expandOneLevel={expandOneLevel}
                  expandAllFully={expandAllFully}
                  collapseAll={collapseAll}
                  collapseOneLevel={collapseOneLevel}
                  hasExpandableNodes={hasExpandableNodes}
                  hasExpandedNodes={hasExpandedNodes}
                  isExpandingAll={isExpandingAll}
                  navigateToNode={navigateToNode}
                  sourceContent={sourceContent}
                  isSourceReady={viewer.isSourceReady}
                  sourceScope={viewer.sourceScope}
                  sourceFilePath={project?.git_ontology_path}
                  setSourceContent={setSourceContent as (content: string | ((prev: string) => string)) => void}
                  isLoadingSource={isLoadingSource}
                  sourceError={sourceError}
                  isPreloading={isPreloading}
                  loadSourceContent={loadSourceContent}
                  sourceIriIndex={sourceIriIndex}
                  pendingScrollIri={pendingScrollIri}
                  setPendingScrollIri={setPendingScrollIri}
                  sourceEditorRef={sourceEditorRef}
                  sourceRevision={sourceRevision}
                  sourceDraft={sourceDraft}
                  onSourceDraftChange={handleSourceDraftChange}
                  onSaveSource={handleSaveSource}
                  onAddEntity={handleAddEntity}
                  onDeleteClass={handleDeleteClass}
                  onCopyIri={handleCopyIri}
                  selectedNodeFallback={selectedNodeFallback}
                  onUpdateClass={
                    isAnonymousProposalMode
                      ? handleAnonymousClassUpdate
                      : isSuggestionMode
                      ? handleSuggestClassUpdate
                      : handleUpdateClass
                  }
                  detailRefreshKey={detailRefreshKey}
                  onUpdateProperty={
                    isAnonymousProposalMode
                      ? handleAnonymousPropertyUpdate
                      : isSuggestionMode
                      ? handleSuggestPropertyUpdate
                      : handleUpdateProperty
                  }
                  onUpdateIndividual={
                    isAnonymousProposalMode
                      ? handleAnonymousIndividualUpdate
                      : isSuggestionMode
                      ? handleSuggestIndividualUpdate
                      : handleUpdateIndividual
                  }
                  onReparentClass={handleReparentClass}
                  reparentOptimistic={reparentOptimistic}
                  rollbackReparent={rollbackReparent}
                  showSignInToEdit={!reviewActive && !hasValidAccess && showAuthUI && !canPropose}
                  onSignInToEdit={() => signIn("zitadel", { callbackUrl: window.location.href })}
                  canPropose={canPropose && !isAnonymousProposalMode && !reviewActive}
                  onProposeEdit={handleProposeEdit}
                  isProposeEditStarting={anonymousSuggestion.isStarting}
                  isAnonymousProposalMode={isAnonymousProposalMode}
                  onAddSuggestedChild={handleAddSuggestedChild}
                  classAcceptanceLockedReason={resumeAcceptanceLockedReason}
                  onAddSuggestedProperty={handleAddSuggestedProperty}
                  acceptedSuggestionIris={acceptedSuggestionIris}
                />
              </div>
            ) : (
              <StandardEditorLayout
                notice={canEdit && canWrite && !isSuggestionMode && !reviewActive && (
                  <UnsavedSourceBar
                    ref={unsavedBarRef}
                    draft={sourceDraft}
                    onlyAdded={sourceDraft?.content === sourceContent}
                    onSave={handleSaveUnsaved}
                  />
                )}
                projectId={projectId}
                accessToken={session?.accessToken}
                userId={session?.user?.id}
                activeBranch={isAnonymousProposalMode && anonymousSuggestion.branch ? anonymousSuggestion.branch : activeBranch}
                classSourceBranch={reviewActive ? undefined : classSourceBranch}
                canEdit={reviewActive ? false : isAnonymousProposalMode ? true : !!canEdit}
                  reviewView={reviewView}
                  onReviewViewChange={setReviewView}
                userRole={project?.user_role}
                canSuggest={!reviewActive && !!canSuggest && !isResumeReadOnly}
                trustGate={trustGate}
                entityNavigationRef={entityNavigationRef}
                isSuggestionMode={!reviewActive && (isAnonymousProposalMode || canEditSuggestion)}
                nodes={nodes}
                isTreeLoading={isTreeLoading}
                treeError={treeError}
                selectedIri={selectedIri}
                selectNode={selectNode}
                expandNode={expandNode}
                collapseNode={collapseNode}
                expandOneLevel={expandOneLevel}
                expandAllFully={expandAllFully}
                collapseAll={collapseAll}
                collapseOneLevel={collapseOneLevel}
                hasExpandableNodes={hasExpandableNodes}
                hasExpandedNodes={hasExpandedNodes}
                isExpandingAll={isExpandingAll}
                navigateToNode={navigateToNode}
                onAddEntity={handleAddEntity}
                onDeleteClass={handleDeleteClass}
                onCopyIri={handleCopyIri}
                selectedNodeFallback={selectedNodeFallback}
                onUpdateClass={
                  isAnonymousProposalMode
                    ? handleAnonymousClassUpdate
                    : isSuggestionMode
                    ? handleSuggestClassUpdate
                    : handleUpdateClass
                }
                detailRefreshKey={detailRefreshKey}
                sourceContent={sourceContent}
                onUpdateProperty={
                    isAnonymousProposalMode
                      ? handleAnonymousPropertyUpdate
                      : isSuggestionMode
                      ? handleSuggestPropertyUpdate
                      : handleUpdateProperty
                  }
                onUpdateIndividual={
                    isAnonymousProposalMode
                      ? handleAnonymousIndividualUpdate
                      : isSuggestionMode
                      ? handleSuggestIndividualUpdate
                      : handleUpdateIndividual
                  }
                onReparentClass={handleReparentClass}
                reparentOptimistic={reparentOptimistic}
                rollbackReparent={rollbackReparent}
                showSignInToEdit={!reviewActive && !hasValidAccess && showAuthUI && !canPropose}
                onSignInToEdit={() => signIn("zitadel", { callbackUrl: window.location.href })}
                canPropose={canPropose && !isAnonymousProposalMode && !reviewActive}
                onProposeEdit={handleProposeEdit}
                isProposeEditStarting={anonymousSuggestion.isStarting}
                isAnonymousProposalMode={isAnonymousProposalMode}
                onAddSuggestedChild={handleAddSuggestedChild}
                classAcceptanceLockedReason={resumeAcceptanceLockedReason}
                onAddSuggestedProperty={handleAddSuggestedProperty}
                acceptedSuggestionIris={acceptedSuggestionIris}
              />
            )}
          </div>

          {/* Right Panel - Health Check (available in both modes) */}
          {showHealthCheck && (
            <div className="w-96 flex-shrink-0 max-md:absolute max-md:inset-0 max-md:z-30 max-md:w-full">
              <HealthCheckPanel
                projectId={projectId}
                accessToken={session?.accessToken}
                branch={activeBranch}
                isOpen={showHealthCheck}
                onClose={() => setShowHealthCheck(false)}
                onNavigateToClass={(iri, subjectType) => {
                  // On a phone the panel covers the entity it opens.
                  if (isSinglePaneViewport()) setShowHealthCheck(false);
                  if (entityNavigationRef.current) {
                    entityNavigationRef.current(iri, subjectType);
                  } else {
                    navigateToNode(iri);
                  }
                }}
                canRunLint={!!canManage}
              />
            </div>
          )}

          {/* Right Panel - Revision History (available in both modes) */}
          <RevisionHistoryPanel
            key={session?.user?.id}
            projectId={projectId}
            accessToken={session?.accessToken}
            isOpen={showHistory}
            onClose={() => setShowHistory(false)}
          />
        </div>
      </main>

      {/* Commit Message Dialog */}
      <CommitMessageDialog
        open={commitDialogOpen}
        onOpenChange={handleCommitDialogClose}
        onConfirm={handleCommitConfirm}
        returnFocus={() => {
          const bar = unsavedBarRef.current;
          if (bar) (bar.querySelector("button") ?? bar).focus();
          else sourceEditorRef.current?.focus?.();
        }}
        defaultMessage="Update ontology"
      />

      {/* Add Entity Dialog (only for users with edit/suggest permissions) */}
      {canSuggest && (
        <AddEntityDialog
          open={addEntityDialogOpen}
          onOpenChange={setAddEntityDialogOpen}
          onConfirm={handleEntityConfirm}
          checkIri={checkNewEntityIri}
          iriPattern={iriPattern}
          nextNumeric={nextNumeric}
          nextNumericName={nextNumeric === undefined ? undefined : numericLocalName(nextNumeric, numericFormat)}
          ontologyNamespace={ontologyNamespace}
          parentIri={addEntityParentIri}
          parentLabel={addEntityParentLabel}
          trustGate={trustGate}
        />
      )}

      {/* Delete Class Confirmation Dialog */}
      <ConfirmDialog
        open={deleteDialogOpen}
        onOpenChange={(open) => {
          setDeleteDialogOpen(open);
          if (!open) setDeleteImpactAcknowledged(true);
        }}
        onConfirm={handleDeleteConfirm}
        title="Delete Class"
        description={`Are you sure you want to delete "${deleteTargetLabel}"? This action cannot be undone.`}
        confirmLabel="Delete"
        variant="danger"
        confirmDisabled={!deleteImpactAcknowledged}
      >
        <DeleteImpactAnalysis
          projectId={projectId}
          entityIri={deleteTargetIri}
          accessToken={session?.accessToken}
          branch={activeBranch}
          onAcknowledge={setDeleteImpactAcknowledged}
        />
      </ConfirmDialog>

      {/* Suggestion Submit Dialog */}
      {isSuggestionMode && (
        <SuggestionSubmitDialog
          open={submitDialogOpen}
          onOpenChange={setSubmitDialogOpen}
          onConfirm={async (summary) => {
            const submit = suggestionSession.isResumed ? suggestionSession.resubmitSession : suggestionSession.submitSession;
            const result = await submit(summary);
            if (!result.success) throw new Error(result.error);
          }}
          entitiesModified={suggestionSession.entitiesModified}
          changesCount={suggestionSession.changesCount}
        />
      )}

      {/* Keyboard Shortcut Help Dialog */}
      <KeyboardShortcutDialog
        open={shortcutDialogOpen}
        onOpenChange={setShortcutDialogOpen}
        shortcuts={keyboardShortcuts}
      />

      {/* Credit Modal for anonymous proposal submissions — opens before submit to collect optional credit info */}
      <ConfirmDialog
        open={discardProposalConfirmOpen}
        onOpenChange={setDiscardProposalConfirmOpen}
        title="Discard proposal?"
        description="All changes in this anonymous proposal will be permanently discarded. This cannot be undone."
        confirmLabel="Discard"
        variant="danger"
        onConfirm={() => {
          setDiscardProposalConfirmOpen(false);
          anonymousSuggestion.discardSession();
        }}
      />
      <CreditModal
        open={creditModalOpen}
        onSubmitCredit={handleAnonymousSubmit}
      />

      {/* Anonymous submit-success + account nudge (R7) */}
      <ProposalSubmittedDialog
        open={!!submittedProposal}
        onOpenChange={(open) => { if (!open) setSubmittedProposal(null); }}
        prNumber={submittedProposal?.prNumber ?? null}
        prUrl={submittedProposal?.prUrl ?? null}
        isSignedIn={!!session?.accessToken}
        onSignIn={
          showAuthUI
            ? () => signIn("zitadel", { callbackUrl: window.location.href })
            : undefined
        }
      />
      </ReviewModeProvider>
    </BranchProvider>
  );
}
