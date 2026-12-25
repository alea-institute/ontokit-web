"use client";

import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { getApiErrorMessage } from "@/lib/api/client";

interface LoadFailureProps {
  /** What did not load, as a full sentence. */
  message: string;
  error?: unknown;
  isRetrying?: boolean;
  onRetry: () => void;
}

/** Stands where a list or form would, so a failed load never reads as "nothing here". */
export function LoadFailure({ message, error, isRetrying = false, onRetry }: LoadFailureProps) {
  return (
    <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900/50 dark:bg-red-900/20 dark:text-red-400">
      <p role="alert">{`${message} ${error ? getApiErrorMessage(error, "") : ""}`.trim()}</p>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="mt-2"
        aria-disabled={isRetrying}
        onClick={() => { if (!isRetrying) onRetry(); }}
      >
        {isRetrying ? "Trying again..." : "Try again"}
      </Button>
    </div>
  );
}

interface LoadedProps {
  query: { data: unknown; error: unknown; isFetching: boolean; refetch: () => unknown };
  /** What did not load, as a full sentence. */
  message: string;
  children: ReactNode;
}

/** Shows its children once the query has data: before that, their values would be defaults. */
export function Loaded({ query: { data, error, isFetching, refetch }, message, children }: LoadedProps) {
  // Trying again clears the query's error, so the last one is kept until an answer arrives.
  const [lastError, setLastError] = useState(error);
  if (error && error !== lastError) setLastError(error);

  if (data !== undefined) return children;
  if (lastError) {
    return <LoadFailure message={message} error={lastError} isRetrying={isFetching} onRetry={() => void refetch()} />;
  }
  return (
    <div className="flex items-center justify-center p-4">
      <div className="h-5 w-5 animate-spin rounded-full border-2 border-primary-200 border-t-primary-600" />
    </div>
  );
}
