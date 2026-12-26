"use client";

import { branchDisplayName } from "@/lib/ontology/suggestionBranch";
import { useEffect, useId, useRef, useState } from "react";
import { useBranch } from "@/lib/context/BranchContext";
import { useKeepOnScreen } from "@/lib/hooks/useKeepOnScreen";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  GitBranch,
  ChevronDown,
  Plus,
  Check,
  AlertCircle,
  Trash2,
} from "lucide-react";

function formatSyncTime(isoDate: string): string {
  const diff = Date.now() - new Date(isoDate).getTime();
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

interface BranchSelectorProps {
  className?: string;
  onBranchChange?: (branchName: string) => void;
  /** Whether the current user can create new branches (requires editor+ role) */
  canCreateBranch?: boolean;
  /** Whether the selector is read-only (e.g. unauthenticated users) */
  readOnly?: boolean;
  /**
   * A branch the editor moved to without the selector, as review mode does on
   * entry and Exit. The selector follows; a switch it cannot make leaves it as it was.
   */
  requestedBranch?: string;
  /**
   * Why the member cannot switch branches right now, such as "Exit review to switch
   * branches". The selector stays focusable and says so; `requestedBranch` still moves it.
   */
  lockedReason?: string;
}

export function BranchSelector({
  className,
  onBranchChange,
  canCreateBranch = false,
  readOnly = false,
  requestedBranch,
  lockedReason,
}: BranchSelectorProps) {
  const lockId = useId();
  const {
    branches,
    currentBranch,
    defaultBranch: _defaultBranch,
    isLoading,
    error: branchListError,
    refreshBranches,
    isFeatureBranch,
    switchBranch,
    createBranch,
    deleteBranch,
    hasGitHubRemote,
    lastSyncAt,
    syncStatus,
  } = useBranch();

  const [openRequested, setIsOpen] = useState(false);
  // A locked selector never shows its menu, even one left open when the lock arrived.
  const isOpen = openRequested && !lockedReason;
  const [isCreating, setIsCreating] = useState(false);
  const [isSubmittingCreate, setIsSubmittingCreate] = useState(false);
  const creatingRef = useRef(false);
  const [newBranchName, setNewBranchName] = useState("");
  const [error, setError] = useState<string | null>(null);
  // The new-branch box replaces the button that opened it; closing it hands focus back.
  const [refocusCreate, setRefocusCreate] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const menuRef = useRef<HTMLDivElement>(null);
  useKeepOnScreen(menuRef, isOpen);
  const [focusRowOnOpen, setFocusRowOnOpen] = useState(false);

  /** The current branch's row, or the first row when the list does not name it. */
  const focusCurrentRow = () => {
    const rows = menuRef.current?.querySelectorAll<HTMLElement>('[role="option"]') ?? [];
    ([...rows].find((row) => row.getAttribute("aria-selected") === "true") ?? rows[0])?.focus();
  };

  useEffect(() => {
    if (isOpen && focusRowOnOpen) focusCurrentRow();
  }, [isOpen, focusRowOnOpen]);

  const handleTriggerKey = (e: React.KeyboardEvent) => {
    if (e.key !== "ArrowDown" || readOnly || lockedReason) return;
    e.preventDefault();
    if (isOpen) focusCurrentRow();
    else {
      setFocusRowOnOpen(true);
      setIsOpen(true);
    }
  };

  // Arrow keys walk "Create new branch" and the rows. Tab still reaches each row's delete button.
  const handleMenuKey = (e: React.KeyboardEvent) => {
    const target = e.target as HTMLElement;
    if (target.tagName === "INPUT") return;
    const items = [...(menuRef.current?.querySelectorAll<HTMLElement>("[data-branch-menu-item]") ?? [])];
    const at = items.findIndex((item) => item.contains(target));
    const next = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: items.length - 1 }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    items[Math.min(Math.max(next, 0), items.length - 1)]?.focus();
  };

  const closeMenu = () => {
    setIsOpen(false);
    setRefocusCreate(false);
    // A switch or create can finish after the person has moved on; their focus is theirs to keep.
    const focused = document.activeElement;
    const isFree = !focused || focused === document.body;
    if (isFree || triggerRef.current?.parentElement?.contains(focused)) triggerRef.current?.focus();
  };

  const cancelCreate = () => {
    setIsCreating(false);
    setNewBranchName("");
    setRefocusCreate(true);
  };

  // Sync currentBranch to parent on mount and whenever it changes
  const lastNotified = useRef<string | null>(null);
  useEffect(() => {
    if (currentBranch && currentBranch !== lastNotified.current) {
      lastNotified.current = currentBranch;
      onBranchChange?.(currentBranch);
    }
  }, [currentBranch, onBranchChange]);

  // A request can arrive before the branch list does (review code loads on entry); act on it once
  // the list names the branch.
  const requestKnown = !!requestedBranch && branches.some((branch) => branch.name === requestedBranch);
  useEffect(() => {
    if (!requestedBranch || !requestKnown || requestedBranch === currentBranch) return;
    // Review is a visit, not a choice of working branch: the saved preference stays put.
    void switchBranch(requestedBranch, { persist: false }).catch(() => undefined);
    // Only a new request moves the selector; a later manual switch stands.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestedBranch, requestKnown]);

  // A request for a branch the loaded list lacks must not wait forever: refresh the list once (the
  // branch may have been created a moment ago), and if it is still missing say so, as switchBranch does.
  const [refreshedFor, setRefreshedFor] = useState<string | null>(null);
  const listSettled = !isLoading && !branchListError;
  useEffect(() => {
    if (!requestedBranch || requestKnown || !listSettled || refreshedFor === requestedBranch) return;
    let live = true;
    void Promise.resolve(refreshBranches())
      .catch(() => undefined)
      .finally(() => { if (live) setRefreshedFor(requestedBranch); });
    return () => { live = false; };
  }, [requestedBranch, requestKnown, listSettled, refreshedFor, refreshBranches]);
  const requestNotFound = !!requestedBranch && !requestKnown && listSettled && refreshedFor === requestedBranch
    ? `Branch not found: ${branchDisplayName(requestedBranch)}`
    : null;

  const handleSwitchBranch = async (name: string) => {
    if (name === currentBranch) {
      closeMenu();
      return;
    }

    setError(null);
    try {
      await switchBranch(name);
      onBranchChange?.(name);
      closeMenu();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to switch branch");
    }
  };

  const handleCreateBranch = async () => {
    // Enter and a click on Create can both land before the first request
    // answers; only one may create the branch.
    if (!newBranchName.trim() || creatingRef.current) return;
    creatingRef.current = true;
    setIsSubmittingCreate(true);

    setError(null);
    try {
      const branch = await createBranch(newBranchName.trim());
      // createBranch already switches to the new branch
      onBranchChange?.(branch.name);
      setNewBranchName("");
      setIsCreating(false);
      closeMenu();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create branch");
    } finally {
      creatingRef.current = false;
      setIsSubmittingCreate(false);
    }
  };

  const handleDeleteBranch = async (name: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const deleteButton = e.currentTarget;

    if (!confirm(`Are you sure you want to delete branch "${branchDisplayName(name)}"?`)) {
      return;
    }

    setError(null);
    try {
      await deleteBranch(name);
      // The row and its button go away; keep focus in the menu unless it has moved on.
      const focused = document.activeElement;
      if (!focused || focused === document.body || focused === deleteButton) listRef.current?.focus();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete branch");
    }
  };

  const currentBranchInfo = branches.find((b) => b.name === currentBranch);

  return (
    <div
      className={cn("relative", className)}
      onKeyDown={(e) => {
        if (e.key === "Escape" && isOpen) closeMenu();
      }}
    >
      {/* Trigger Button */}
      <Button
        ref={triggerRef}
        aria-expanded={isOpen}
        variant="outline"
        size="sm"
        className={cn(
          "gap-2",
          isFeatureBranch && "border-amber-500 text-amber-600 dark:text-amber-400",
          lockedReason && "cursor-not-allowed opacity-70"
        )}
        onClick={() => {
          if (readOnly || lockedReason) return;
          setFocusRowOnOpen(false);
          setIsOpen(!isOpen);
        }}
        onKeyDown={handleTriggerKey}
        disabled={isLoading || readOnly}
        aria-disabled={lockedReason ? true : undefined}
        aria-describedby={lockedReason ? lockId : undefined}
        title={lockedReason}
      >
        <GitBranch className="h-4 w-4" />
        <span className="max-w-32 truncate">{branchDisplayName(currentBranch)}</span>
        {currentBranchInfo?.commit_hash && (
          <code className="rounded-sm bg-slate-100 px-1.5 py-0.5 font-mono text-xs text-slate-500 dark:bg-slate-700 dark:text-slate-400">
            {currentBranchInfo.commit_hash.slice(0, 7)}
          </code>
        )}
        {currentBranchInfo && currentBranchInfo.commits_ahead > 0 && (
          <span className="rounded-sm bg-amber-100 px-1.5 py-0.5 text-xs text-amber-700 dark:bg-amber-900/30 dark:text-amber-400">
            +{currentBranchInfo.commits_ahead}
          </span>
        )}
        {hasGitHubRemote && currentBranchInfo && (
          currentBranchInfo.remote_commits_ahead !== null ||
          currentBranchInfo.remote_commits_behind !== null
        ) && (currentBranchInfo.remote_commits_ahead! > 0 || currentBranchInfo.remote_commits_behind! > 0) && (
          <span
            className="rounded-sm bg-blue-100 px-1.5 py-0.5 text-xs text-blue-700 dark:bg-blue-900/30 dark:text-blue-400"
            title="Ahead/behind remote"
          >
            {currentBranchInfo.remote_commits_ahead! > 0 && `\u2191${currentBranchInfo.remote_commits_ahead}`}
            {currentBranchInfo.remote_commits_ahead! > 0 && currentBranchInfo.remote_commits_behind! > 0 && " "}
            {currentBranchInfo.remote_commits_behind! > 0 && `\u2193${currentBranchInfo.remote_commits_behind}`}
          </span>
        )}
        {!readOnly && <ChevronDown className="h-4 w-4" />}
      </Button>
      {lockedReason && <span id={lockId} className="sr-only">{lockedReason}</span>}

      {requestNotFound && (
        <div role="alert" className="mt-2 flex items-center gap-2 text-sm text-red-600 dark:text-red-400">
          <AlertCircle className="h-4 w-4 flex-shrink-0" />
          <span>{requestNotFound}</span>
        </div>
      )}

      {branchListError && (
        <div role="alert" className="mt-2 flex items-center gap-2 text-sm text-red-600 dark:text-red-400">
          <span>{branchListError}</span>
          <Button type="button" variant="outline" size="sm" onClick={() => void refreshBranches()}>
            Retry branches
          </Button>
        </div>
      )}

      {/* Dropdown */}
      {isOpen && (
        <>
          {/* Backdrop */}
          <div
            className="fixed inset-0 z-40"
            onClick={() => setIsOpen(false)}
          />

          {/* Menu */}
          <div ref={menuRef} onKeyDown={handleMenuKey} className="absolute right-0 top-full z-50 mt-1 w-64 max-w-[calc(100vw-1rem)] rounded-md border border-slate-200 bg-white shadow-lg dark:border-slate-700 dark:bg-slate-800">
            {/* Error message */}
            {error && (
              <div role="alert" className="flex items-center gap-2 border-b border-slate-200 bg-red-50 px-3 py-2 text-sm text-red-600 dark:border-slate-700 dark:bg-red-900/20 dark:text-red-400">
                <AlertCircle className="h-4 w-4 flex-shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {/* Create branch */}
            {canCreateBranch && (isCreating ? (
              <div
                className="border-b border-slate-200 p-3 dark:border-slate-700"
                onKeyDown={(e) => {
                  if (e.key !== "Escape") return;
                  // Leave the menu itself open.
                  e.stopPropagation();
                  cancelCreate();
                }}
              >
                <input
                  type="text"
                  value={newBranchName}
                  onChange={(e) => setNewBranchName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") handleCreateBranch();
                  }}
                  placeholder="feature/my-changes"
                  aria-label="New branch name"
                  className="w-full rounded-sm border border-slate-300 px-2 py-1 text-sm focus:border-primary-500 focus:outline-hidden dark:border-slate-600 dark:bg-slate-700"
                  autoFocus
                />
                <div className="mt-2 flex gap-2">
                  <Button size="sm" onClick={handleCreateBranch} disabled={isSubmittingCreate}>
                    Create
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={cancelCreate}
                  >
                    Cancel
                  </Button>
                </div>
              </div>
            ) : (
              <button
                data-branch-menu-item
                className="flex w-full items-center gap-2 border-b border-slate-200 px-3 py-2 text-left text-sm hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-700"
                onClick={() => setIsCreating(true)}
                autoFocus={refocusCreate}
              >
                <Plus className="h-4 w-4" />
                Create new branch
              </button>
            ))}

            {/* Branch list */}
            <div ref={listRef} tabIndex={-1} role="listbox" aria-label="Branches" className="max-h-64 overflow-y-auto py-1">
              {branches.map((branch) => (
                <div
                  key={branch.name}
                  className={cn(
                    "flex w-full cursor-pointer items-center justify-between px-3 py-2 text-left text-sm hover:bg-slate-50 dark:hover:bg-slate-700",
                    branch.name === currentBranch && "bg-slate-100 dark:bg-slate-700"
                  )}
                  onClick={() => handleSwitchBranch(branch.name)}
                  onKeyDown={(e) => {
                    // Keys pressed on the delete button belong to that button.
                    if (e.target !== e.currentTarget) return;
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      handleSwitchBranch(branch.name);
                    }
                  }}
                  data-branch-menu-item
                  role="option"
                  aria-selected={branch.name === currentBranch}
                  tabIndex={0}
                >
                  <div className="flex items-center gap-2">
                    {branch.name === currentBranch ? (
                      <Check className="h-4 w-4 text-primary-600" />
                    ) : (
                      <div className="h-4 w-4" />
                    )}
                    <span className="truncate">{branchDisplayName(branch.name)}</span>
                    {branch.is_default && (
                      <span className="rounded-sm bg-slate-200 px-1 py-0.5 text-xs text-slate-600 dark:bg-slate-600 dark:text-slate-300">
                        default
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    {branch.commit_hash && (
                      <code className="font-mono text-xs text-slate-400 dark:text-slate-500">
                        {branch.commit_hash.slice(0, 7)}
                      </code>
                    )}
                    {branch.commits_ahead > 0 && (
                      <span className="text-xs text-slate-500">
                        +{branch.commits_ahead}
                      </span>
                    )}
                    {branch.commits_behind > 0 && (
                      <span className="text-xs text-slate-500">
                        -{branch.commits_behind}
                      </span>
                    )}
                    {hasGitHubRemote && (
                      branch.remote_commits_ahead !== null ||
                      branch.remote_commits_behind !== null
                    ) && (branch.remote_commits_ahead! > 0 || branch.remote_commits_behind! > 0) && (
                      <span
                        className="rounded-sm bg-blue-100 px-1 py-0.5 text-xs text-blue-700 dark:bg-blue-900/30 dark:text-blue-400"
                        title="Ahead/behind remote"
                      >
                        {branch.remote_commits_ahead! > 0 && `\u2191${branch.remote_commits_ahead}`}
                        {branch.remote_commits_ahead! > 0 && branch.remote_commits_behind! > 0 && " "}
                        {branch.remote_commits_behind! > 0 && `\u2193${branch.remote_commits_behind}`}
                      </span>
                    )}
                    {!branch.is_default &&
                      branch.name !== currentBranch &&
                      branch.has_delete_permission && (
                        <button
                          className={cn(
                            "rounded-sm p-1",
                            branch.can_delete
                              ? "text-slate-400 hover:bg-red-50 hover:text-red-500 dark:hover:bg-red-900/20"
                              : "cursor-not-allowed text-slate-300 dark:text-slate-600"
                          )}
                          onClick={(e) => {
                            e.stopPropagation();
                            if (branch.can_delete)
                              handleDeleteBranch(branch.name, e);
                          }}
                          aria-label={`Delete branch ${branchDisplayName(branch.name)}`}
                          title={
                            branch.has_open_pr
                              ? "Cannot delete: branch has an open pull request"
                              : "Delete branch"
                          }
                          disabled={!branch.can_delete}
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      )}
                  </div>
                </div>
              ))}

              {branches.length === 0 && (
                <div className="px-3 py-4 text-center text-sm text-slate-500">
                  No branches found
                </div>
              )}
            </div>

            {/* Sync status footer */}
            {hasGitHubRemote && (
              <div className="border-t border-slate-200 px-3 py-2 dark:border-slate-700">
                <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                  {syncStatus === "error" ? (
                    <AlertCircle className="h-3 w-3 text-red-500" />
                  ) : syncStatus === "conflict" ? (
                    <AlertCircle className="h-3 w-3 text-amber-500" />
                  ) : (
                    <span className="inline-block h-1.5 w-1.5 rounded-full bg-blue-500" />
                  )}
                  <span>
                    {syncStatus === "error"
                      ? "Sync error"
                      : syncStatus === "conflict"
                        ? "Sync conflict"
                        : syncStatus === "syncing"
                          ? "Syncing..."
                          : lastSyncAt
                            ? `Last synced ${formatSyncTime(lastSyncAt)}`
                            : "GitHub connected"}
                  </span>
                </div>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
