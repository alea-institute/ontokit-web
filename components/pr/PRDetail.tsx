"use client";

import { branchDisplayName } from "@/lib/ontology/suggestionBranch";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  pullRequestsApi,
  type Comment,
  type PullRequest,
  type Review,
  type PRCommit,
  type PRFileChange,
} from "@/lib/api/pullRequests";
import { PRActions } from "./PRActions";
import { PRCommentThread } from "./PRCommentThread";
import { Button } from "@/components/ui/button";
import { getApiErrorMessage, isAccessRefused } from "@/lib/api/client";
import type { ProjectRole } from "@/lib/api/projects";
import { cn } from "@/lib/utils";
import {
  GitPullRequest,
  GitMerge,
  XCircle,
  GitBranch,
  ArrowRight,
  Clock,
  Check,
  X,
  MessageSquare,
  FileCode,
  GitCommit,
  ExternalLink,
  ChevronDown,
  ChevronRight,
  AlertTriangle,
  CircleCheck,
  Loader2,
  RefreshCw,
} from "lucide-react";
import { Byline } from "@/components/people/Byline";
import { isSamePerson, personName } from "@/lib/people";

type TabType = "conversation" | "commits" | "files";
const GITHUB_SYNC_STALE_MS = 5 * 60 * 1000;

/** A failure the reader can act on, in place of the section it concerns. */
function LoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/50 dark:bg-red-900/20 dark:text-red-400"
    >
      <p>{message}</p>
      <Button type="button" variant="outline" size="sm" onClick={onRetry}>
        Try again
      </Button>
    </div>
  );
}

interface PRDetailProps {
  projectId: string;
  prNumber: number;
  accessToken?: string;
  userRole?: ProjectRole;
  currentUserId?: string;
  className?: string;
}

/**
 * One pull request, as one reader sees it. Signing out, or signing in as someone
 * else, starts over with nothing on screen; a refreshed token changes nothing.
 */
export function PRDetail(props: PRDetailProps) {
  const reader = props.accessToken ? props.currentUserId ?? "signed-in" : "anonymous";
  return <PRDetailForReader key={`${reader} ${props.projectId} ${props.prNumber}`} {...props} />;
}

