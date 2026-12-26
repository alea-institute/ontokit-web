"use client";

import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { useSession } from "next-auth/react";
import * as Tabs from "@radix-ui/react-tabs";
import { useParams } from "next/navigation";
import Link from "next/link";
import {
  ArrowLeft,
  Lightbulb,
  Check,
  XCircle,
  MessageSquareWarning,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  FileCode,
  FilePlus,
  FileMinus,
  FileEdit,
  Clock,
} from "lucide-react";
import { Header } from "@/components/layout/header";
import { Button } from "@/components/ui/button";
import { useProject, derivePermissions } from "@/lib/hooks/useProject";
import { useProjectHomeHref } from "@/lib/hooks/useProjectHomeHref";
import {
  suggestionsApi,
  type BulkReviewAction,
  type SuggestionSessionSummary,
} from "@/lib/api/suggestions";
import { QueueFilterTabs, type QueueFilter } from "@/components/suggestions/QueueFilterTabs";
import { BulkActionBar } from "@/components/suggestions/BulkActionBar";
import { TierBadge } from "@/components/suggestions/TierBadge";
import {
  pullRequestsApi,
  type PRDiffResponse,
  type PRFileChange,
} from "@/lib/api/pullRequests";
import { RejectSuggestionDialog } from "@/components/suggestions/RejectSuggestionDialog";
import { RequestChangesDialog } from "@/components/suggestions/RequestChangesDialog";
import { ApiError, getApiErrorMessage, isAccessRefused } from "@/lib/api/client";
import { NOTIFICATIONS_CHANGED_EVENT } from "@/lib/hooks/useNotifications";
import { useToast } from "@/lib/context/ToastContext";
import { PatchLines } from "@/components/revision/PatchLines";
import { cn, formatTimeAgo } from "@/lib/utils";

