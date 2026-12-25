"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  pullRequestsApi,
  type PRStatus,
  type PullRequest,
} from "@/lib/api/pullRequests";
import { isAccessRefused } from "@/lib/api/client";
import { PRListItem } from "./PRListItem";
import { cn } from "@/lib/utils";
import { GitPullRequest } from "lucide-react";
import { Button } from "@/components/ui/button";

interface PRListProps {
  projectId: string;
  accessToken?: string;
  defaultStatus?: PRStatus | "all";
  className?: string;
}

export function PRList({
  projectId,
  accessToken,
  defaultStatus = "open",
  className,
}: PRListProps) {
  const [prs, setPrs] = useState<PullRequest[]>([]);
  const [total, setTotal] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<PRStatus | "all">(defaultStatus);
  const [skip, setSkip] = useState(0);
  const limit = 20;
  // Only the latest request may update the list: switching tabs or pages
  // while an earlier request is in flight must not let it land last.
  const latestRequest = useRef(0);

  // What the list on screen answers. A refreshed token asks the same thing again,
  // so that load runs behind the list and replaces it only with an answer.
  const shownRef = useRef<string | null>(null);

  const loadPRs = useCallback(async () => {
    if (!projectId) return;
    const request = ++latestRequest.current;
    const isLatest = () => request === latestRequest.current;

    const asked = JSON.stringify([projectId, !!accessToken, statusFilter, skip]);
    const isBehind = shownRef.current === asked;
    if (!isBehind) {
      shownRef.current = null;
      setIsLoading(true);
      setError(null);
    }

    try {
      const status = statusFilter === "all" ? undefined : statusFilter;
      const response = await pullRequestsApi.list(
        projectId,
        accessToken,
        status,
        undefined,
        skip,
        limit
      );
      if (!isLatest()) return;
      // Merges and closes shrink the list; step back when this page no longer exists.
      if (response.items.length === 0 && skip > 0 && response.total <= skip) {
        setSkip(Math.max(0, Math.ceil(response.total / limit) - 1) * limit);
        return;
      }
      shownRef.current = asked;
      setPrs(response.items);
      setTotal(response.total);
    } catch (err) {
      if (!isLatest() || (isBehind && !isAccessRefused(err))) return;
      shownRef.current = null;
      const message =
        err instanceof Error ? err.message : "Failed to load pull requests";
      setError(message);
    } finally {
      if (isLatest()) setIsLoading(false);
    }
  }, [projectId, accessToken, statusFilter, skip]);

  useEffect(() => {
    loadPRs();
  }, [loadPRs]);

  const handleStatusChange = (newStatus: PRStatus | "all") => {
    setStatusFilter(newStatus);
    setSkip(0);
  };

  const statusTabs: { value: PRStatus | "all"; label: string }[] = [
    { value: "open", label: "Open" },
    { value: "merged", label: "Merged" },
    { value: "closed", label: "Closed" },
    { value: "all", label: "All" },
  ];

  return (
    <div className={cn("space-y-4", className)}>
      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <div className="flex gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
          {statusTabs.map((tab) => (
            <button
              key={tab.value}
              type="button"
              aria-pressed={statusFilter === tab.value}
              className={cn(
                "rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
                statusFilter === tab.value
                  ? "bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-slate-100"
                  : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
              )}
              onClick={() => handleStatusChange(tab.value)}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Until this tab's answer arrives, the total is the last tab's or none, so say nothing. */}
        {!error && !isLoading && (
          <span className="text-sm text-slate-500">
            {total} pull request{total !== 1 ? "s" : ""}
          </span>
        )}
      </div>

      {/* Loading state */}
      {isLoading ? (
        <div className="flex items-center justify-center py-12">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-primary-600 border-t-transparent" />
        </div>
      ) : error ? (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-8 text-center text-red-600 dark:border-red-900 dark:bg-red-900/20 dark:text-red-400">
          <p role="alert">{error}</p>
          <Button type="button" variant="outline" size="sm" className="mt-4" onClick={() => void loadPRs()}>
            Try again
          </Button>
        </div>
      ) : prs.length === 0 ? (
        <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-12 text-center dark:border-slate-700 dark:bg-slate-800/50">
          <GitPullRequest className="mx-auto h-12 w-12 text-slate-300 dark:text-slate-600" />
          <h3 className="mt-4 font-medium text-slate-900 dark:text-slate-100">
            No pull requests
          </h3>
          <p className="mt-1 text-sm text-slate-500">
            {statusFilter === "open"
              ? "There are no open pull requests for this project."
              : statusFilter === "merged"
              ? "No pull requests have been merged yet."
              : statusFilter === "closed"
              ? "No pull requests have been closed."
              : "No pull requests have been created for this project."}
          </p>
        </div>
      ) : (
        <>
          {/* PR List */}
          <div className="space-y-3">
            {prs.map((pr) => (
              <PRListItem key={pr.id} pr={pr} projectId={projectId} />
            ))}
          </div>

          {/* Pagination */}
          {total > limit && (
            <div className="flex items-center justify-between border-t border-slate-200 pt-4 dark:border-slate-700">
              <button
                className="text-sm text-slate-600 hover:text-slate-900 disabled:opacity-50 dark:text-slate-400 dark:hover:text-slate-100"
                disabled={skip === 0}
                onClick={() => setSkip(Math.max(0, skip - limit))}
              >
                Previous
              </button>
              <span className="text-sm text-slate-500">
                {skip + 1}-{Math.min(skip + limit, total)} of {total}
              </span>
              <button
                className="text-sm text-slate-600 hover:text-slate-900 disabled:opacity-50 dark:text-slate-400 dark:hover:text-slate-100"
                disabled={skip + limit >= total}
                onClick={() => setSkip(skip + limit)}
              >
                Next
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
