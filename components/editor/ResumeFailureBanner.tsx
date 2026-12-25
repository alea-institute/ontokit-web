"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

interface ResumeFailureBannerProps {
  /** Why the suggestion could not be resumed, or null while an attempt runs. */
  error: string | null;
  suggestionsHref: string;
  onRetry: () => void;
}

/** Explains a refused "Resume Editing" and offers the two ways forward. */
export function ResumeFailureBanner({ error, suggestionsHref, onRetry }: ResumeFailureBannerProps) {
  // The reason stays readable, and the pressed button keeps focus, during a retry.
  const [lastError, setLastError] = useState(error);
  useEffect(() => { if (error) setLastError(error); }, [error]);

  const reason = error ?? lastError;
  if (!reason) return null;
  const isRetrying = !error;
  const controlClass = "rounded-md border border-red-300 px-3 py-1 font-medium hover:bg-red-100 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-red-500 max-md:min-h-11 max-md:content-center dark:border-red-800 dark:hover:bg-red-900/40";

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-red-200 bg-red-50 px-4 py-2 text-sm text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-300">
      <p role="alert" className="min-w-0 flex-1 basis-64 wrap-break-word">
        {reason} The editor is read-only.
      </p>
      <div className="flex gap-2">
        <button
          type="button"
          aria-disabled={isRetrying}
          onClick={() => { if (!isRetrying) onRetry(); }}
          className={`${controlClass} aria-disabled:opacity-60`}
        >
          {isRetrying ? "Trying again..." : "Try again"}
        </button>
        <Link href={suggestionsHref} className={controlClass}>My Suggestions</Link>
      </div>
    </div>
  );
}
