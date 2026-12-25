"use client";

import { useEffect, useState } from "react";
import { AlertCircle, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { getApiErrorMessage } from "@/lib/api/client";
import { githubIntegrationApi, type GitHubIntegration } from "@/lib/api/pullRequests";
import { cn } from "@/lib/utils";

const SYNCING_POLL_MS = 5000;

type SyncState = "in-sync" | "syncing" | "conflict" | "error" | "stopped";

/** `sync_enabled: false` outranks the status: a sync that is off is never "in sync". */
function syncState({ sync_enabled, sync_status, sync_error }: GitHubIntegration): SyncState | null {
  if (sync_status === "conflict") return "conflict";
  if (!sync_enabled) return "stopped";
  if (sync_status === "syncing") return "syncing";
  if (sync_status === "idle") return "in-sync";
  if (sync_status === "error") return "error";
  // A status this client does not know still has a reason worth showing.
  return sync_error ? "stopped" : null;
}

const PROBLEM_TITLE = {
  conflict: "Merge conflict detected",
  error: "Sync error",
  stopped: "Sync stopped",
} as const;

interface GitHubSyncStatusProps {
  projectId: string;
  integration: GitHubIntegration;
  accessToken?: string;
  onIntegrationUpdate: (integration: GitHubIntegration) => void;
}

export function GitHubSyncStatus({ projectId, integration, accessToken, onIntegrationUpdate }: GitHubSyncStatusProps) {
  const [isRetrying, setIsRetrying] = useState(false);
  const [retryError, setRetryError] = useState<string | null>(null);
  const [retryAccepted, setRetryAccepted] = useState(false);
  const state = syncState(integration);

  // "Syncing..." must end on its own once the server is done.
  useEffect(() => {
    if (state !== "syncing" || !accessToken) return;
    let live = true;
    const timer = setInterval(async () => {
      try {
        const current = await githubIntegrationApi.get(projectId, accessToken);
        if (live && current) onIntegrationUpdate(current);
      } catch (err) {
        console.error("Failed to refresh the GitHub sync status:", err);
      }
    }, SYNCING_POLL_MS);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [state, projectId, accessToken, onIntegrationUpdate]);

  const handleRetry = async () => {
    if (!accessToken) return;
    setIsRetrying(true);
    setRetryError(null);
    setRetryAccepted(false);
    try {
      const updated = await githubIntegrationApi.update(projectId, { sync_enabled: true }, accessToken);
      onIntegrationUpdate(updated);
      // "Syncing" and "In sync" speak for themselves; an old error left in place needs explaining.
      setRetryAccepted(updated.sync_enabled && !["idle", "syncing"].includes(updated.sync_status));
    } catch (err) {
      setRetryError(getApiErrorMessage(err, "Could not restart the sync."));
    } finally {
      setIsRetrying(false);
    }
  };

  if (state === null) return null;

  if (state === "in-sync") {
    return (
      <div className="flex items-center gap-2 rounded-lg border border-green-200 bg-green-50 p-3 dark:border-green-900/50 dark:bg-green-900/20">
        <div className="h-2 w-2 rounded-full bg-green-500" />
        <p className="text-sm text-green-700 dark:text-green-300">
          In sync
          {integration.ontology_file_path && (
            <span className="ml-1 text-green-600 dark:text-green-400">
              &mdash; {integration.ontology_file_path}
            </span>
          )}
        </p>
      </div>
    );
  }

  if (state === "syncing") {
    return (
      <div className="flex items-center gap-2 rounded-lg border border-blue-200 bg-blue-50 p-3 dark:border-blue-900/50 dark:bg-blue-900/20">
        <RefreshCw className="h-4 w-4 animate-spin text-blue-600 dark:text-blue-400" />
        <p className="text-sm text-blue-700 dark:text-blue-300">Syncing...</p>
      </div>
    );
  }

  const isConflict = state === "conflict";
  const tone = isConflict
    ? { box: "border-red-200 bg-red-50 dark:border-red-900/50 dark:bg-red-900/20", title: "text-red-700 dark:text-red-300", text: "text-red-600 dark:text-red-400" }
    : { box: "border-amber-200 bg-amber-50 dark:border-amber-900/50 dark:bg-amber-900/20", title: "text-amber-700 dark:text-amber-300", text: "text-amber-700 dark:text-amber-400" };
  // An integration without an owner has no GitHub token to sync with, so a retry cannot work.
  const canRetry = !!accessToken && !!integration.connected_by_user_id;

  return (
    <div className={cn("flex flex-col gap-3 rounded-lg border p-3 sm:flex-row sm:items-center sm:justify-between", tone.box)}>
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <AlertCircle className={cn("h-4 w-4 shrink-0", tone.text)} aria-hidden="true" />
          <p className={cn("text-sm font-medium", tone.title)}>{PROBLEM_TITLE[state]}</p>
        </div>
        {integration.sync_error && (
          <p className={cn("mt-1 break-words text-xs", tone.text)}>{integration.sync_error}</p>
        )}
        {isConflict && (
          <p className={cn("mt-2 text-xs", tone.text)}>
            Sync is paused. Resolve the conflict by force-pushing from OntoKit or resetting to the remote version.
          </p>
        )}
        <div role="status" className={cn("text-xs", tone.text)}>
          {retryAccepted && !isRetrying && (
            <p className="mt-2">Sync is on again. This message clears after the next successful sync.</p>
          )}
        </div>
        {retryError && (
          <p role="alert" className="mt-2 break-words text-xs text-red-700 dark:text-red-400">{retryError}</p>
        )}
      </div>
      {canRetry && (
        <Button type="button" variant="outline" size="sm" onClick={handleRetry} disabled={isRetrying} className="shrink-0 gap-1.5 self-start sm:self-center">
          <RefreshCw className={cn("h-4 w-4", isRetrying && "animate-spin")} aria-hidden="true" />
          {isRetrying ? "Retrying..." : "Retry sync"}
        </Button>
      )}
    </div>
  );
}
