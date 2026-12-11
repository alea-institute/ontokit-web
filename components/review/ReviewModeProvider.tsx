"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ComponentType, type ReactNode, type RefObject } from "react";
import { useSearchParams } from "next/navigation";
import type { CompareBackend, CompareDecision, CompareItem, CompareTreeKind } from "@/lib/api/compare";
import type { ReviewSession } from "@/lib/hooks/useReviewSession";
import { readReviewParams, type ReviewFilterKey, type ReviewUrlState, type ReviewView } from "@/lib/review/reviewUrl";
import type { ReviewModeEngineProps } from "./ReviewModeEngine";

/**
 * Review mode for the editor: URL state, the shared review session, who may
 * act, entry and exit with branch restore, and navigation between changes.
 * The review bar, the tree, the detail pane, and the graph all read this one
 * context, so they agree on the pair, the filters, and the current change.
 */

/** An inline edit the reviewer has typed but not saved; the detail pane registers it. */
export interface PendingReviewEdit {
  /** What the edit is on, for the prompt: "Spanish label on Tenant". */
  label: string;
  /** Save the edit. Call onConfirmed after a deferred closure write succeeds. */
  keep: (onConfirmed: () => void) => Promise<boolean>;
  discard: () => void;
}

/** What the editor's shortcut registry calls; `null` outside review. */
export interface ReviewActions {
  next: () => void;
  previous: () => void;
  accept: () => void;
  reject: () => void;
}

export interface ReviewModeValue {
  projectId: string;
  state: ReviewUrlState & { active: true; base: string; head: string };
  session: ReviewSession;
  /** The compare backend and cache identity, for views that load their own review data. */
  backend: CompareBackend;
  viewer: string | null;
  /** The tree the reviewer is in; Previous and Next walk its order. The active tab's tree sets it. */
  treeKind: CompareTreeKind | undefined;
  setTreeKind: (kind: CompareTreeKind | undefined) => void;
  /** A tab whose entities have no hierarchy (individuals) walks its own list; undefined hands the walk back to the tree. */
  setWalker: (walker: ReviewWalker | undefined) => void;
  hasPendingEdit: boolean;
  ontologyPath?: string;
  /** For reads the review makes outside the compare backend, such as the class search. */
  accessToken?: string;
  /** Select the first class flagged "Needs parent". */
  goToNeedsParent: () => Promise<void>;
  /** Open the proposal that replaced the change the last decision was refused on. */
  openNewer: () => Promise<void>;
  replaceChange: (previousId: string, item: CompareItem) => void;
  syncCurrent: (item: CompareItem) => void;
  /** Editors, admins, and owners decide; everyone else reads. */
  canReview: boolean;
  /** Plain-language name of the active filters, or "" when none. */
  scope: string;
  hasFilters: boolean;
  /** The change Previous, Next, Accept, and Reject act on. */
  current: CompareItem | undefined;
  /** Bumps on every Previous or Next, so the view that shows the change can move focus to it. */
  focusRequest: number;
  /** The last `focusRequest` a change row answered, so a row that mounts later does not take focus again. */
  focusServed: RefObject<number>;
  /** The ref ghosts load from (KTD13). */
  ghostRef: string;
  toggleFilter: (key: ReviewFilterKey, value: string) => void;
  setFilter: (key: ReviewFilterKey, values: string[]) => void;
  clearFilters: () => void;
  setView: (view: ReviewView) => void;
  /** Make a change current without moving through the order, for example when its row takes focus. */
  selectChange: (item: CompareItem | undefined) => void;
  step: (direction: "next" | "prev") => void;
  decideCurrent: (decision: CompareDecision) => void;
  bulk: (decision: "accepted" | "rejected", subtree?: string) => void;
  exit: () => void;
  setPendingEdit: (edit: PendingReviewEdit | undefined) => void;
  /** Run an action that leaves the current change; an unsaved inline edit asks keep or discard first. */
  guard: (action: () => void) => void;
}

const ReviewModeContext = createContext<ReviewModeValue | null>(null);

/** Review mode, or `null` when the editor is not reviewing. */
export function useReviewMode() {
  return useContext(ReviewModeContext);
}

const runNavigation = (action: () => void) => action();

/** Guard editor navigation when a review row holds a draft. */
export function useReviewNavigationGuard() {
  return useReviewMode()?.guard ?? runNavigation;
}

