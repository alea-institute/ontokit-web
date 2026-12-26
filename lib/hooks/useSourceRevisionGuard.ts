import { useCallback, useRef, useState } from "react";
import {
  ApiError,
  getSourceRevisionConflict,
  projectOntologyApi,
  type SourceContentSaveResponse,
  type SourceRevisionConflictDetail,
} from "@/lib/api/client";
import { revisionsApi, type RevisionFileResponse } from "@/lib/api/revisions";

export interface SourceRevisionConflictState {
  detail: SourceRevisionConflictDetail;
  draftContent: string;
}

export class SourceRevisionConflictError extends Error {
  constructor(public readonly conflict: SourceRevisionConflictState) {
    super(`${conflict.detail.message} Your draft is preserved. Load the latest source before saving again.`);
    this.name = "SourceRevisionConflictError";
  }
}

interface UseSourceRevisionGuardOptions {
  projectId: string;
  accessToken?: string;
  activeBranch?: string;
  /** The project's file, as the source is read by. */
  ontologyPath?: string;
  sourceRevision: string | null;
  setSourceSnapshot: (content: string, revision: string) => void;
  reloadSourceContent: () => Promise<RevisionFileResponse | undefined>;
  onLoadLatest?: (content: string) => void;
}

export function useSourceRevisionGuard({
  projectId,
  accessToken,
  activeBranch,
  ontologyPath,
  sourceRevision,
  setSourceSnapshot,
  reloadSourceContent,
  onLoadLatest,
}: UseSourceRevisionGuardOptions) {
  const scopeKey = `${projectId}\0${activeBranch ?? ""}`;
  const scopeRef = useRef({ key: scopeKey, epoch: 0 });
  if (scopeRef.current.key !== scopeKey) {
    scopeRef.current = { key: scopeKey, epoch: scopeRef.current.epoch + 1 };
  }
  const scopeEpoch = scopeRef.current.epoch;
  const [storedConflict, setStoredConflict] = useState<{
    scopeEpoch: number;
    state: SourceRevisionConflictState;
  } | null>(null);
  const loadLatestRequestIdRef = useRef(0);
  const [loadingLatest, setLoadingLatest] = useState<{
    scopeEpoch: number;
    requestId: number;
  } | null>(null);
  const isLoadingLatest = loadingLatest?.scopeEpoch === scopeEpoch;
  const conflict = storedConflict?.scopeEpoch === scopeEpoch
    && storedConflict.state.detail.branch === activeBranch
    ? storedConflict.state
    : null;

  const recordConflict = useCallback((detail: SourceRevisionConflictDetail, draftContent: string) => {
    const state = { detail, draftContent };
    if (scopeRef.current.epoch === scopeEpoch) {
      setStoredConflict({ scopeEpoch, state });
    }
    return new SourceRevisionConflictError(state);
  }, [scopeEpoch]);

  const captureConflict = useCallback((error: unknown, draftContent: string) => {
    const detail = getSourceRevisionConflict(error);
    return detail ? recordConflict(detail, draftContent) : null;
  }, [recordConflict]);

  const checkDraftRevision = useCallback((content: string, baseRevision: string | null | undefined) => {
    if (conflict) throw new SourceRevisionConflictError(conflict);
    if (!baseRevision) {
      throw new Error("The source revision is unavailable. Load the latest source before saving.");
    }
    if (sourceRevision && activeBranch && baseRevision !== sourceRevision) {
      throw recordConflict({
        code: "SOURCE_REVISION_CONFLICT",
        message: "Source changed since you started editing.",
        base_revision: baseRevision,
        current_revision: sourceRevision,
        branch: activeBranch,
      }, content);
    }
    return baseRevision;
  }, [activeBranch, conflict, recordConflict, sourceRevision]);

  /**
   * A save whose answer never arrived may still have been stored. It was if the
   * branch now holds exactly what was sent, which this returns as the answer.
   */
  const unansweredRef = useRef<string | null>(null);
  const findUnansweredSave = useCallback(async (error: unknown, content: string, token: string, branch: string) => {
    const answered = error instanceof ApiError && error.status !== 502 && error.status !== 504;
    if (answered && !(error.status === 409 && unansweredRef.current === content)) return null;
    unansweredRef.current = content;
    const stored = await revisionsApi.getFileAtVersion(projectId, branch, token, ontologyPath).catch(() => null);
    return stored?.revision && stored.content === content ? stored.revision : null;
  }, [ontologyPath, projectId]);

  const saveSource = useCallback(async (
    content: string,
    commitMessage: string,
    baseRevisionOverride?: string,
  ): Promise<SourceContentSaveResponse> => {
    if (conflict) throw new SourceRevisionConflictError(conflict);
    if (!accessToken) throw new Error("Not authenticated");
    if (!activeBranch) throw new Error("No branch selected");
    const baseRevision = baseRevisionOverride ?? sourceRevision;
    if (!baseRevision) {
      throw new Error("The source revision is unavailable. Load the latest source before saving.");
    }

    try {
      const response = await projectOntologyApi.saveSource(
        projectId,
        content,
        commitMessage,
        accessToken,
        activeBranch,
        baseRevision,
      );
      if (scopeRef.current.epoch === scopeEpoch) {
        setSourceSnapshot(content, response.commit_hash);
      }
      return response;
    } catch (error) {
      const revision = await findUnansweredSave(error, content, accessToken, activeBranch);
      if (revision && revision !== baseRevision) {
        unansweredRef.current = null;
        if (scopeRef.current.epoch === scopeEpoch) setSourceSnapshot(content, revision);
        return { success: true, commit_hash: revision, commit_message: commitMessage, branch: activeBranch };
      }
      const conflictError = captureConflict(error, content);
      throw conflictError ?? error;
    }
  }, [
    accessToken,
    activeBranch,
    captureConflict,
    conflict,
    findUnansweredSave,
    projectId,
    setSourceSnapshot,
    scopeEpoch,
    sourceRevision,
  ]);

  const loadLatest = useCallback(async () => {
    const requestId = ++loadLatestRequestIdRef.current;
    setLoadingLatest({ scopeEpoch, requestId });
    try {
      const response = await reloadSourceContent();
      if (!response) throw new Error("No source snapshot is available for this branch.");
      if (
        scopeRef.current.epoch === scopeEpoch
        && requestId === loadLatestRequestIdRef.current
      ) {
        onLoadLatest?.(response.content);
        setStoredConflict(null);
      }
      return response;
    } finally {
      if (
        scopeRef.current.epoch === scopeEpoch
        && requestId === loadLatestRequestIdRef.current
      ) {
        setLoadingLatest((current) => (
          current?.scopeEpoch === scopeEpoch && current.requestId === requestId
            ? null
            : current
        ));
      }
    }
  }, [onLoadLatest, reloadSourceContent, scopeEpoch]);

  return {
    conflict,
    isLoadingLatest,
    saveSource,
    loadLatest,
    captureConflict,
    checkDraftRevision,
  };
}
