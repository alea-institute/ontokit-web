"use client";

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