function DiffView({ diff }: { diff: PRDiffResponse }) {
  const [expandedFiles, setExpandedFiles] = useState<Set<string>>(
    () => new Set(diff.files.map((f) => f.path)),
  );

  const toggleFile = (path: string) => {
    setExpandedFiles((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  const changeTypeConfig: Record<PRFileChange["change_type"], { icon: typeof FileCode; color: string; label: string }> = {
    added: { icon: FilePlus, color: "text-green-700 dark:text-green-400", label: "Added" },
    deleted: { icon: FileMinus, color: "text-red-600 dark:text-red-400", label: "Deleted" },
    modified: { icon: FileEdit, color: "text-amber-600 dark:text-amber-400", label: "Modified" },
    renamed: { icon: FileCode, color: "text-blue-600 dark:text-blue-400", label: "Renamed" },
  };

  return (
    <div className="space-y-3">
      {/* Stats */}
      <div className="flex items-center gap-4 text-sm text-slate-600 dark:text-slate-400">
        <span>{diff.files_changed} {diff.files_changed === 1 ? "file" : "files"} changed</span>
        {diff.total_additions > 0 && (
          <span className="text-green-700 dark:text-green-400">+{diff.total_additions}</span>
        )}
        {diff.total_deletions > 0 && (
          <span className="text-red-600 dark:text-red-400">-{diff.total_deletions}</span>
        )}
      </div>

      {/* File list */}
      {diff.files.map((file) => {
        const config = changeTypeConfig[file.change_type];
        const Icon = config.icon;
        const isExpanded = expandedFiles.has(file.path);

        return (
          <div
            key={file.path}
            className="overflow-hidden rounded-lg border border-slate-200 dark:border-slate-700"
          >
            <button
              onClick={() => toggleFile(file.path)}
              className="flex w-full items-center gap-2 bg-slate-50 px-4 py-2.5 text-left hover:bg-slate-100 dark:bg-slate-800 dark:hover:bg-slate-750"
            >
              {isExpanded ? (
                <ChevronDown className="h-4 w-4 text-slate-400" />
              ) : (
                <ChevronRight className="h-4 w-4 text-slate-400" />
              )}
              <Icon className={cn("h-4 w-4", config.color)} />
              <span className="min-w-0 flex-1 text-left">
                <span className="block break-all font-mono text-sm text-slate-900 dark:text-white">
                  {file.path}
                </span>
                {file.change_type === "renamed" && file.old_path && (
                  <span className="block break-all text-xs text-slate-500 dark:text-slate-400">
                    renamed from {file.old_path}
                  </span>
                )}
              </span>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                {file.additions > 0 && (
                  <span className="text-green-700 dark:text-green-400">+{file.additions}</span>
                )}
                {file.additions > 0 && file.deletions > 0 && " / "}
                {file.deletions > 0 && (
                  <span className="text-red-600 dark:text-red-400">-{file.deletions}</span>
                )}
              </span>
            </button>
            {isExpanded && file.patch && (
              <div className="overflow-x-auto border-t border-slate-200 bg-white text-xs dark:border-slate-700 dark:bg-slate-900">
                <PatchLines patch={file.patch} />
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

type DetailTab = "summary" | "files";

const MAX_BULK_SELECTION = 100;

const submitterLabel = (s: SuggestionSessionSummary) =>
  s.submitter?.name || s.submitter?.email || (s.is_anonymous ? "Anonymous" : "Unknown user");

const notChanged = (s: SuggestionSessionSummary) => `The suggestion from ${submitterLabel(s)} was not changed.`;

/** The server refused because the request no longer fits the state of the suggestion. */
const isStateRefusal = (err: unknown) => err instanceof ApiError && (err.status === 400 || err.status === 409);

export default function SuggestionReviewPage() {
  const { data: session } = useSession();
  // A renewed token keeps the reviewer's place; a new session starts over.
  const reviewer = session?.accessToken ? session.user?.id ?? "signed-in" : "anonymous";
  // Set once the page itself is gone, not when a new session starts its queue over.
  const leftRef = useRef(false);
  useEffect(() => {
    leftRef.current = false;
    return () => { leftRef.current = true; };
  }, []);
  return <ReviewQueue key={reviewer} leftRef={leftRef} />;
}

function ReviewQueue({ leftRef }: { leftRef: React.RefObject<boolean> }) {
  const { addToast } = useToast();
  const { data: session, status } = useSession();
  const params = useParams();
  const projectId = params.id as string;

  const { project, isRetiredRedirecting, isLoading: isProjectLoading, error: projectError, errorKind: projectErrorKind, refetch: refetchProject } = useProject(projectId, session?.accessToken);
  const { canEdit: canReview } = derivePermissions(project, session?.accessToken);
  const projectHomeHref = useProjectHomeHref(projectId);

  const [sessions, setSessions] = useState<SuggestionSessionSummary[]>([]);
  const [isLoadingSessions, setIsLoadingSessions] = useState(true);
  const [sessionsError, setSessionsError] = useState<string | null>(null);
  // A failed review action leaves the queue as it was, so it is reported beside
  // the queue and never in place of it. `sessionId` puts it in that row's panel.
  const [actionError, setActionError] = useState<{ sessionId?: string; message: string } | null>(null);

  // Someone else (or GitHub) decided the suggestion first. `unsent` hands back
  // what the reviewer wrote, because its dialog has nothing left to act on.
  const [decidedNotice, setDecidedNotice] = useState<{ title: string; reason?: string; unsent?: string } | null>(null);

  // Triage queue (R9, KTD13): a tier filter on the same list, plus selection
  // state for the bulk actions. Selection is local — nothing about it belongs
  // on the server — and per-item failures are kept alongside it, because a
  // partial-success response must not collapse into one toast.
  const [queueFilter, setQueueFilter] = useState<QueueFilter>("all");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [bulkFailures, setBulkFailures] = useState<Record<string, string>>({});
  const [isBulkBusy, setIsBulkBusy] = useState(false);
  const sessionsRequestIdRef = useRef(0);
  // The tab on screen now. A decision can finish after the reviewer has moved to another.
  const visibleQueueRef = useRef<QueueFilter>("all");

  // Detail view
  const [selectedSession, setSelectedSession] = useState<SuggestionSessionSummary | null>(null);
  const [activeTab, setActiveTab] = useState<DetailTab>("summary");
  const [diff, setDiff] = useState<PRDiffResponse | null>(null);
  const [isDiffLoading, setIsDiffLoading] = useState(false);
  const [diffError, setDiffError] = useState<string | null>(null);
  const [diffAttempt, setDiffAttempt] = useState(0);

  // Action dialogs
  const [rejectDialogOpen, setRejectDialogOpen] = useState(false);
  const [requestChangesDialogOpen, setRequestChangesDialogOpen] = useState(false);
  const [actionInProgress, setActionInProgress] = useState(false);

  /** Resolves to the fresh queue, or null when it did not load or a newer load replaced it. */
  const fetchSessions = useCallback(async (): Promise<SuggestionSessionSummary[] | null> => {
    const requestId = ++sessionsRequestIdRef.current;
    if (!session?.accessToken) {
      if (requestId === sessionsRequestIdRef.current) {
        setSessions([]);
        setSelectedIds(new Set());
        setBulkFailures({});
        setIsLoadingSessions(false);
      }
      return null;
    }
    setIsLoadingSessions(true);
    setSessionsError(null);
    try {
      const pendingList = await suggestionsApi.listPending(
        projectId,
        session.accessToken,
        queueFilter === "all" ? undefined : queueFilter,
      );
      if (requestId !== sessionsRequestIdRef.current) return null;

      setSessions(pendingList.items);
      const visibleIds = new Set(pendingList.items.map((item) => item.session_id));
      setSelectedIds((previous) => {
        const next = new Set([...previous].filter((id) => visibleIds.has(id)));
        return next.size === previous.size ? previous : next;
      });
      setBulkFailures((previous) => {
        const next = Object.fromEntries(
          Object.entries(previous).filter(([id]) => visibleIds.has(id)),
        );
        return Object.keys(next).length === Object.keys(previous).length ? previous : next;
      });
      return pendingList.items;
    } catch (err) {
      if (requestId !== sessionsRequestIdRef.current) return null;
      setSessionsError(err instanceof Error ? err.message : "Failed to load suggestions");
      return null;
    } finally {
      if (requestId === sessionsRequestIdRef.current) setIsLoadingSessions(false);
    }
  }, [projectId, session?.accessToken, queueFilter]);

  useEffect(() => {
    fetchSessions();
  }, [fetchSessions]);

  // The diff on screen. A renewed token asks for the same one again, so that load runs
  // behind it and replaces it only with an answer.
  const shownDiffRef = useRef<string | null>(null);

  // Load diff when selecting a session and switching to files tab
  useEffect(() => {
    const prNumber = activeTab === "files" && session?.accessToken ? selectedSession?.pr_number : undefined;
    const asked = prNumber ? JSON.stringify([projectId, selectedSession?.session_id, prNumber, diffAttempt]) : null;
    const isBehind = asked !== null && shownDiffRef.current === asked;
    if (!isBehind) {
      shownDiffRef.current = null;
      setDiff(null);
      setDiffError(null);
      setIsDiffLoading(!!prNumber);
    }
    if (!prNumber || !session?.accessToken) return;

    let cancelled = false;
    pullRequestsApi
      .getDiff(projectId, prNumber, session.accessToken)
      .then((data) => {
        if (cancelled) return;
        shownDiffRef.current = asked;
        setDiff(data);
      })
      .catch((err) => {
        if (cancelled || (isBehind && !isAccessRefused(err))) return;
        shownDiffRef.current = null;
        setDiffError("Could not load the suggestion diff.");
      })
      .finally(() => { if (!cancelled) setIsDiffLoading(false); });
    return () => { cancelled = true; };
  }, [selectedSession?.session_id, selectedSession?.pr_number, activeTab, diffAttempt, projectId, session?.accessToken]);

  // Switching queues starts a fresh selection: ids that are no longer on
  // screen must not ride along into the next bulk call.
  const handleQueueChange = useCallback((next: QueueFilter) => {
    if (next === queueFilter) return;
    setQueueFilter(next);
    visibleQueueRef.current = next;
    // The old queue's rows must not sit under the new queue's tab.
    setSessions([]);
    setIsLoadingSessions(true);
    setSelectedIds(new Set());
    setBulkFailures({});
    setActionError(null);
    setDecidedNotice(null);
    setSelectedSession(null);
    setDiff(null);
  }, [queueFilter]);

  const toggleSelected = useCallback((sessionId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(sessionId)) next.delete(sessionId);
      else if (next.size < MAX_BULK_SELECTION) next.add(sessionId);
      return next;
    });
  }, []);

  const bulkSelectableSessions = useMemo(
    () => sessions.slice(0, MAX_BULK_SELECTION),
    [sessions],
  );
  const allSelected =
    bulkSelectableSessions.length > 0 &&
    bulkSelectableSessions.every((s) => selectedIds.has(s.session_id));

  const toggleSelectAll = useCallback(() => {
    setSelectedIds((prev) => {
      const everySelected =
        bulkSelectableSessions.length > 0 &&
        bulkSelectableSessions.every((s) => prev.has(s.session_id));
      return everySelected
        ? new Set()
        : new Set(bulkSelectableSessions.map((s) => s.session_id));
    });
  }, [bulkSelectableSessions]);

  // Take reviewed items off the page at once: the refetch behind them is slower
  // than a second click, and a second approval of the same item would fail.
  const markReviewed = useCallback((sessionIds: string[]) => {
    const reviewed = new Set(sessionIds);
    setSessions((previous) => previous.filter((item) => !reviewed.has(item.session_id)));
    setSelectedIds((previous) => new Set([...previous].filter((id) => !reviewed.has(id))));
    setBulkFailures((previous) =>
      Object.fromEntries(Object.entries(previous).filter(([id]) => !reviewed.has(id))),
    );
  }, []);

  /** Closes the suggestion's panel; one opened since then stays. */
  const closeSuggestion = useCallback((sessionId: string) => {
    setSelectedSession((current) => current?.session_id === sessionId ? null : current);
  }, []);

  /** Reads the queue a decision was made in. Once that tab is left, nothing on screen reloads. */
  const readDecisionQueue = useCallback(async (queue: QueueFilter): Promise<SuggestionSessionSummary[] | null> => {
    if (queue === visibleQueueRef.current) {
      const pending = await fetchSessions();
      if (pending || queue === visibleQueueRef.current) return pending;
    }
    if (!session?.accessToken) return null;
    try {
      return (await suggestionsApi.listPending(projectId, session.accessToken, queue === "all" ? undefined : queue)).items;
    } catch {
      return null;
    }
  }, [fetchSessions, projectId, session?.accessToken]);

  // The row's own panel shows a refusal, unless its tab is no longer on screen.
  const showRefusal = useCallback((target: SuggestionSessionSummary, queue: QueueFilter, message: string) => {
    setActionError(queue === visibleQueueRef.current
      ? { sessionId: target.session_id, message }
      : { message: `${notChanged(target)} ${message}` });
  }, []);

  // A refusal may mean the suggestion was decided elsewhere. The refreshed queue
  // settles it: gone means decided, still listed means the refusal stands.
  const wasAlreadyDecided = useCallback(async (target: SuggestionSessionSummary, queue: QueueFilter, err: unknown, unsent?: string) => {
    if (!isStateRefusal(err)) return false;
    const pending = await readDecisionQueue(queue);
    if (!pending || pending.some((item) => item.session_id === target.session_id)) return false;
    window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED_EVENT));
    markReviewed([target.session_id]);
    closeSuggestion(target.session_id);
    setDecidedNotice({
      title: `Someone already decided the suggestion from ${submitterLabel(target)}.`,
      reason: getApiErrorMessage(err, ""),
      unsent,
    });
    return true;
  }, [readDecisionQueue, markReviewed, closeSuggestion]);

  // A failure that arrives after the reviewer has left has no row to appear in. It
  // stays up until dismissed: they went on believing that the decision was made.
  const reportAfterLeaving = useCallback((title: string, reason: string, unsent?: string) => {
    if (!leftRef.current) return false;
    addToast({
      type: "error",
      title,
      description: [reason, unsent && `Your message was not sent: ${unsent}`].filter(Boolean).join(" "),
      duration: 0,
    });
    return true;
  }, [addToast, leftRef]);

  const handleBulkReview = useCallback(
    async (action: BulkReviewAction) => {
      if (!session?.accessToken || selectedIds.size === 0) return;
      setActionError(null);
      setDecidedNotice(null);
      setBulkFailures({});
      setIsBulkBusy(true);
      try {
        const result = await suggestionsApi.bulkReview(
          projectId,
          { session_ids: Array.from(selectedIds), action },
          session.accessToken,
        );
        // Partial success: what worked leaves the selection, what failed stays
        // selected next to its reason, so a retry is one click and the
        // reviewer never wonders which items are still pending.
        if (result.failed.length > 0 && reportAfterLeaving(
          `${result.failed.length} of ${selectedIds.size} suggestions were not changed.`,
          [...new Set(result.failed.map((failure) => failure.reason))].join(" "),
        )) return;
        const failures: Record<string, string> = {};
        for (const failure of result.failed) failures[failure.session_id] = failure.reason;
        setBulkFailures(failures);
        setSelectedIds(new Set(result.failed.map((f) => f.session_id)));
        const succeeded = new Set(result.succeeded);
        setSessions((previous) => previous.filter((item) => !succeeded.has(item.session_id)));
        window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED_EVENT));
        setSelectedSession(null);
        setDiff(null);
        const pending = await fetchSessions();
        // A failed item that left the queue has no row to carry its reason.
        const stillPending = new Set(pending?.map((item) => item.session_id));
        const gone = pending ? result.failed.filter((failure) => !stillPending.has(failure.session_id)).length : 0;
        if (gone > 0) {
          setDecidedNotice({
            title: gone === 1
              ? "1 suggestion was already decided, so your action did not change it."
              : `${gone} suggestions were already decided, so your action did not change them.`,
          });
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : "Failed to review suggestions";
        if (reportAfterLeaving("The selected suggestions were not changed.", message)) return;
        setActionError({ message });
      } finally {
        setIsBulkBusy(false);
      }
    },
    [projectId, session?.accessToken, selectedIds, fetchSessions, reportAfterLeaving],
  );

  const handleSelectSession = (s: SuggestionSessionSummary) => {
    if (selectedSession?.session_id === s.session_id) {
      setSelectedSession(null);
      setDiff(null);
    } else {
      setActionError(null);
      setDecidedNotice(null);
      setSelectedSession(s);
      setDiff(null);
      setActiveTab("summary");
    }
  };

  const handleApprove = async () => {
    if (!selectedSession || !session?.accessToken) return;
    const target = selectedSession;
    const queue = queueFilter;
    const sessionId = target.session_id;
    setActionError(null);
    setDecidedNotice(null);
    setActionInProgress(true);
    try {
      await suggestionsApi.approve(projectId, sessionId, session.accessToken);
      window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED_EVENT));
      markReviewed([sessionId]);
      closeSuggestion(sessionId);
      if (queue === visibleQueueRef.current) void fetchSessions();
    } catch (err) {
      if (reportAfterLeaving(notChanged(target), getApiErrorMessage(err, ""))) return;
      if (await wasAlreadyDecided(target, queue, err)) return;
      showRefusal(target, queue, err instanceof Error ? err.message : "Failed to approve suggestion");
    } finally {
      setActionInProgress(false);
    }
  };

  // Reject and Request Changes let a failure reach their dialog, which stays
  // open with the reviewer's words and shows what went wrong.
  const handleReject = async (reason: string) => {
    if (!selectedSession || !session?.accessToken) return;
    const target = selectedSession;
    const queue = queueFilter;
    const sessionId = target.session_id;
    setActionError(null);
    setDecidedNotice(null);
    setActionInProgress(true);
    try {
      await suggestionsApi.reject(projectId, sessionId, { reason }, session.accessToken);
      window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED_EVENT));
      markReviewed([sessionId]);
      closeSuggestion(sessionId);
      if (queue === visibleQueueRef.current) void fetchSessions();
    } catch (err) {
      if (reportAfterLeaving(notChanged(target), getApiErrorMessage(err, ""), reason)) return;
      if (!(await wasAlreadyDecided(target, queue, err, reason))) throw err;
    } finally {
      setActionInProgress(false);
    }
  };

  const handleDismiss = async () => {
    if (!selectedSession || !session?.accessToken) return;
    const target = selectedSession;
    const queue = queueFilter;
    const sessionId = target.session_id;
    setActionError(null);
    setDecidedNotice(null);
    setActionInProgress(true);
    try {
      await suggestionsApi.dismiss(projectId, sessionId, session.accessToken);
      window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED_EVENT));
      markReviewed([sessionId]);
      closeSuggestion(sessionId);
      if (queue === visibleQueueRef.current) void fetchSessions();
    } catch (err) {
      if (reportAfterLeaving(notChanged(target), getApiErrorMessage(err, ""))) return;
      if (await wasAlreadyDecided(target, queue, err)) return;
      showRefusal(target, queue, err instanceof Error ? err.message : "Failed to dismiss suggestion");
    } finally {
      setActionInProgress(false);
    }
  };

  const handleRequestChanges = async (feedback: string) => {
    if (!selectedSession || !session?.accessToken) return;
    const target = selectedSession;
    const queue = queueFilter;
    const sessionId = target.session_id;
    setActionError(null);
    setDecidedNotice(null);
    setActionInProgress(true);
    try {
      await suggestionsApi.requestChanges(projectId, sessionId, { feedback }, session.accessToken);
      window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED_EVENT));
      markReviewed([sessionId]);
      closeSuggestion(sessionId);
      if (queue === visibleQueueRef.current) void fetchSessions();
    } catch (err) {
      if (reportAfterLeaving(notChanged(target), getApiErrorMessage(err, ""), feedback)) return;
      if (!(await wasAlreadyDecided(target, queue, err, feedback))) throw err;
    } finally {
      setActionInProgress(false);
    }
  };

  // Only the first visit waits on a blank page. Later loads (after an action, a
  // queue change or a session refresh) keep the queue and the reader's place.
  if (isProjectLoading || isRetiredRedirecting || status === "loading") {
    return (
      <>
        <Header />
        <main id="main-content" className="min-h-[calc(100vh-4rem)] bg-slate-50 dark:bg-slate-900">
          <div className="flex h-[calc(100vh-4rem)] items-center justify-center">
            <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary-200 border-t-primary-600" />
          </div>
        </main>
      </>
    );
  }

  if (projectError || !project) {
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
            <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-8 text-center dark:border-red-900/50 dark:bg-red-900/20">
              <h2 className="text-xl font-semibold text-red-700 dark:text-red-400">
                {projectError || "Project not found"}
              </h2>
              {projectErrorKind === "generic" && (
                <Button variant="outline" className="mt-4" onClick={() => void refetchProject()}>
                  Try again
                </Button>
              )}
            </div>
          </div>
        </main>
      </>
    );
  }

  if (!canReview) {
    return (
      <>
        <Header />
        <main id="main-content" className="min-h-[calc(100vh-4rem)] bg-slate-50 dark:bg-slate-900">
          <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6 lg:px-8">
            <Link
              href={projectHomeHref}
              className="mb-6 inline-flex items-center gap-2 text-sm text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
            >
              <ArrowLeft className="h-4 w-4" />
              Back to {project.name}
            </Link>
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-8 text-center dark:border-amber-900/50 dark:bg-amber-900/20">
              <h2 className="text-xl font-semibold text-amber-700 dark:text-amber-400">
                Access Restricted
              </h2>
              <p className="mt-2 text-sm text-amber-600 dark:text-amber-300">
                Only editors and admins can review suggestions.
              </p>
            </div>
          </div>
        </main>
      </>
    );
  }

  return (
    <>
      <Header />
      <main id="main-content" className="min-h-[calc(100vh-4rem)] bg-slate-50 dark:bg-slate-900">
        <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6 lg:px-8">
          {/* Navigation */}
          <div className="mb-6 flex items-center justify-between">
            <Link
              href={`/projects/${projectId}/editor`}
              className="inline-flex items-center gap-2 text-sm text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
            >
              <ArrowLeft className="h-4 w-4" />
              Back to Editor
            </Link>
          </div>

          {/* Title */}
          <div className="mb-6">
            <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
              Review Suggestions
            </h1>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Review and act on pending suggestions for {project.name}.
            </p>
          </div>

          {/* Queue filter (R9): triage is where anonymous and new-contributor
              work lands; the trusted queue is the one auto-accept drains. */}
          <div className="mb-4">
            <QueueFilterTabs
              value={queueFilter}
              onChange={handleQueueChange}
              disabled={isBulkBusy}
            />
            {sessions.length > MAX_BULK_SELECTION && (
              <p
                id="bulk-selection-limit"
                className="mt-2 text-xs text-slate-500 dark:text-slate-400"
              >
                Bulk actions are limited to {MAX_BULK_SELECTION} suggestions at a time.
                Select all chooses the first {MAX_BULK_SELECTION} shown.
              </p>
            )}
          </div>

          {/* Bulk action bar — only for reviewers, only with a selection */}
          {selectedIds.size > 0 && (
            <BulkActionBar
              selectedCount={selectedIds.size}
              totalCount={Math.min(sessions.length, MAX_BULK_SELECTION)}
              allSelected={allSelected}
              onToggleSelectAll={toggleSelectAll}
              onClearSelection={() => setSelectedIds(new Set())}
              onBulkAccept={() => handleBulkReview("accept")}
              onBulkDismiss={() => handleBulkReview("dismiss")}
              isBusy={isBulkBusy}
            />
          )}

          {actionError && !actionError.sessionId && (
            <p
              role="alert"
              className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/50 dark:bg-red-900/20 dark:text-red-400"
            >
              {actionError.message}
            </p>
          )}

          {decidedNotice && (
            <div
              role="alert"
              className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-900/50 dark:bg-amber-900/20 dark:text-amber-200"
            >
              <p className="font-medium">{decidedNotice.title}</p>
              {decidedNotice.reason && <p className="mt-1 break-words">{decidedNotice.reason}</p>}
              {decidedNotice.unsent && (
                <>
                  <p className="mt-2">Your message was not sent:</p>
                  <blockquote className="mt-1 whitespace-pre-wrap break-words border-l-2 border-amber-300 pl-3 dark:border-amber-700">
                    {decidedNotice.unsent}
                  </blockquote>
                </>
              )}
            </div>
          )}

          {sessionsError && (
            <div
              role="alert"
              className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/50 dark:bg-red-900/20 dark:text-red-400"
            >
              <p>{sessionsError}</p>
              <Button variant="outline" size="sm" onClick={() => void fetchSessions()}>
                Try again
              </Button>
            </div>
          )}

          {/* Pending list */}
          {sessions.length === 0 && isLoadingSessions ? (
            <div role="status" className="flex justify-center py-12">
              <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary-200 border-t-primary-600" />
              <span className="sr-only">Loading suggestions</span>
            </div>
          ) : sessions.length === 0 ? (
            !sessionsError && (
            <div className="rounded-lg border border-slate-200 bg-white p-12 text-center dark:border-slate-700 dark:bg-slate-800">
              <Lightbulb className="mx-auto h-12 w-12 text-slate-400" />
              <h3 className="mt-4 text-lg font-medium text-slate-900 dark:text-white">
                {queueFilter === "triage"
                  ? "Nothing waiting in triage"
                  : queueFilter === "review"
                    ? "No trusted suggestions waiting"
                    : "No pending suggestions"}
              </h3>
              <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
                All suggestion submissions have been reviewed.
              </p>
            </div>
            )
          ) : (
            <div className="space-y-3">
              {sessions.map((s) => {
                const isSelected = selectedSession?.session_id === s.session_id;
                const lastActivity = new Date(s.last_activity);
                const timeAgo = formatTimeAgo(lastActivity);

                return (
                  <div key={s.session_id}>
                    {/* Row */}
                    <div
                      className={cn(
                        "flex items-center rounded-lg border bg-white transition-colors dark:bg-slate-800",
                        bulkFailures[s.session_id]
                          ? "border-red-300 dark:border-red-800"
                          : isSelected
                            ? "border-primary-300 ring-1 ring-primary-300 dark:border-primary-600 dark:ring-primary-600"
                            : "border-slate-200 hover:border-slate-300 dark:border-slate-700 dark:hover:border-slate-600",
                      )}
                    >
                      <label className="flex cursor-pointer items-center self-stretch pl-4 pr-1">
                        <input
                          type="checkbox"
                          checked={selectedIds.has(s.session_id)}
                          onChange={() => toggleSelected(s.session_id)}
                          disabled={
                            isBulkBusy ||
                            (!selectedIds.has(s.session_id) &&
                              selectedIds.size >= MAX_BULK_SELECTION)
                          }
                          aria-label={`Select suggestion from ${submitterLabel(s)}`}
                          aria-describedby={
                            sessions.length > MAX_BULK_SELECTION
                              ? "bulk-selection-limit"
                              : undefined
                          }
                          className="h-4 w-4 rounded-sm border-slate-300 text-primary-700 focus:ring-primary-500 dark:border-slate-600"
                        />
                      </label>
                      <button
                        onClick={() => handleSelectSession(s)}
                        className="flex-1 p-4 text-left"
                      >
                        <div className="flex items-start justify-between">
                          <div className="flex-1">
                            <div className="flex items-center gap-2">
                              <span className="text-sm font-medium text-slate-900 dark:text-white">
                                {submitterLabel(s)}
                              </span>
                              <TierBadge tier={s.submitter_tier} />
                              {s.is_anonymous && !s.submitter_tier && (
                                <span className="rounded bg-slate-100 px-1.5 py-0.5 text-xs text-slate-600 dark:bg-slate-700 dark:text-slate-300">
                                  Anonymous
                                </span>
                              )}
                              {(s.revision ?? 1) > 1 && (
                                <span className="rounded-sm bg-blue-100 px-1.5 py-0.5 text-xs font-medium text-blue-700 dark:bg-blue-900/30 dark:text-blue-400">
                                  v{s.revision}
                                </span>
                              )}
                              <span className="text-xs text-slate-500 dark:text-slate-400">
                                {s.changes_count} {s.changes_count === 1 ? "change" : "changes"}
                              </span>
                            </div>

                            {/* Summary */}
                            {s.summary && (
                              <p className="mt-1 text-sm text-slate-600 dark:text-slate-400 line-clamp-2">
                                {s.summary}
                              </p>
                            )}

                            {/* Entities */}
                            {s.entities_modified.length > 0 && (
                              <div className="mt-2 flex flex-wrap gap-1.5">
                                {s.entities_modified.map((label) => (
                                  <span
                                    key={label}
                                    className="rounded-sm bg-slate-100 px-1.5 py-0.5 text-xs text-slate-700 dark:bg-slate-700 dark:text-slate-300"
                                  >
                                    {label}
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>

                          <div className="flex items-center gap-2">
                            <span className="text-xs text-slate-500 dark:text-slate-400">
                              {timeAgo}
                            </span>
                            {isSelected ? (
                              <ChevronDown className="h-4 w-4 text-slate-400" />
                            ) : (
                              <ChevronRight className="h-4 w-4 text-slate-400" />
                            )}
                          </div>
                        </div>
                      </button>
                      {s.github_pr_url && (
                        <a
                          href={s.github_pr_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="mr-4 text-slate-400 hover:text-slate-600 dark:text-slate-500 dark:hover:text-slate-300"
                          aria-label="View on GitHub"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                      )}
                    </div>

                    {/* Why this one didn't go through in the last bulk pass */}
                    {bulkFailures[s.session_id] && (
                      <p
                        role="alert"
                        className="mt-1 rounded-md bg-red-50 px-3 py-1.5 text-xs text-red-700 dark:bg-red-900/20 dark:text-red-400"
                      >
                        Not processed: {bulkFailures[s.session_id]}
                      </p>
                    )}

                    {/* Detail panel */}
                    {isSelected && (
                      <Tabs.Root
                        value={activeTab}
                        onValueChange={(value) => setActiveTab(value as DetailTab)}
                        activationMode="manual"
                        className="mt-2 rounded-lg border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-800"
                      >
                        {/* Tabs */}
                        <Tabs.List aria-label="Suggestion details" className="flex border-b border-slate-200 dark:border-slate-700">
                          <Tabs.Trigger
                            value="summary"
                            onClick={() => setActiveTab("summary")}
                            className={cn(
                              "px-4 py-2.5 text-sm font-medium transition-colors",
                              activeTab === "summary"
                                ? "border-b-2 border-primary-500 text-primary-700 dark:text-primary-400"
                                : "text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200",
                            )}
                          >
                            Summary
                          </Tabs.Trigger>
                          <Tabs.Trigger
                            value="files"
                            onClick={() => setActiveTab("files")}
                            className={cn(
                              "px-4 py-2.5 text-sm font-medium transition-colors",
                              activeTab === "files"
                                ? "border-b-2 border-primary-500 text-primary-700 dark:text-primary-400"
                                : "text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200",
                            )}
                          >
                            Files
                          </Tabs.Trigger>
                        </Tabs.List>

                        {/* Tab content */}
                        <Tabs.Content value="summary" className="p-4">
                          <div className="space-y-4">
                            {/* Submitter info */}
                            <div>
                              <h4 className="text-xs font-medium uppercase tracking-wider text-slate-600 dark:text-slate-400">
                                Submitted by
                              </h4>
                              <div className="mt-1 flex items-center gap-2">
                                <p className="text-sm text-slate-900 dark:text-white">
                                  {submitterLabel(s)}
                                </p>
                                <TierBadge tier={s.submitter_tier} />
                                {s.is_anonymous && !s.submitter_tier && (
                                  <span className="rounded bg-slate-100 px-1.5 py-0.5 text-xs text-slate-600 dark:bg-slate-700 dark:text-slate-300">
                                    Anonymous
                                  </span>
                                )}
                              </div>
                              <p className="text-xs text-slate-500 dark:text-slate-400">
                                <Clock className="mr-1 inline h-3 w-3" />
                                {lastActivity.toLocaleString()}
                              </p>
                            </div>

                            {/* Submitter's note for the reviewers (plain text, never rendered as markup) */}
                            {s.summary?.trim() && (
                              <div>
                                <h4 className="text-xs font-medium uppercase tracking-wider text-slate-600 dark:text-slate-400">
                                  Note from submitter
                                </h4>
                                <p className="mt-1 text-sm text-slate-700 dark:text-slate-300 whitespace-pre-wrap break-words">
                                  {s.summary}
                                </p>
                              </div>
                            )}

                            {/* Entities */}
                            {s.entities_modified.length > 0 && (
                              <div>
                                <h4 className="text-xs font-medium uppercase tracking-wider text-slate-600 dark:text-slate-400">
                                  Entities Modified
                                </h4>
                                <div className="mt-1 flex flex-wrap gap-1.5">
                                  {s.entities_modified.map((label) => (
                                    <span
                                      key={label}
                                      className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-700 dark:bg-amber-900/30 dark:text-amber-400"
                                    >
                                      {label}
                                    </span>
                                  ))}
                                </div>
                              </div>
                            )}

                            {/* Revision history */}
                            {(s.revision ?? 1) > 1 && (
                              <div>
                                <h4 className="text-xs font-medium uppercase tracking-wider text-slate-600 dark:text-slate-400">
                                  Revision
                                </h4>
                                <p className="mt-1 text-sm text-slate-700 dark:text-slate-300">
                                  Revision {s.revision} (resubmitted after changes were requested)
                                </p>
                              </div>
                            )}

                            {/* PR link */}
                            {s.pr_number && (
                              <div>
                                <h4 className="text-xs font-medium uppercase tracking-wider text-slate-600 dark:text-slate-400">
                                  Pull Request
                                </h4>
                                <div className="mt-1 flex items-center gap-2">
                                  <Link
                                    href={`/projects/${projectId}/pull-requests/${s.pr_number}`}
                                    className="text-sm text-primary-700 hover:underline dark:text-primary-400"
                                  >
                                    PR #{s.pr_number}
                                  </Link>
                                  {s.github_pr_url && (
                                    <a
                                      href={s.github_pr_url}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200"
                                    >
                                      <ExternalLink className="h-3 w-3" />
                                      GitHub
                                    </a>
                                  )}
                                </div>
                              </div>
                            )}
                          </div>
                        </Tabs.Content>
                        <Tabs.Content value="files" className="p-4">
                          <div>
                            {isDiffLoading ? (
                              <div className="flex items-center justify-center py-8">
                                <div className="h-6 w-6 animate-spin rounded-full border-2 border-primary-200 border-t-primary-600" />
                              </div>
                            ) : diffError ? (
                              <div role="alert" className="py-8 text-center text-sm">
                                <p>{diffError}</p>
                                <Button variant="outline" onClick={() => setDiffAttempt((attempt) => attempt + 1)}>Retry diff</Button>
                              </div>
                            ) : diff ? (
                              <DiffView diff={diff} />
                            ) : (
                              <p className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">
                                {s.pr_number
                                  ? "Diff not available for this suggestion."
                                  : "No PR associated with this suggestion yet."}
                              </p>
                            )}
                          </div>
                        </Tabs.Content>

                        {actionError?.sessionId === s.session_id && (
                          <p
                            role="alert"
                            className="mx-4 mb-4 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-900/20 dark:text-red-400"
                          >
                            {actionError.message}
                          </p>
                        )}

                        {/* Action bar */}
                        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 px-4 py-3 dark:border-slate-700">
                          <Button
                            variant="outline"
                            size="sm"
                            className="gap-1.5 border-slate-300 text-slate-600 hover:bg-slate-100 dark:border-slate-600 dark:text-slate-300 dark:hover:bg-slate-700"
                            onClick={handleDismiss}
                            disabled={actionInProgress}
                            title="Close without merging and without writing a rejection reason"
                          >
                            <XCircle className="h-4 w-4" />
                            Dismiss
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            className="gap-1.5 border-red-300 text-red-600 hover:bg-red-50 dark:border-red-800 dark:text-red-400 dark:hover:bg-red-900/20"
                            onClick={() => setRejectDialogOpen(true)}
                            disabled={actionInProgress}
                          >
                            <XCircle className="h-4 w-4" />
                            Reject
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            className="gap-1.5 border-amber-300 text-amber-700 hover:bg-amber-50 dark:border-amber-800 dark:text-amber-400 dark:hover:bg-amber-900/20"
                            onClick={() => setRequestChangesDialogOpen(true)}
                            disabled={actionInProgress}
                          >
                            <MessageSquareWarning className="h-4 w-4" />
                            Request Changes
                          </Button>
                          <Button
                            size="sm"
                            className="gap-1.5 bg-green-700 text-white hover:bg-green-800 dark:bg-green-700 dark:hover:bg-green-800"
                            onClick={handleApprove}
                            disabled={actionInProgress}
                          >
                            <Check className="h-4 w-4" />
                            Approve
                          </Button>
                        </div>
                      </Tabs.Root>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </main>

      {/* Action dialogs */}
      <RejectSuggestionDialog
        open={rejectDialogOpen}
        onOpenChange={setRejectDialogOpen}
        onConfirm={handleReject}
      />
      <RequestChangesDialog
        open={requestChangesDialogOpen}
        onOpenChange={setRequestChangesDialogOpen}
        onConfirm={handleRequestChanges}
      />
    </>
  );
}
