"use client";

import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useAnnounce } from "@/components/ui/ScreenReaderAnnouncer";
import type { CompareItem, CompareTreeKind } from "@/lib/api/compare";
import { isCompareDemoProject } from "@/lib/compare/demoProjects";
import { changeSummary, countLabel, describeFilters } from "@/lib/compare/format";
import { useCompareBackend } from "@/lib/hooks/useCompare";
import { useDefaultBranch } from "@/lib/context/BranchContext";
import { useReviewSession } from "@/lib/hooks/useReviewSession";
import {
  REVIEW_FILTER_KEYS,
  clearReviewParams,
  readResumeChange,
  readReviewParams,
  reviewHref,
  savePriorBranch,
  takePriorBranch,
  writeResumeChange,
  writeReviewParams,
  type ReviewFilterKey,
  type ReviewUrlPatch,
} from "@/lib/review/reviewUrl";
import { useDraftStore } from "@/lib/stores/draftStore";
import { exitBranch, type PendingReviewEdit, type ReviewModeProviderProps, type ReviewModeValue, type ReviewWalker } from "./ReviewModeProvider";

/**
 * The working half of review mode: the shared review session, URL state, who may
 * act, entry and exit with branch restore, and navigation between changes. It
 * loads only once the editor enters review (see ReviewModeProvider, which stays
 * light because every editor panel reads its context), and hands the value it
 * builds back to that provider.
 */

export interface ReviewModeEngineProps extends Omit<ReviewModeProviderProps, "children"> {
  /** Receives the review value on every change, and `null` when the engine leaves. */
  onValue: (value: ReviewModeValue | null) => void;
}

const EDITOR_ROLES = new Set(["owner", "admin", "editor"]);

function navigationType(type: string | null) {
  if (type === "individual") return "individual";
  return type?.includes("property") ? "property" : undefined;
}