function PRDetailForReader({
  projectId,
  prNumber,
  accessToken,
  userRole,
  currentUserId,
  className,
}: PRDetailProps) {
  const [pr, setPR] = useState<PullRequest | null>(null);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [comments, setComments] = useState<Comment[]>([]);
  const [commits, setCommits] = useState<PRCommit[]>([]);
  const [fileChanges, setFileChanges] = useState<PRFileChange[]>([]);
  const [diffStats, setDiffStats] = useState<{ additions: number; deletions: number; filesChanged: number } | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // Problems that leave the pull request itself readable.
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const [conversationLoaded, setConversationLoaded] = useState(false);
  const [commentError, setCommentError] = useState<string | null>(null);
  const [commitsError, setCommitsError] = useState<string | null>(null);
  const [diffError, setDiffError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<TabType>("conversation");
  const [newComment, setNewComment] = useState("");
  const [isSubmittingComment, setIsSubmittingComment] = useState(false);
  const [isLoadingCommits, setIsLoadingCommits] = useState(false);
  const [isLoadingDiff, setIsLoadingDiff] = useState(false);
  const [expandedFiles, setExpandedFiles] = useState<Set<string>>(new Set());
  const [isRetryingGitHub, setIsRetryingGitHub] = useState(false);
  const [githubRetryError, setGitHubRetryError] = useState<string | null>(null);
  const [timedOutGitHubAttempt, setTimedOutGitHubAttempt] = useState<string | null>(null);

  // The latest request for each part. An answer to an earlier one, such as an
  // old token's refusal that arrives after the refresh, no longer counts.
  const latestRequest = useRef({ pr: 0, conversation: 0, commits: 0, diff: 0 });
  const startRequest = useCallback((part: keyof typeof latestRequest.current) => {
    const id = ++latestRequest.current[part];
    return () => latestRequest.current[part] === id;
  }, []);

  const loadConversation = useCallback(async () => {
    const isCurrent = startRequest("conversation");
    try {
      const [reviewsData, commentsData] = await Promise.all([
        pullRequestsApi.listReviews(projectId, prNumber, accessToken),
        pullRequestsApi.listComments(projectId, prNumber, accessToken),
      ]);
      if (!isCurrent()) return;
      setReviews(reviewsData.items);
      setComments(commentsData.items);
      setConversationLoaded(true);
    } catch (err) {
      if (!isCurrent()) return;
      if (isAccessRefused(err)) {
        setReviews([]);
        setComments([]);
        setConversationLoaded(false);
      }
      throw err;
    }
  }, [projectId, prNumber, accessToken, startRequest]);

  // Set once the pull request is on screen. Later loads, such as the one a
  // refreshed session starts, must not blank the page: a half-written review or
  // comment lives below it.
  const hasLoadedRef = useRef(false);

  // The server no longer lets this reader see the pull request, so nothing that
  // came with it stays: not here, and not in a tab that is out of view.
  const clearRefused = useCallback((message: string) => {
    for (const part of ["pr", "conversation", "commits", "diff"] as const) startRequest(part);
    hasLoadedRef.current = false;
    setPR(null);
    setReviews([]);
    setComments([]);
    setConversationLoaded(false);
    setCommits([]);
    setFileChanges([]);
    setDiffStats(null);
    setIsLoadingCommits(false);
    setIsLoadingDiff(false);
    setIsLoading(false);
    setError(message);
  }, [startRequest]);

  const loadPR = useCallback(async () => {
    if (!projectId || !prNumber) return;

    const isCurrent = startRequest("pr");
    if (!hasLoadedRef.current) setIsLoading(true);
    setError(null);
    setRefreshError(null);

    try {
      const data = await pullRequestsApi.get(projectId, prNumber, accessToken);
      if (!isCurrent()) return;
      setPR(data);
      hasLoadedRef.current = true;
    } catch (err) {
      if (!isCurrent()) return;
      const message = getApiErrorMessage(err, "Failed to load pull request");
      if (isAccessRefused(err)) clearRefused(message);
      else if (hasLoadedRef.current) setRefreshError(message);
      else setError(message);
      setIsLoading(false);
      return;
    }

    try {
      await loadConversation();
    } catch (err) {
      if (!isCurrent()) return;
      console.error("Failed to load reviews and comments:", err);
      setRefreshError("Reviews and comments could not load.");
    } finally {
      if (isCurrent()) setIsLoading(false);
    }
  }, [projectId, prNumber, accessToken, loadConversation, startRequest, clearRefused]);

  useEffect(() => {
    loadPR();
  }, [loadPR]);

  useEffect(() => {
    if (pr?.github_sync_status !== "pending") return;

    let cancelled = false;
    let pollId: number | undefined;
    let controller: AbortController | undefined;
    const attemptKey = pr.github_sync_last_attempted_at ?? "pending-without-timestamp";
    const staleAt = pr.github_sync_last_attempted_at
      ? Date.parse(pr.github_sync_last_attempted_at) + GITHUB_SYNC_STALE_MS
      : Date.now();

    const schedulePoll = () => {
      const remaining = staleAt - Date.now();
      if (remaining <= 0) return;
      pollId = window.setTimeout(poll, Math.min(5000, remaining));
    };

    const poll = async () => {
      if (cancelled || Date.now() >= staleAt) return;
      controller = new AbortController();
      try {
        const updated = await pullRequestsApi.get(
          projectId,
          prNumber,
          accessToken,
          { signal: controller.signal, retryOn5xx: false },
        );
        if (cancelled) return;
        setPR((current) => {
          if (
            current
            && current.github_sync_status === updated.github_sync_status
            && current.github_sync_last_attempted_at === updated.github_sync_last_attempted_at
            && current.github_sync_message === updated.github_sync_message
            && current.github_pr_number === updated.github_pr_number
            && current.github_pr_url === updated.github_pr_url
          ) {
            return current;
          }
          return updated;
        });
        if (updated.github_sync_status === "pending") schedulePoll();
      } catch (err) {
        if (cancelled) return;
        if (isAccessRefused(err)) clearRefused(getApiErrorMessage(err, "Failed to load pull request"));
        else schedulePoll();
      }
    };

    const staleDeadlineId = window.setTimeout(() => {
      if (!cancelled) {
        controller?.abort();
        setTimedOutGitHubAttempt(attemptKey);
      }
    }, Math.max(0, staleAt - Date.now()));
    schedulePoll();

    return () => {
      cancelled = true;
      if (pollId !== undefined) window.clearTimeout(pollId);
      window.clearTimeout(staleDeadlineId);
      controller?.abort();
    };
  }, [pr?.github_sync_status, pr?.github_sync_last_attempted_at, projectId, prNumber, accessToken, clearRefused]);

  // Load commits when switching to commits tab
  const loadCommits = useCallback(async () => {
    if (!projectId || !prNumber || commits.length > 0) return;

    const isCurrent = startRequest("commits");
    setIsLoadingCommits(true);
    setCommitsError(null);
    try {
      const commitsData = await pullRequestsApi.getCommits(projectId, prNumber, accessToken);
      if (!isCurrent()) return;
      setCommits(commitsData.items);
    } catch (err) {
      if (!isCurrent()) return;
      console.error("Failed to load commits:", err);
      setCommitsError(getApiErrorMessage(err, "Failed to load commits"));
    } finally {
      if (isCurrent()) setIsLoadingCommits(false);
    }
  }, [projectId, prNumber, accessToken, commits.length, startRequest]);

  // Load diff when switching to files tab
  const loadDiff = useCallback(async () => {
    if (!projectId || !prNumber || fileChanges.length > 0) return;

    const isCurrent = startRequest("diff");
    setIsLoadingDiff(true);
    setDiffError(null);
    try {
      const diffData = await pullRequestsApi.getDiff(projectId, prNumber, accessToken);
      if (!isCurrent()) return;
      setFileChanges(diffData.files);
      setDiffStats({
        additions: diffData.total_additions,
        deletions: diffData.total_deletions,
        filesChanged: diffData.files_changed,
      });
      // Expand all files by default
      setExpandedFiles(new Set(diffData.files.map((f) => f.path)));
    } catch (err) {
      if (!isCurrent()) return;
      console.error("Failed to load diff:", err);
      setDiffError(getApiErrorMessage(err, "Failed to load file changes"));
    } finally {
      if (isCurrent()) setIsLoadingDiff(false);
    }
  }, [projectId, prNumber, accessToken, fileChanges.length, startRequest]);

  // Load data when tab changes
  useEffect(() => {
    if (activeTab === "commits") {
      loadCommits();
    } else if (activeTab === "files") {
      loadDiff();
    }
  }, [activeTab, loadCommits, loadDiff]);

  const handleAddComment = async () => {
    if (!newComment.trim() || !accessToken) return;

    setIsSubmittingComment(true);
    setCommentError(null);
    try {
      await pullRequestsApi.createComment(
        projectId,
        prNumber,
        { body: newComment.trim() },
        accessToken
      );
      setNewComment("");
      await handleConversationChange();
    } catch (err) {
      console.error("Failed to add comment:", err);
      setCommentError(getApiErrorMessage(err, "Failed to add comment"));
    } finally {
      setIsSubmittingComment(false);
    }
  };

  // The write already succeeded by the time this runs, so a failure here must
  // not read as a failed write and invite the reader to send it twice.
  const handleConversationChange = async () => {
    try {
      await loadConversation();
      setRefreshError(null);
    } catch (err) {
      console.error("Failed to refresh reviews and comments:", err);
      setRefreshError("Your change was saved, but reviews and comments could not refresh.");
    }
  };

  const handleGitHubRetry = async () => {
    if (!accessToken || !pr) return;
    setIsRetryingGitHub(true);
    setGitHubRetryError(null);
    try {
      const updated = await pullRequestsApi.retryGitHubSync(
        projectId,
        pr.pr_number,
        accessToken,
      );
      setPR(updated);
    } catch (retryError) {
      setGitHubRetryError(
        getApiErrorMessage(retryError, "Could not retry the GitHub mirror."),
      );
    } finally {
      setIsRetryingGitHub(false);
    }
  };

  const formatDate = (timestamp: string) => {
    return new Date(timestamp).toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  };

  const getStatusIcon = () => {
    if (!pr) return null;
    switch (pr.status) {
      case "merged":
        return <GitMerge className="h-6 w-6 text-purple-600" />;
      case "closed":
        return <XCircle className="h-6 w-6 text-red-500" />;
      default:
        return <GitPullRequest className="h-6 w-6 text-green-600" />;
    }
  };

  const getStatusBadge = () => {
    if (!pr) return null;
    switch (pr.status) {
      case "merged":
        return (
          <span className="rounded-full bg-purple-100 px-3 py-1 text-sm font-medium text-purple-700 dark:bg-purple-900/30 dark:text-purple-400">
            Merged
          </span>
        );
      case "closed":
        return (
          <span className="rounded-full bg-red-100 px-3 py-1 text-sm font-medium text-red-700 dark:bg-red-900/30 dark:text-red-400">
            Closed
          </span>
        );
      default:
        return (
          <span className="rounded-full bg-green-100 px-3 py-1 text-sm font-medium text-green-700 dark:bg-green-900/30 dark:text-green-400">
            Open
          </span>
        );
    }
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-12">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-primary-600 border-t-transparent" />
      </div>
    );
  }

  if (error || !pr) {
    return (
      <LoadError
        message={error || "Pull request not found"}
        onRetry={() => void loadPR()}
      />
    );
  }

  const githubSyncStatus = pr.github_sync_status;
  const githubAttemptKey = pr.github_sync_last_attempted_at ?? "pending-without-timestamp";
  const isPendingStale = githubSyncStatus === "pending" && (
    timedOutGitHubAttempt === githubAttemptKey
    || !pr.github_sync_last_attempted_at
    || Date.now() >= Date.parse(pr.github_sync_last_attempted_at) + GITHUB_SYNC_STALE_MS
  );
  const canRetryGitHub = !!accessToken && (
    isSamePerson(currentUserId, pr.author_id)
    || userRole === "owner"
    || userRole === "admin"
  );

  return (
    <div className={cn("space-y-6", className)}>
      {/* Header */}
      <div className="flex items-start gap-4">
        {getStatusIcon()}
        <div className="flex-1">
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-semibold">{pr.title}</h1>
            <span className="text-xl text-slate-500">#{pr.pr_number}</span>
            {getStatusBadge()}
          </div>

          {/* Branch info */}
          <div className="mt-2 flex items-center gap-2 text-sm text-slate-500">
            <GitBranch className="h-4 w-4" />
            <span className="font-mono">{branchDisplayName(pr.source_branch)}</span>
            <ArrowRight className="h-4 w-4" />
            <span className="font-mono">{branchDisplayName(pr.target_branch)}</span>
          </div>

          {/* Meta info */}
          <div className="mt-2 flex flex-wrap items-center gap-4 text-sm text-slate-500">
            <Byline name={personName(pr.author, pr.author_id)} iconClassName="h-4 w-4" />
            <span className="flex items-center gap-1">
              <Clock className="h-4 w-4" />
              {pr.status === "merged" && pr.merged_at
                ? `merged ${formatDate(pr.merged_at)}`
                : `opened ${formatDate(pr.created_at)}`}
            </span>
            {githubSyncStatus === "synced" && pr.github_pr_url && (
              <a
                href={pr.github_pr_url}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-1 hover:text-primary-600"
              >
                <CircleCheck className="h-4 w-4 text-green-600" />
                GitHub mirror
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            )}
            {githubSyncStatus === "synced" && !pr.github_pr_url && (
              <span className="flex items-center gap-1 text-green-700 dark:text-green-400">
                <CircleCheck className="h-4 w-4" />
                Synced with GitHub
              </span>
            )}
            {githubSyncStatus === "pending" && !isPendingStale && (
              <span className="flex items-center gap-1 text-primary-700 dark:text-primary-400">
                <Loader2 className="h-4 w-4 animate-spin" />
                Syncing with GitHub…
              </span>
            )}
            {(githubSyncStatus === "failed" || isPendingStale) && (
              <span className="flex items-center gap-1 text-amber-700 dark:text-amber-400">
                <AlertTriangle className="h-4 w-4" />
                GitHub mirror needs attention
              </span>
            )}
            {githubSyncStatus === "not_configured" && (
              <span className="text-slate-500 dark:text-slate-400">
                GitHub mirror not configured
              </span>
            )}
          </div>
        </div>
      </div>

      {(githubSyncStatus === "failed" || isPendingStale || githubRetryError) && (
        <div
          role="status"
          aria-live="polite"
          className="flex flex-col gap-3 rounded-lg border border-amber-200 bg-amber-50 p-4 sm:flex-row sm:items-center sm:justify-between dark:border-amber-900/50 dark:bg-amber-900/20"
        >
          <div className="flex min-w-0 items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <div>
              <p className="text-sm font-medium text-amber-900 dark:text-amber-100">
                The OntoKit pull request is safe, but its GitHub mirror did not synchronize.
              </p>
              <p className="mt-0.5 text-sm text-amber-800 dark:text-amber-200">
                {githubRetryError
                  || (isPendingStale
                    ? "The last sync attempt did not finish. It is safe to retry."
                    : pr.github_sync_message)
                  || "Retry when the GitHub integration is available."}
              </p>
              {pr.github_sync_last_attempted_at && (
                <p className="mt-1 text-xs text-amber-700 dark:text-amber-300">
                  Last attempted {formatDate(pr.github_sync_last_attempted_at)}
                </p>
              )}
            </div>
          </div>
          {canRetryGitHub && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={handleGitHubRetry}
              disabled={isRetryingGitHub}
              className="shrink-0 gap-1.5 border-amber-300 bg-white hover:bg-amber-100 dark:border-amber-700 dark:bg-slate-800 dark:hover:bg-amber-900/30"
            >
              {isRetryingGitHub ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <RefreshCw className="h-4 w-4" />
              )}
              {isRetryingGitHub ? "Retrying…" : "Retry GitHub sync"}
            </Button>
          )}
        </div>
      )}

      {/* Description */}
      {pr.description && (
        <div className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-800">
          <p className="whitespace-pre-wrap text-slate-700 dark:text-slate-300">
            {pr.description}
          </p>
        </div>
      )}

      {/* Actions */}
      {accessToken && (
        <PRActions
          projectId={projectId}
          pr={pr}
          accessToken={accessToken}
          userRole={userRole}
          onUpdate={setPR}
          onReviewSubmitted={() => void handleConversationChange()}
        />
      )}

      {refreshError && (
        <LoadError message={refreshError} onRetry={() => void loadPR()} />
      )}

      {/* Tabs */}
      <div className="border-b border-slate-200 dark:border-slate-700">
        <div className="flex flex-wrap gap-x-4 gap-y-2">
          <button
            className={cn(
              "flex shrink-0 items-center gap-2 whitespace-nowrap border-b-2 px-1 pb-2 text-sm font-medium",
              activeTab === "conversation"
                ? "border-primary-600 text-primary-700 dark:border-primary-400 dark:text-primary-300"
                : "border-transparent text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
            )}
            aria-pressed={activeTab === "conversation"}
            onClick={() => setActiveTab("conversation")}
          >
            <MessageSquare className="h-4 w-4" />
            Conversation
            {comments.length > 0 && (
              <span className="rounded-full bg-slate-200 px-2 py-0.5 text-xs dark:bg-slate-700">
                {comments.length}
              </span>
            )}
          </button>
          <button
            className={cn(
              "flex shrink-0 items-center gap-2 whitespace-nowrap border-b-2 px-1 pb-2 text-sm font-medium",
              activeTab === "commits"
                ? "border-primary-600 text-primary-700 dark:border-primary-400 dark:text-primary-300"
                : "border-transparent text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
            )}
            aria-pressed={activeTab === "commits"}
            onClick={() => setActiveTab("commits")}
          >
            <GitCommit className="h-4 w-4" />
            Commits
            {pr.commits_ahead > 0 && (
              <span className="rounded-full bg-slate-200 px-2 py-0.5 text-xs dark:bg-slate-700">
                {pr.commits_ahead}
              </span>
            )}
          </button>
          <button
            className={cn(
              "flex shrink-0 items-center gap-2 whitespace-nowrap border-b-2 px-1 pb-2 text-sm font-medium",
              activeTab === "files"
                ? "border-primary-600 text-primary-700 dark:border-primary-400 dark:text-primary-300"
                : "border-transparent text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
            )}
            aria-pressed={activeTab === "files"}
            onClick={() => setActiveTab("files")}
          >
            <FileCode className="h-4 w-4" />
            Files Changed
          </button>
        </div>
      </div>

      {/* Tab Content */}
      <div>
        {activeTab === "conversation" && (
          <div className="space-y-6">
            {/* Reviews */}
            {reviews.length > 0 && (
              <div className="space-y-3">
                <h3 className="font-medium text-slate-900 dark:text-slate-100">
                  Reviews
                </h3>
                {reviews.map((review) => (
                  <div
                    key={review.id}
                    className="flex items-start gap-3 rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-800"
                  >
                    <div
                      className={cn(
                        "flex h-8 w-8 items-center justify-center rounded-full",
                        review.status === "approved"
                          ? "bg-green-100 text-green-600"
                          : review.status === "changes_requested"
                          ? "bg-red-100 text-red-600"
                          : "bg-slate-100 text-slate-600"
                      )}
                    >
                      {review.status === "approved" ? (
                        <Check className="h-4 w-4" />
                      ) : review.status === "changes_requested" ? (
                        <X className="h-4 w-4" />
                      ) : (
                        <MessageSquare className="h-4 w-4" />
                      )}
                    </div>
                    <div className="flex-1">
                      <div className="flex items-center gap-2">
                        {personName(review.reviewer, review.reviewer_id) && (
                          <span className="font-medium">
                            {personName(review.reviewer, review.reviewer_id)}
                          </span>
                        )}
                        <span
                          className={cn(
                            "text-sm",
                            review.status === "approved"
                              ? "text-green-700 dark:text-green-400"
                              : review.status === "changes_requested"
                              ? "text-red-700 dark:text-red-400"
                              : "text-slate-500"
                          )}
                        >
                          {review.status === "approved"
                            ? "approved"
                            : review.status === "changes_requested"
                            ? "requested changes"
                            : "commented"}
                        </span>
                        <span className="text-sm text-slate-500 dark:text-slate-400">
                          {formatDate(review.created_at)}
                        </span>
                      </div>
                      {review.body && (
                        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                          {review.body}
                        </p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Comments */}
            <div className="space-y-3">
              <h3 className="font-medium text-slate-900 dark:text-slate-100">
                Comments
              </h3>
              {/* Until the list loads, an empty thread would claim there are no comments. */}
              {conversationLoaded && (
                <PRCommentThread
                  projectId={projectId}
                  prNumber={prNumber}
                  comments={comments}
                  accessToken={accessToken || ""}
                  currentUserId={currentUserId}
                  onCommentsChange={() => void handleConversationChange()}
                />
              )}

              {/* Add comment form */}
              {accessToken && (
                <div className="border-t border-slate-200 pt-4 dark:border-slate-700">
                  <textarea
                    value={newComment}
                    onChange={(e) => setNewComment(e.target.value)}
                    placeholder="Leave a comment..."
                    rows={3}
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-primary-500 focus:outline-hidden dark:border-slate-600 dark:bg-slate-700"
                  />
                  {commentError && (
                    <p role="alert" className="mt-1 text-sm text-red-600 dark:text-red-400">
                      {commentError}
                    </p>
                  )}
                  <div className="mt-2 flex justify-end">
                    <Button
                      size="sm"
                      onClick={handleAddComment}
                      disabled={isSubmittingComment || !newComment.trim()}
                    >
                      Comment
                    </Button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {activeTab === "commits" && (
          <div className="space-y-3">
            {isLoadingCommits ? (
              <div className="flex items-center justify-center py-8">
                <div className="h-6 w-6 animate-spin rounded-full border-2 border-primary-600 border-t-transparent" />
              </div>
            ) : commitsError ? (
              <LoadError message={commitsError} onRetry={() => void loadCommits()} />
            ) : commits.length === 0 ? (
              <div className="text-center text-sm text-slate-500 py-8">
                No commits found
              </div>
            ) : (
              commits.map((commit) => (
                <div
                  key={commit.hash}
                  className="flex items-start gap-3 rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-800"
                >
                  <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-slate-100 dark:bg-slate-700">
                    <GitCommit className="h-4 w-4 text-slate-600 dark:text-slate-400" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-slate-900 dark:text-slate-100">
                      {commit.message.split("\n")[0]}
                    </p>
                    <div className="mt-1 flex flex-wrap items-center gap-3 text-sm text-slate-500">
                      <Byline name={commit.author_name} />
                      <span className="flex items-center gap-1">
                        <Clock className="h-3 w-3" />
                        {formatDate(commit.timestamp)}
                      </span>
                      <code className="rounded-sm bg-slate-100 px-1.5 py-0.5 font-mono text-xs text-slate-700 dark:bg-slate-700 dark:text-slate-200">
                        {commit.short_hash}
                      </code>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {activeTab === "files" && (
          <div className="space-y-4">
            {isLoadingDiff ? (
              <div className="flex items-center justify-center py-8">
                <div className="h-6 w-6 animate-spin rounded-full border-2 border-primary-600 border-t-transparent" />
              </div>
            ) : diffError ? (
              <LoadError message={diffError} onRetry={() => void loadDiff()} />
            ) : fileChanges.length === 0 ? (
              <div className="text-center text-sm text-slate-500 py-8">
                No file changes found
              </div>
            ) : (
              <>
                {/* Stats summary */}
                {diffStats && (
                  <div className="flex items-center gap-4 rounded-lg border border-slate-200 bg-slate-50 px-4 py-2 text-sm dark:border-slate-700 dark:bg-slate-800">
                    <span className="text-slate-600 dark:text-slate-400">
                      {diffStats.filesChanged} file{diffStats.filesChanged !== 1 ? "s" : ""} changed
                    </span>
                    <span className="text-green-600 dark:text-green-400">
                      +{diffStats.additions}
                    </span>
                    <span className="text-red-600 dark:text-red-400">
                      -{diffStats.deletions}
                    </span>
                  </div>
                )}

                {/* File list */}
                <div className="space-y-2">
                  {fileChanges.map((file) => {
                    const isExpanded = expandedFiles.has(file.path);
                    const toggleExpanded = () => {
                      setExpandedFiles((prev) => {
                        const next = new Set(prev);
                        if (next.has(file.path)) {
                          next.delete(file.path);
                        } else {
                          next.add(file.path);
                        }
                        return next;
                      });
                    };

                    return (
                      <div
                        key={file.path}
                        className="rounded-lg border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-800 overflow-hidden"
                      >
                        {/* File header */}
                        <button
                          onClick={toggleExpanded}
                          className="flex w-full items-center justify-between px-4 py-3 hover:bg-slate-50 dark:hover:bg-slate-700/50"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            {file.patch ? (
                              isExpanded ? (
                                <ChevronDown className="h-4 w-4 flex-shrink-0 text-slate-400" />
                              ) : (
                                <ChevronRight className="h-4 w-4 flex-shrink-0 text-slate-400" />
                              )
                            ) : (
                              <div className="h-4 w-4 flex-shrink-0" />
                            )}
                            <FileCode className={cn(
                              "h-4 w-4 flex-shrink-0",
                              file.change_type === "added" && "text-green-600",
                              file.change_type === "deleted" && "text-red-600",
                              file.change_type === "modified" && "text-amber-600",
                              file.change_type === "renamed" && "text-blue-600"
                            )} />
                            <div className="min-w-0 text-left">
                              <span className="font-mono text-sm truncate block">
                                {file.path}
                              </span>
                              {file.change_type === "renamed" && file.old_path && (
                                <span className="text-xs text-slate-500">
                                  renamed from {file.old_path}
                                </span>
                              )}
                            </div>
                            <span className={cn(
                              "flex-shrink-0 rounded-sm px-1.5 py-0.5 text-xs font-medium",
                              file.change_type === "added" && "bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400",
                              file.change_type === "deleted" && "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400",
                              file.change_type === "modified" && "bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400",
                              file.change_type === "renamed" && "bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400"
                            )}>
                              {file.change_type}
                            </span>
                          </div>
                          <div className="flex items-center gap-2 text-sm">
                            {file.additions > 0 && (
                              <span className="text-green-600 dark:text-green-400">
                                +{file.additions}
                              </span>
                            )}
                            {file.deletions > 0 && (
                              <span className="text-red-600 dark:text-red-400">
                                -{file.deletions}
                              </span>
                            )}
                          </div>
                        </button>

                        {/* Diff content */}
                        {isExpanded && file.patch && (
                          <div className="border-t border-slate-200 dark:border-slate-700 overflow-x-auto">
                            <pre className="text-xs leading-relaxed">
                              {file.patch.split("\n").map((line, idx) => {
                                let bgClass = "";
                                let textClass = "text-slate-700 dark:text-slate-300";

                                if (line.startsWith("+") && !line.startsWith("+++")) {
                                  bgClass = "bg-green-50 dark:bg-green-900/20";
                                  textClass = "text-green-800 dark:text-green-300";
                                } else if (line.startsWith("-") && !line.startsWith("---")) {
                                  bgClass = "bg-red-50 dark:bg-red-900/20";
                                  textClass = "text-red-800 dark:text-red-300";
                                } else if (line.startsWith("@@")) {
                                  bgClass = "bg-blue-50 dark:bg-blue-900/20";
                                  textClass = "text-blue-700 dark:text-blue-300";
                                }

                                return (
                                  <div
                                    key={idx}
                                    className={cn("px-4 py-0.5 font-mono whitespace-pre", bgClass, textClass)}
                                  >
                                    {line || " "}
                                  </div>
                                );
                              })}
                            </pre>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
