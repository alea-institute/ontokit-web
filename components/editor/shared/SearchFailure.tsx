/** Stands where "No results" would, so a failed search never reads as an empty one. */
export function SearchFailure({ onRetry, message = "The search failed, so matches may exist." }: { onRetry: () => void; message?: string }) {
  return (
    <div className="flex flex-col items-center gap-2 px-3 py-3 text-center text-sm">
      <p role="alert" className="text-red-700 dark:text-red-400">{message}</p>
      <button
        type="button"
        onClick={onRetry}
        className="rounded-md border border-slate-300 px-3 py-1 font-medium text-slate-700 hover:bg-slate-50 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary-500 max-md:min-h-11 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-600"
      >
        Search again
      </button>
    </div>
  );
}
