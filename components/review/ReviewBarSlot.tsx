"use client";

import { useCallback, useEffect, useRef, useState, type ComponentType, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { AlertTriangle, Check, ChevronLeft, ChevronRight, GitPullRequest, LogOut, RotateCcw, SlidersHorizontal, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { branchDisplayName } from "@/lib/ontology/suggestionBranch";
import { readReviewParams } from "@/lib/review/reviewUrl";
import { cn } from "@/lib/utils";
import { useReviewModeStatus } from "./ReviewModeProvider";

/** The bar's frame, shared by the stand-ins so the panes below keep their place when the bar arrives. */
const FRAME = "relative border-b border-slate-300 bg-white shadow-[inset_4px_0_0_var(--color-primary-600)] dark:border-slate-700 dark:bg-slate-800";
const ROW = "flex flex-wrap items-center gap-x-4 gap-y-2 py-2 pl-5 pr-3";

/** Report a stand-in's height the way the bar does, so the panes give it room. */
function useReportHeight(onHeightChange?: (height: number) => void) {
  const element = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = element.current;
    if (!node || !onHeightChange) return;
    const report = () => onHeightChange(node.offsetHeight);
    report();
    if (typeof ResizeObserver === "undefined") return () => onHeightChange(0);
    const observer = new ResizeObserver(report);
    observer.observe(node);
    return () => { observer.disconnect(); onHeightChange(0); };
  }, [onHeightChange]);
  return element;
}

/**
 * The bar as it first draws for a reviewer, with every control off: the same
 * rows, labels, and sizes, so it wraps where the bar will at any width.
 */
function ReviewBarLoading({ onHeightChange }: { onHeightChange?: (height: number) => void }) {
  const element = useReportHeight(onHeightChange);
  const query = useSearchParams().toString();
  const { base, head } = readReviewParams(new URLSearchParams(query));
  const icon = "h-4 w-4";
  const control = (label: ReactNode, className?: string, variant: "outline" | "ghost" = "outline") => (
    <Button type="button" size="sm" variant={variant} disabled tabIndex={-1} className={cn("gap-1.5 whitespace-nowrap max-md:h-11", className)}>{label}</Button>
  );
  return (
    <div ref={element} role="status" aria-busy="true" data-testid="review-bar-loading" className={FRAME}>
      <span className="sr-only">Loading review…</span>
      <div aria-hidden="true" inert className={ROW}>
        <div className="min-w-0 max-md:order-1">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Review</h2>
          <p className="max-w-56 truncate text-xs xl:max-w-96 text-slate-600 max-md:hidden dark:text-slate-400">
            <bdi>{head ? branchDisplayName(head) : ""}</bdi> into <bdi>{base ? branchDisplayName(base) : ""}</bdi>
          </p>
        </div>
        <div className="flex items-center gap-3 max-md:order-2">
          <div className="min-w-0">
            <p className="whitespace-nowrap text-sm">
              <span className="inline-block h-3 w-24 animate-pulse rounded-sm bg-slate-200 align-middle motion-reduce:animate-none dark:bg-slate-700" />
            </p>
            <div className="mt-1 h-1.5 w-40 rounded-full bg-slate-200 max-md:w-28 dark:bg-slate-700" />
          </div>
        </div>
        <div className="flex items-center gap-1 max-md:order-3">
          {control(<><ChevronLeft className={icon} /><span className="max-lg:sr-only">Previous</span></>, "gap-1 px-2 max-md:w-11")}
          {control(<><span className="max-lg:sr-only">Next</span><ChevronRight className={icon} /></>, "gap-1 px-2 max-md:w-11")}
        </div>
        <div className="inline-flex divide-x divide-slate-300 rounded-md border border-slate-300 max-md:hidden dark:divide-slate-600 dark:border-slate-600">
          {["Tree", "Graph", "List"].map((label) => <span key={label} className="inline-flex h-8 items-center px-3 text-sm font-medium text-slate-400">{label}</span>)}
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2 max-md:order-4 max-md:ml-0 max-md:w-full">
          {control(<><SlidersHorizontal className={icon} /><span className="md:hidden">Filters and actions</span><span className="max-md:hidden">Filters</span></>, "max-md:flex-1")}
          {control(<><Check className={icon} />Accept shown</>, "gap-1 max-md:hidden")}
          {control(<><X className={icon} />Reject shown</>, "gap-1 max-md:hidden")}
          {control(<><GitPullRequest className={icon} />Create pull request</>, "max-md:hidden")}
          {control(<><LogOut className={icon} />Exit review</>, undefined, "ghost")}
        </div>
      </div>
    </div>
  );
}

function ReviewBarFailed({ onHeightChange, retry }: { onHeightChange?: (height: number) => void; retry: () => void }) {
  const element = useReportHeight(onHeightChange);
  return (
    <div ref={element} data-testid="review-bar-failed" className={FRAME}>
      <div className={cn(ROW, "min-h-[3.25rem] max-md:min-h-[3.75rem]")}>
        <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Review</h2>
        <p role="alert" className="flex min-w-0 items-center gap-1.5 text-sm text-red-700 dark:text-red-300">
          <AlertTriangle aria-hidden="true" className="h-4 w-4 shrink-0" />
          Review could not load. Check the connection, then retry.
        </p>
        <Button type="button" size="sm" variant="outline" onClick={retry} className="gap-1 max-md:h-11">
          <RotateCcw aria-hidden="true" className="h-4 w-4" />
          Retry
        </Button>
      </div>
    </div>
  );
}

// The bar, its filters, and the orphan dialog load only when a review opens. The slot loads them
// itself (not through next/dynamic) so one stand-in holds the bar's height through every wait and a
// failed chunk shows the same error-with-Retry the review engine does, instead of the page's boundary.
type Bar = ComponentType<{ onHeightChange?: (height: number) => void }>;
let loadedBar: Bar | undefined;
let pendingBar: Promise<Bar> | undefined;
function loadBar() {
  pendingBar ??= import("./ReviewBar").then(
    (module) => (loadedBar = module.ReviewBar),
    (error: unknown) => {
      pendingBar = undefined;
      throw error;
    },
  );
  return pendingBar;
}

/**
 * The review bar's place in the editor. While the review code loads it holds the
 * bar's first row, so the panes below do not jump; if the code fails to load it
 * says so and offers Retry.
 */
export function ReviewBarSlot({ onHeightChange }: { onHeightChange?: (height: number) => void }) {
  const { status, retry } = useReviewModeStatus();
  const [Loaded, setLoaded] = useState<Bar | undefined>(() => loadedBar);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (status !== "ready" || Loaded) return;
    let live = true;
    loadBar().then(
      (bar) => { if (live) setLoaded(() => bar); },
      () => { if (live) setFailed(true); },
    );
    return () => { live = false; };
  }, [status, Loaded, attempt]);
  const retryAll = useCallback(() => {
    setFailed(false);
    setAttempt((count) => count + 1);
    retry();
  }, [retry]);
  if (status === "failed" || failed) return <ReviewBarFailed onHeightChange={onHeightChange} retry={retryAll} />;
  if (status !== "ready" || !Loaded) return <ReviewBarLoading onHeightChange={onHeightChange} />;
  return <Loaded onHeightChange={onHeightChange} />;
}