function Engine({
  projectId, accessToken, sessionStatus, userId, ontologyPath, userRole, activeBranch, onSwitchBranch, onNavigate, kind, actionsRef, onValue,
}: ReviewModeEngineProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const query = searchParams.toString();
  const state = useMemo(() => readReviewParams(new URLSearchParams(query)), [query]);
  const { announce } = useAnnounce();
  const backend = useCompareBackend(projectId, accessToken);
  const demo = isCompareDemoProject(projectId);
  const viewer = demo ? "demo" : sessionStatus === "loading" ? null : accessToken ? `account:${userId ?? ""}` : "anonymous";
  const canReview = demo || (!!accessToken && EDITOR_ROLES.has(userRole ?? ""));
  const active = state.active;
  const [ownKind, setTreeKind] = useState<CompareTreeKind>();
  const treeKind = ownKind ?? kind;
  const walker = useRef<ReviewWalker | undefined>(undefined);
  const setWalker = useCallback((next: ReviewWalker | undefined) => { walker.current = next; }, []);

  const session = useReviewSession({
    projectId, backend, viewer: active ? viewer : null, base: state.base, head: state.head,
    filters: state.filters, canReview, kind: treeKind, trackRenewal: true, onAnnounce: announce,
  });

  // Quick successive changes build on each other, not on a URL the router has yet to commit.
  const latest = useRef(query);
  const committed = useRef(query);
  useEffect(() => { latest.current = query; committed.current = query; }, [query]);
  // The change this provider wrote and the URL it wrote over: until the router commits the write
  // (the query moves off `from`), that change counts as current.
  const [written, setWritten] = useState<{ change: string | null; from: string }>();
  const replaceUrl = useCallback((next: URLSearchParams) => {
    const text = next.toString();
    latest.current = text;
    const change = next.get("change");
    const from = committed.current;
    setWritten((previous) => (previous && previous.change === change && previous.from === from ? previous : { change, from }));
    router.replace(text ? `${pathname}?${text}` : pathname, { scroll: false });
  }, [router, pathname]);
  const patchUrl = useCallback((patch: ReviewUrlPatch) => {
    replaceUrl(writeReviewParams(new URLSearchParams(latest.current), patch));
  }, [replaceUrl]);

  // The URL's `change` names the current change; the state holds only that change's data. A
  // hand-edited URL therefore drops the held change at once, with no row to sync it first.
  const [shown, setCurrent] = useState<CompareItem>();
  const pendingChange = written && written.from === query ? written.change : undefined;
  const current = shown && (shown.change_id === state.change || shown.change_id === pendingChange) ? shown : undefined;
  const [focusRequest, setFocusRequest] = useState(0);
  const focusServed = useRef(0);
  const [pendingEdit, setPendingEdit] = useState<PendingReviewEdit>();
  const [held, setHeld] = useState<{ run: () => void }>();
  const [keeping, setKeeping] = useState(false);

  const guard = useCallback((action: () => void) => {
    if (pendingEdit) setHeld({ run: action });
    else action();
  }, [pendingEdit]);

  // ---- Entering: switch to the head branch, remember where the reviewer was ----
  const pair = active && state.base && state.head ? { base: state.base, head: state.head } : undefined;
  const pairKey = pair ? `${pair.base}\u0000${pair.head}` : "";
  const headDrafts = useDraftStore((store) => (pair ? store.getDraftIris(projectId, pair.head).length : 0));
  const blockedByDrafts = !!pair && canReview && headDrafts > 0;
  const head = pair?.head;
  // Exit restores the branch a moment before the URL drops the review keys; without
  // this the entry rule below would pull the editor straight back to the draft.
  const leaving = useRef(false);
  useEffect(() => { if (!head) leaving.current = false; }, [head]);
  useEffect(() => {
    if (!head || !activeBranch || activeBranch === head || blockedByDrafts || leaving.current) return;
    savePriorBranch(projectId, activeBranch);
    onSwitchBranch(head);
    const next = new URLSearchParams(latest.current);
    next.set("branch", head);
    replaceUrl(next);
  }, [head, activeBranch, blockedByDrafts, projectId, onSwitchBranch, replaceUrl]);

  // ---- Resume (R20): the URL's change wins; otherwise pick up the stored one ----
  useEffect(() => {
    if (!pair) return;
    if (state.change) writeResumeChange(projectId, pair, state.change);
    else {
      const stored = readResumeChange(projectId, pair);
      if (stored) patchUrl({ change: stored });
    }
    // The pair is stable per `pairKey`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, pairKey, state.change, patchUrl]);

  // Exit goes back to the branch the reviewer came from. A copied review link opens straight on
  // the draft, so there is no such branch; Exit then lands on the project's default branch
  // instead of leaving the editor, with editing on, pointed at the draft.
  const defaultBranch = useDefaultBranch();
  const leave = useCallback(() => {
    leaving.current = true;
    const next = clearReviewParams(new URLSearchParams(latest.current));
    const target = exitBranch({ prior: takePriorBranch(projectId), activeBranch, head, defaultBranch });
    if (target) {
      next.set("branch", target);
      onSwitchBranch(target);
    }
    setCurrent(undefined);
    setPendingEdit(undefined);
    replaceUrl(next);
    announce("Left review.");
  }, [projectId, activeBranch, head, defaultBranch, onSwitchBranch, replaceUrl, announce]);

  const scope = describeFilters(state.filters);
  const hasFilters = REVIEW_FILTER_KEYS.some((key) => state.filters[key].length > 0);

  const move = useCallback(async (direction: "next" | "prev") => {
    const own = walker.current;
    const step = async (after?: string) => own ? { change: own(direction, after), path: [] } : session.next(direction, after);
    let found = await step(state.change);
    if (!found) return;
    // A link or the stored resume point can name a change the draft no longer holds, and the
    // API answers an unknown anchor with nothing. Start from the edge rather than report the end.
    if (!found.change && state.change && current?.change_id !== state.change) {
      found = await step();
      if (!found) return;
    }
    if (!found.change) {
      announce(state.filters.decision.length ? "No more changes in this filter." : "No more undecided changes in this filter.");
      return;
    }
    setCurrent(found.change);
    setFocusRequest((count) => count + 1);
    patchUrl({ change: found.change.change_id });
    onNavigate(found.change.entity.iri, navigationType(found.change.entity.type));
    announce(`${changeSummary(found.change)}.`);
  }, [session, state.change, state.filters.decision.length, current, patchUrl, onNavigate, announce]);

  /** Jump to the proposal that replaced a superseded change. It sits on the same entity. */
  const openNewer = useCallback(async () => {
    const target = session.superseded;
    if (!target || !state.base || !state.head) return;
    const pair = { base: state.base, head: state.head };
    const entity = current?.change_id === target.changeId ? [current.entity.iri] : undefined;
    try {
      await session.reload();
      let found = entity && (await backend.compare({ ...pair, entity, limit: 500 })).items.find(({ change_id }) => change_id === target.by);
      found ||= (await backend.compare({ ...pair, limit: 500 })).items.find(({ change_id }) => change_id === target.by);
      if (!found) {
        session.setError("The newer proposal is no longer in this draft. Reload the review.");
        return;
      }
      session.setError(undefined);
      setCurrent(found);
      setFocusRequest((count) => count + 1);
      patchUrl({ change: found.change_id });
      onNavigate(found.entity.iri, navigationType(found.entity.type));
      announce(`Newer proposal: ${changeSummary(found)}.`);
    } catch {
      session.setError("Could not open the newer proposal. Reload the review.");
    }
  }, [session, state.base, state.head, current, backend, patchUrl, onNavigate, announce]);

  const { firstNeedsParent } = session;
  const goToNeedsParent = useCallback(async () => {
    const iri = await firstNeedsParent();
    if (!iri) {
      announce("No class needs a parent now.");
      return;
    }
    onNavigate(iri);
    announce("Showing the first class that needs a parent.");
  }, [firstNeedsParent, onNavigate, announce]);

  const syncCurrent = useCallback((item: CompareItem) => {
    const id = new URLSearchParams(latest.current).get("change");
    if (id === item.change_id) setCurrent(item);
  }, []);

  const value = useMemo((): ReviewModeValue | null => {
    if (!pair || blockedByDrafts) return null;
    const setFilter = (key: ReviewFilterKey, values: string[]) => guard(() => patchUrl({ filters: { ...state.filters, [key]: values } }));
    return {
      projectId,
      state: { ...state, active: true, ...pair },
      session,
      backend,
      viewer,
      treeKind,
      setTreeKind,
      setWalker,
      ontologyPath,
      accessToken,
      goToNeedsParent,
      hasPendingEdit: !!pendingEdit,
      syncCurrent,
      openNewer,
      replaceChange: (previousId, item) => {
        if (new URLSearchParams(latest.current).get("change") !== previousId) return;
        setCurrent(item);
        setFocusRequest((count) => count + 1);
        patchUrl({ change: item.change_id });
      },
      canReview,
      scope,
      hasFilters,
      current,
      focusRequest,
      focusServed,
      ghostRef: pair.base,
      toggleFilter: (key, entry) => {
        const values = state.filters[key] as readonly string[];
        setFilter(key, values.includes(entry) ? values.filter((item) => item !== entry) : [...values, entry]);
      },
      setFilter,
      clearFilters: () => guard(() => patchUrl({ filters: {} })),
      setView: (view) => guard(() => {
        if (view === "list") router.push(reviewHref(projectId, { ...pair, filters: state.filters, change: state.change, view }));
        else patchUrl({ view });
      }),
      selectChange: (item) => {
        setCurrent(item);
        if (new URLSearchParams(latest.current).get("change") === (item?.change_id ?? null)) return;
        patchUrl({ change: item?.change_id ?? null });
      },
      step: (direction) => guard(() => void move(direction)),
      decideCurrent: (decision) => {
        if (!canReview) return;
        if (!current) {
          announce("Select a change first. Press J for the next undecided change.");
          return;
        }
        guard(() => void session.decide(current, decision));
      },
      bulk: (decision, subtree) => guard(() => void session.bulk(decision, {
        ...(subtree ? { filters: { subtree } } : {}),
        // R25: earlier decisions change only when the decision filter includes them.
        overwrite: state.filters.decision.some((entry) => entry === "accepted" || entry === "rejected"),
      })),
      exit: () => guard(leave),
      setPendingEdit,
      guard,
    };
    // The pair is stable per `pairKey`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pairKey, blockedByDrafts, projectId, state, session, backend, viewer, treeKind, ontologyPath, accessToken, goToNeedsParent, pendingEdit, syncCurrent, openNewer, canReview, scope, hasFilters, current, focusRequest, guard, patchUrl, router, move, leave, announce]);

  // The shell provides the value; hand it over before paint so the panes never draw a stale review.
  useLayoutEffect(() => {
    onValue(value);
  }, [onValue, value]);
  useLayoutEffect(() => () => onValue(null), [onValue]);

  useEffect(() => {
    if (!actionsRef) return;
    actionsRef.current = value && {
      next: () => value.step("next"),
      previous: () => value.step("prev"),
      accept: () => value.decideCurrent("accepted"),
      reject: () => value.decideCurrent("rejected"),
    };
    return () => { actionsRef.current = null; };
  }, [actionsRef, value]);

  const release = (keep: boolean) => async () => {
    const edit = pendingEdit;
    const action = held;
    if (!edit || !action) return;
    const proceed = () => {
      setPendingEdit(undefined);
      setHeld(undefined);
      action.run();
    };
    if (keep) {
      setKeeping(true);
      const savedEdit = await edit.keep(proceed).catch(() => false);
      setKeeping(false);
      if (savedEdit) proceed();
    } else {
      edit.discard();
      proceed();
    }
  };

  return (
    <>
      <Dialog open={!!held && !!pendingEdit && !session.confirmation && !session.orphanPrompt} onOpenChange={(open) => { if (!open && !keeping) setHeld(undefined); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Keep your unsaved edit?</DialogTitle>
            <DialogDescription>
              You edited {pendingEdit?.label ?? "a proposed value"} without saving. Keeping it accepts the change with your wording.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="ghost" disabled={keeping} onClick={() => setHeld(undefined)}>Cancel</Button>
            <Button type="button" variant="outline" disabled={keeping} onClick={() => void release(false)()}>Discard edit</Button>
            <Button type="button" disabled={keeping} onClick={() => void release(true)()}>{keeping ? "Keeping…" : "Keep edit"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={blockedByDrafts} onOpenChange={(open) => { if (!open) leave(); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Save or discard your drafts first</DialogTitle>
            <DialogDescription>
              {countLabel(headDrafts, "unsaved draft")} on {pair?.head} would save into the draft under review. Discard {headDrafts === 1 ? "it" : "them"} to start, or leave review and save {headDrafts === 1 ? "it" : "them"} in the editor.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={leave}>Leave review</Button>
            <Button type="button" variant="danger" onClick={() => pair && useDraftStore.getState().clearAllDrafts(projectId, pair.head)}>
              Discard {countLabel(headDrafts, "draft")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

/**
 * Memoized: the value the engine hands up re-renders the provider, and the engine
 * must not re-render with it (its session would hand up a new value each time).
 */
export const ReviewModeEngine = memo(Engine);
