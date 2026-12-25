"use client";

import { branchDisplayName } from "@/lib/ontology/suggestionBranch";
import { useState, useEffect } from "react";
import {
  pullRequestsApi,
  type PullRequest,
  type ReviewCreate,
} from "@/lib/api/pullRequests";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { ApiError, getApiErrorMessage } from "@/lib/api/client";
import { reviewHref } from "@/lib/review/reviewUrl";
import { cn } from "@/lib/utils";
import {
  AlertTriangle,
  GitMerge,
  XCircle,
  Check,
  X,
  MessageSquare,
  Loader2,
  RotateCcw,
  Trash2,
  ExternalLink,
} from "lucide-react";
import Link from "next/link";
import { branchesApi } from "@/lib/api/revisions";

interface PRActionsProps {
  projectId: string;
  pr: PullRequest;
  accessToken: string;
  userRole?: string;
  onUpdate: (pr: PullRequest) => void;
  /** Called once the server has accepted a review, so the list can show it. */
  onReviewSubmitted?: () => void;
  className?: string;
}

/** A merge or reopen the server refused because the pull request or its branches moved on. */
interface PRConflict {
  action: "merge" | "reopen";
  /** The pull request as it stands now, when the refusal turned out to be old news. */
  decided: PullRequest["status"] | null;
  reason: string;
}

const isConflict = (err: unknown) => err instanceof ApiError && err.status === 409;

function conflictTitle({ action, decided }: PRConflict): string {
  if (decided === "merged") return "This pull request was already merged.";
  if (decided === "closed") return "This pull request was closed before it could merge.";
  if (decided === "open") return "This pull request is already open.";
  return action === "merge" ? "This pull request was not merged." : "This pull request was not reopened.";
}

// One tab stop each: a Button inside a Link would make two.
const NEXT_STEP_LINK = "inline-flex h-8 items-center rounded-md border border-amber-300 bg-white px-3 text-sm font-medium text-amber-900 hover:bg-amber-100 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-amber-500 dark:border-amber-700 dark:bg-slate-800 dark:text-amber-100 dark:hover:bg-amber-900/30";