/** Where the review code stands: `off` outside review, then `loading`, `ready`, or `failed`. */
export interface ReviewModeStatus {
  status: "off" | "loading" | "ready" | "failed";
  /** Try the review code again after a failed load. */
  retry: () => void;
}

const ReviewModeStatusContext = createContext<ReviewModeStatus>({ status: "off", retry: () => {} });

/** Whether the review code has loaded, for the bar that stands in while it does. */
export function useReviewModeStatus() {
  return useContext(ReviewModeStatusContext);
}

/**
 * The branch Exit moves the editor to, or `undefined` to stay put: the branch the
 * reviewer was on before review when one is known, else the default branch when the
 * editor sits on the draft under review.
 */
export function exitBranch({ prior, activeBranch, head, defaultBranch }: {
  prior: string | undefined;
  activeBranch: string | undefined;
  head: string | undefined;
  defaultBranch: string | undefined;
}): string | undefined {
  if (prior) return prior;
  return head && activeBranch === head && defaultBranch && defaultBranch !== head ? defaultBranch : undefined;
}

export interface ReviewModeProviderProps {
  projectId: string;
  accessToken?: string;
  /** `loading` holds every read until the session settles. */
  sessionStatus: "loading" | "authenticated" | "unauthenticated";
  userId?: string;
  ontologyPath?: string;
  userRole?: string | null;
  /** The branch the editor shows now. */
  activeBranch: string | undefined;
  /** Point the editor at a branch; the provider writes the URL itself. */
  onSwitchBranch: (branch: string) => void;
  /** Select an entity in the editor. */
  onNavigate: (iri: string, type?: string) => void;
  /** The tree the reviewer is in; Previous and Next walk its order. */
  kind?: CompareTreeKind;
  /** Filled while review is active, for the editor's shortcut registry. */
  actionsRef?: RefObject<ReviewActions | null>;
  children: ReactNode;
}

/** Answers Previous and Next from a list the tab holds, in place of the API's tree walk. */
export type ReviewWalker = (direction: "next" | "prev", after?: string) => CompareItem | null;

// The review session and its rules are heavy, and only a reviewer needs them: load them on entry.
type Engine = ComponentType<ReviewModeEngineProps>;
let engine: Engine | undefined;
let pending: Promise<Engine> | undefined;
function loadEngine() {
  pending ??= import("./ReviewModeEngine").then(
    (module) => (engine = module.ReviewModeEngine),
    (error: unknown) => {
      pending = undefined;
      throw error;
    },
  );
  return pending;
}

/** Start loading the review code before it is needed, for example on a pointer over a review link. */
export function preloadReviewMode(): Promise<unknown> {
  return loadEngine();
}

/**
 * Review mode for the editor. Every panel reads this provider's context, so it
 * stays light: it reads the URL, and only once the URL asks for review does it
 * load the engine that builds the review value (deep links and the J, K, A, and
 * R keys run through that engine as soon as it arrives).
 */
export function ReviewModeProvider({ children, ...props }: ReviewModeProviderProps) {
  const searchParams = useSearchParams();
  const query = searchParams.toString();
  const active = useMemo(() => readReviewParams(new URLSearchParams(query)).active, [query]);
  const [Loaded, setLoaded] = useState<Engine | undefined>(() => engine);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [value, setValue] = useState<ReviewModeValue | null>(null);

  useEffect(() => {
    if (!active || Loaded) return;
    let live = true;
    loadEngine().then(
      (loaded) => { if (live) setLoaded(() => loaded); },
      () => { if (live) setFailed(true); },
    );
    return () => { live = false; };
  }, [active, Loaded, attempt]);

  const retry = useCallback(() => {
    setFailed(false);
    setAttempt((count) => count + 1);
  }, []);
  const status = useMemo((): ReviewModeStatus => ({
    status: !active ? "off" : Loaded ? "ready" : failed ? "failed" : "loading",
    retry,
  }), [active, Loaded, failed, retry]);

  return (
    <ReviewModeStatusContext.Provider value={status}>
      <ReviewModeContext.Provider value={active && Loaded ? value : null}>
        {children}
        {active && Loaded && <Loaded {...props} onValue={setValue} />}
      </ReviewModeContext.Provider>
    </ReviewModeStatusContext.Provider>
  );
}