function ConflictNotice({ conflict, projectId, pr }: { conflict: PRConflict; projectId: string; pr: PullRequest }) {
  return (
    <div
      role="alert"
      className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm dark:border-amber-900/50 dark:bg-amber-900/20"
    >
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <p className="font-medium text-amber-900 dark:text-amber-100">{conflictTitle(conflict)}</p>
        {!conflict.decided && (
          <>
            <p className="mt-0.5 break-words text-amber-800 dark:text-amber-200">{conflict.reason}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              {conflict.action === "merge" ? (
                <Link
                  className={NEXT_STEP_LINK}
                  href={reviewHref(projectId, { base: pr.target_branch, head: pr.source_branch, view: "list" })}
                >
                  Compare branches
                </Link>
              ) : (
                <Link className={NEXT_STEP_LINK} href={`/projects/${projectId}/pull-requests`}>See pull requests</Link>
              )}
              <Link
                className={NEXT_STEP_LINK}
                href={`/projects/${projectId}/editor?branch=${encodeURIComponent(pr.source_branch)}`}
              >
                Edit source branch
              </Link>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export function PRActions({
  projectId,
  pr,
  accessToken,
  userRole,
  onUpdate,
  onReviewSubmitted,
  className,
}: PRActionsProps) {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState<PRConflict | null>(null);
  const [showReviewForm, setShowReviewForm] = useState(false);
  const [reviewBody, setReviewBody] = useState("");
  const [showMergeDialog, setShowMergeDialog] = useState(false);
  const [showCloseDialog, setShowCloseDialog] = useState(false);
  const [showReopenDialog, setShowReopenDialog] = useState(false);
  const [deleteSourceBranch, setDeleteSourceBranch] = useState(true);
  const [showDeleteBranchDialog, setShowDeleteBranchDialog] = useState(false);
  const [sourceBranchExists, setSourceBranchExists] = useState<boolean | null>(null);

  const canMerge = userRole === "owner" || userRole === "admin";
  const canReview = userRole === "owner" || userRole === "admin";
  const canReopen = userRole === "owner" || userRole === "admin";
  const isClosed = pr.status === "closed";
  const isMerged = pr.status === "merged";

  // Check if source branch exists when viewing a merged PR
  useEffect(() => {
    if (isMerged && sourceBranchExists === null) {
      branchesApi
        .list(projectId, accessToken)
        .then((response) => {
          const branchNames = response.items.map((b) => b.name);
          setSourceBranchExists(branchNames.includes(pr.source_branch));
        })
        .catch(() => {
          // If we can't fetch branches, assume branch might exist to show delete button
          setSourceBranchExists(true);
        });
    }
  }, [isMerged, sourceBranchExists, projectId, accessToken, pr.source_branch]);

  // The dialog closes on a conflict: retrying from it would fail the same way,
  // and the pull request behind it may already show a different state.
  const showConflict = async (action: PRConflict["action"], reason: string) => {
    let decided: PRConflict["decided"] = null;
    try {
      const current = await pullRequestsApi.get(projectId, pr.pr_number, accessToken);
      if (current.status !== pr.status) decided = current.status;
      onUpdate(current);
    } catch (err) {
      console.error("Failed to refresh the pull request after a conflict:", err);
    }
    setConflict({ action, decided, reason });
  };

  const handleMerge = async () => {
    setConflict(null);
    try {
      const result = await pullRequestsApi.merge(
        projectId,
        pr.pr_number,
        { delete_source_branch: deleteSourceBranch },
        accessToken
      );
      if (result?.success === false) {
        return await showConflict("merge", result.message || "The server did not say why.");
      }
    } catch (err) {
      if (!isConflict(err)) throw err;
      return await showConflict("merge", getApiErrorMessage(err, "The server did not say why."));
    }

    // The merge is done. If the refresh fails, say so from what we know: an
    // error here would offer to merge a second time.
    let updatedPR: PullRequest = { ...pr, status: "merged", can_merge: false };
    try {
      updatedPR = await pullRequestsApi.get(projectId, pr.pr_number, accessToken);
    } catch (err) {
      console.error("Failed to refresh the merged pull request:", err);
    }
    onUpdate(updatedPR);

    // Track if we didn't delete the branch
    if (!deleteSourceBranch) {
      setSourceBranchExists(true);
    } else {
      setSourceBranchExists(false);
    }
  };

  const handleDeleteSourceBranch = async () => {
    await branchesApi.delete(projectId, pr.source_branch, accessToken);
    setSourceBranchExists(false);
  };

  const handleClose = async () => {
    const updatedPR = await pullRequestsApi.close(
      projectId,
      pr.pr_number,
      accessToken
    );
    onUpdate(updatedPR);
  };

  const handleReopen = async () => {
    setConflict(null);
    try {
      onUpdate(await pullRequestsApi.reopen(projectId, pr.pr_number, accessToken));
    } catch (err) {
      if (!isConflict(err)) throw err;
      await showConflict("reopen", getApiErrorMessage(err, "The server did not say why."));
    }
  };

  const handleReview = async (status: ReviewCreate["status"]) => {
    setIsSubmitting(true);
    setError(null);

    try {
      await pullRequestsApi.createReview(
        projectId,
        pr.pr_number,
        {
          status,
          body: reviewBody.trim() || undefined,
        },
        accessToken
      );
      setShowReviewForm(false);
      setReviewBody("");
      onReviewSubmitted?.();

      // Refresh PR data. The review is already in, so a failure here must not
      // look like a failed review.
      try {
        onUpdate(await pullRequestsApi.get(projectId, pr.pr_number, accessToken));
      } catch (err) {
        console.error("Failed to refresh the reviewed pull request:", err);
        setError("Your review was submitted. Reload the page to see the latest status.");
      }
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Failed to submit review";
      setError(message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const conflictNotice = conflict && <ConflictNotice conflict={conflict} projectId={projectId} pr={pr} />;

  // Merged PRs - show option to delete source branch and navigate to editor
  if (isMerged) {
    return (
      <div className={cn("space-y-4", className)}>
        {conflictNotice}
        <div className="rounded-lg border border-green-200 bg-green-50 p-4 dark:border-green-900/50 dark:bg-green-900/20">
          <p className="mb-3 text-sm text-green-800 dark:text-green-200">
            This pull request was merged into <strong>{branchDisplayName(pr.target_branch)}</strong>.
          </p>

          <div className="flex flex-wrap gap-2">
            <Link href={`/projects/${projectId}/editor?branch=${encodeURIComponent(pr.target_branch)}`}>
              <Button size="sm" className="gap-1">
                <ExternalLink className="h-4 w-4" />
                Continue to Editor
              </Button>
            </Link>

            {sourceBranchExists === null && (
              <Button
                size="sm"
                variant="outline"
                disabled
                className="gap-1"
              >
                <Loader2 className="h-4 w-4 animate-spin" />
                Checking branch...
              </Button>
            )}

            {sourceBranchExists === true && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => setShowDeleteBranchDialog(true)}
                className="gap-1"
              >
                <Trash2 className="h-4 w-4" />
                Delete Branch &ldquo;{branchDisplayName(pr.source_branch)}&rdquo;
              </Button>
            )}

            {sourceBranchExists === false && (
              <span className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-100 px-3 py-1.5 text-sm text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400">
                <Check className="h-4 w-4" />
                Branch &ldquo;{branchDisplayName(pr.source_branch)}&rdquo; deleted
              </span>
            )}
          </div>
        </div>

        {/* Delete Branch Confirmation Dialog */}
        <ConfirmDialog
          open={showDeleteBranchDialog}
          onOpenChange={setShowDeleteBranchDialog}
          onConfirm={handleDeleteSourceBranch}
          title="Delete Branch"
          description={`Are you sure you want to delete the branch "${branchDisplayName(pr.source_branch)}"? This action cannot be undone.`}
          confirmLabel="Delete Branch"
          variant="danger"
        />
      </div>
    );
  }

  // Closed PRs can be reopened
  if (isClosed) {
    return (
      <div className={cn("space-y-4", className)}>
        {conflictNotice}
        {error && (
          <div role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-600 dark:bg-red-900/20 dark:text-red-400">
            {error}
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          {canReopen && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setShowReopenDialog(true)}
              disabled={isSubmitting}
              className="gap-1"
            >
              {isSubmitting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <RotateCcw className="h-4 w-4" />
              )}
              Reopen
            </Button>
          )}
        </div>

        {/* Reopen Confirmation Dialog */}
        <ConfirmDialog
          open={showReopenDialog}
          onOpenChange={setShowReopenDialog}
          onConfirm={handleReopen}
          title="Reopen Pull Request"
          description={`Are you sure you want to reopen "${pr.title}"?`}
          confirmLabel="Reopen"
          variant="default"
        />
      </div>
    );
  }

  return (
    <div className={cn("space-y-4", className)}>
      {conflictNotice}
      {error && (
        <div role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-600 dark:bg-red-900/20 dark:text-red-400">
          {error}
        </div>
      )}

      {/* Review Form */}
      {showReviewForm ? (
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 dark:border-slate-700 dark:bg-slate-800/50">
          <h4 className="mb-2 font-medium">Submit Review</h4>
          <textarea
            value={reviewBody}
            onChange={(e) => setReviewBody(e.target.value)}
            placeholder="Leave a comment (optional)"
            aria-label="Review comment"
            rows={3}
            className="mb-3 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-primary-500 focus:outline-hidden dark:border-slate-600 dark:bg-slate-700"
          />
          <div className="flex flex-wrap gap-2">
            {canReview && (
              <>
                <Button
                  size="sm"
                  onClick={() => handleReview("approved")}
                  disabled={isSubmitting}
                  className="gap-1 bg-green-600 hover:bg-green-500"
                >
                  <Check className="h-4 w-4" />
                  Approve
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => handleReview("changes_requested")}
                  disabled={isSubmitting}
                  className="gap-1 border-red-300 text-red-600 hover:bg-red-50 dark:border-red-700 dark:hover:bg-red-900/20"
                >
                  <X className="h-4 w-4" />
                  Request Changes
                </Button>
              </>
            )}
            <Button
              size="sm"
              variant="secondary"
              onClick={() => handleReview("commented")}
              disabled={isSubmitting}
              className="gap-1"
            >
              <MessageSquare className="h-4 w-4" />
              Comment
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setShowReviewForm(false);
                setReviewBody("");
              }}
              disabled={isSubmitting}
            >
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          {/* Review button */}
          <Button
            size="sm"
            variant="secondary"
            onClick={() => setShowReviewForm(true)}
            disabled={isSubmitting}
            className="gap-1"
          >
            <MessageSquare className="h-4 w-4" />
            Review
          </Button>

          {/* Merge button */}
          {canMerge && (
            <Button
              size="sm"
              onClick={() => setShowMergeDialog(true)}
              disabled={isSubmitting || !pr.can_merge}
              className="gap-1"
              title={
                !pr.can_merge
                  ? "Cannot merge: approval requirements not met"
                  : undefined
              }
            >
              {isSubmitting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <GitMerge className="h-4 w-4" />
              )}
              Merge
            </Button>
          )}

          {/* Close button */}
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setShowCloseDialog(true)}
            disabled={isSubmitting}
            className="gap-1 text-red-600 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-900/20"
          >
            <XCircle className="h-4 w-4" />
            Close
          </Button>
        </div>
      )}

      {/* Merge Confirmation Dialog */}
      <ConfirmDialog
        open={showMergeDialog}
        onOpenChange={setShowMergeDialog}
        onConfirm={handleMerge}
        title="Merge Pull Request"
        description={`Are you sure you want to merge "${pr.title}" into ${branchDisplayName(pr.target_branch)}?`}
        confirmLabel="Merge"
        variant="default"
      >
        <label className="flex items-center gap-2 py-2">
          <input
            type="checkbox"
            checked={deleteSourceBranch}
            onChange={(e) => setDeleteSourceBranch(e.target.checked)}
            className="h-4 w-4 rounded-sm border-slate-300 text-primary-600 focus:ring-primary-500"
          />
          <span className="text-sm text-slate-700 dark:text-slate-300">
            Delete source branch &ldquo;{branchDisplayName(pr.source_branch)}&rdquo; after merging
          </span>
        </label>
      </ConfirmDialog>

      {/* Close Confirmation Dialog */}
      <ConfirmDialog
        open={showCloseDialog}
        onOpenChange={setShowCloseDialog}
        onConfirm={handleClose}
        title="Close Pull Request"
        description={`Are you sure you want to close "${pr.title}"? This will not delete the branch and can be reopened later.`}
        confirmLabel="Close PR"
        variant="danger"
      />

      {/* Merge status */}
      {!pr.can_merge && canMerge && (
        <p className="text-sm text-amber-600 dark:text-amber-400">
          This pull request requires additional approvals before it can be merged.
          Current: {pr.approval_count} approvals
        </p>
      )}
    </div>
  );
}
