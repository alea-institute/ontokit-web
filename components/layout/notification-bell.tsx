"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Bell,
  Lightbulb,
  Check,
  XCircle,
  MessageSquareWarning,
  UserPlus,
  GitPullRequest,
  GitMerge,
  AlertCircle,
  RefreshCw,
  Download,
  ClipboardCheck,
} from "lucide-react";
import { useNotifications, NOTIFICATIONS_CHANGED_EVENT } from "@/lib/hooks/useNotifications";
import { useDismissableMenu } from "@/lib/hooks/useDismissableMenu";
import { useKeepOnScreen } from "@/lib/hooks/useKeepOnScreen";
import type { NotificationType } from "@/lib/api/notifications";
import { cn, formatTimeAgo } from "@/lib/utils";

// Re-export for consumers that import from this file
export { NOTIFICATIONS_CHANGED_EVENT };

const iconByType: Record<NotificationType, React.ComponentType<{ className?: string }>> = {
  suggestion_submitted: Lightbulb,
  suggestion_approved: Check,
  suggestion_rejected: XCircle,
  suggestion_changes_requested: MessageSquareWarning,
  suggestion_auto_submitted: AlertCircle,
  join_request: UserPlus,
  pr_opened: GitPullRequest,
  pr_merged: GitMerge,
  pr_review: MessageSquareWarning,
  remote_update_applied: RefreshCw,
  remote_update_available: Download,
  remote_sync_error: AlertCircle,
  pr_party_ready: ClipboardCheck,
};

const colorByType: Record<NotificationType, string> = {
  suggestion_submitted: "text-amber-500",
  suggestion_approved: "text-green-500",
  suggestion_rejected: "text-red-500",
  suggestion_changes_requested: "text-orange-500",
  suggestion_auto_submitted: "text-orange-500",
  join_request: "text-blue-500",
  pr_opened: "text-indigo-500",
  pr_merged: "text-purple-500",
  pr_review: "text-amber-500",
  remote_update_applied: "text-blue-500",
  remote_update_available: "text-indigo-500",
  remote_sync_error: "text-red-500",
  pr_party_ready: "text-emerald-500",
};

/**
 * A `target_url` is server data that ends up in `router.push`. Only a
 * same-origin *relative* path may be navigated to: an absolute URL, or the
 * protocol-relative `//evil.test` form that looks relative but is not, would
 * turn a notification row into an open redirect (R21). Anything else falls
 * through to the type switch, which only ever builds paths from our own routes.
 *
 * Backslashes are rejected everywhere because URL parsers normalise them as
 * path separators, including into authority forms. C0/DEL controls are also
 * rejected: trimming or parser normalisation must never be able to turn server
 * data into a different navigation target than the string we validated.
 */
export function isSafeInternalUrl(url: string | undefined | null): url is string {
  if (typeof url !== "string" || !url.startsWith("/") || url.startsWith("//")) {
    return false;
  }

  for (const character of url) {
    const code = character.charCodeAt(0);
    if (character === "\\" || code <= 0x1f || code === 0x7f) return false;
  }

  return true;
}

function getTargetUrl(notification: { type: NotificationType; project_id?: string | null; target_id?: string; target_url?: string }): string {
  if (isSafeInternalUrl(notification.target_url)) return notification.target_url;

  // Not every notification belongs to a project — PR Party rows do not — so a
  // project-scoped fallback is not always available.
  if (notification.type === "pr_party_ready") return "/pr-party";
  if (!notification.project_id) return "/";

  const base = `/projects/${notification.project_id}`;

  switch (notification.type) {
    case "suggestion_submitted":
    case "suggestion_auto_submitted":
      return `${base}/suggestions/review`;
    case "suggestion_approved":
    case "suggestion_rejected":
    case "suggestion_changes_requested":
      return `${base}/suggestions`;
    case "join_request":
      return `${base}/settings#join-requests`;
    case "pr_opened":
    case "pr_merged":
    case "pr_review":
      return notification.target_id
        ? `${base}/pull-requests/${notification.target_id}`
        : `${base}/pull-requests`;
    case "remote_update_applied":
      return `${base}/settings#remote-sync`;
    case "remote_update_available":
      return notification.target_id
        ? `${base}/pull-requests/${notification.target_id}`
        : `${base}/settings#remote-sync`;
    case "remote_sync_error":
      return `${base}/settings#remote-sync`;
    default:
      return base;
  }
}

export function NotificationBell() {
  const {
    notifications,
    unreadCount,
    isLoading,
    loadState,
    hasOlder,
    isLoadingOlder,
    olderFailed,
    loadOlder,
    markAsRead,
    markAllAsRead,
    refetch,
  } = useNotifications();

  const { isOpen, setIsOpen, containerRef, triggerRef } = useDismissableMenu();
  const panelRef = useRef<HTMLDivElement>(null);
  useKeepOnScreen(panelRef, isOpen);
  const panelId = useId();
  const unreadId = useId();
  const router = useRouter();

  // Opening never waits for the server: a late answer would move someone who has gone elsewhere.
  const handleNotificationClick = (id: string, url: string, isRead: boolean) => {
    setIsOpen(false);
    if (!isRead) void markAsRead(id);
    router.push(url);
  };

  const [markAllState, setMarkAllState] = useState<"idle" | "busy" | "failed">("idle");
  const handleMarkAll = async () => {
    if (markAllState === "busy") return;
    setMarkAllState("busy");
    setMarkAllState((await markAllAsRead()) === false ? "failed" : "idle");
  };
  // A notice the reader has seen goes when the panel closes. One that comes while it is closed waits.
  useEffect(() => {
    if (!isOpen) return;
    return () => setMarkAllState((state) => (state === "failed" ? "idle" : state));
  }, [isOpen]);

  // Show nothing if no notifications hook data is available
  // (the hook already checks auth status)
  const totalCount = notifications.length;

  // The button moves down or goes away as rows arrive, so focus continues at the first new row.
  const listRef = useRef<HTMLDivElement>(null);
  const focusFromRef = useRef<number | null>(null);
  const handleShowOlder = async () => {
    if (isLoadingOlder) return;
    focusFromRef.current = totalCount;
    await loadOlder();
  };
  useEffect(() => {
    const from = focusFromRef.current;
    if (from === null || isLoadingOlder) return;
    focusFromRef.current = null;
    const row = listRef.current?.querySelectorAll<HTMLElement>("[data-notification]")[from];
    const focused = document.activeElement;
    if (row && (!focused || focused === document.body || listRef.current?.contains(focused))) row.focus();
  }, [isLoadingOlder]);

  // "Try again" goes away with the failure, so focus continues at the first row, or at the bell.
  const isRetryRef = useRef(false);
  const handleRetry = () => {
    if (isLoading) return;
    isRetryRef.current = true;
    refetch();
  };
  useEffect(() => {
    if (loadState !== "loaded" || !isRetryRef.current) return;
    isRetryRef.current = false;
    if (!listRef.current || (document.activeElement && document.activeElement !== document.body)) return;
    (listRef.current.querySelector<HTMLElement>("[data-notification]") ?? triggerRef.current)?.focus();
  }, [loadState, triggerRef]);

  return (
    <div className="relative" ref={containerRef}>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        aria-expanded={isOpen}
        aria-controls={isOpen ? panelId : undefined}
        className="relative rounded-full p-1.5 text-slate-500 hover:text-slate-700 hover:bg-slate-100 dark:text-slate-400 dark:hover:text-slate-200 dark:hover:bg-slate-800 focus:outline-hidden focus:ring-2 focus:ring-indigo-500 focus:ring-offset-2 transition-colors"
        aria-label="Notifications"
        aria-describedby={unreadCount > 0 ? unreadId : undefined}
      >
        <Bell className="h-5 w-5" aria-hidden="true" />
        {unreadCount > 0 && (
          <span className="absolute -top-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-500 px-1 text-[10px] font-bold text-white">
            {unreadCount > 99 ? "99+" : unreadCount}
            <span id={unreadId} className="sr-only">{`${unreadCount} unread`}</span>
          </span>
        )}
      </button>

      {isOpen && (
        <div ref={panelRef} id={panelId} className="absolute right-0 mt-2 w-80 max-w-[calc(100vw-1rem)] rounded-md bg-white dark:bg-slate-800 shadow-lg ring-1 ring-black ring-opacity-5 z-50">
          {/* Header */}
          <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 dark:border-slate-700">
            <p className="text-sm font-medium text-slate-900 dark:text-white">
              Notifications
            </p>
            {unreadCount > 0 && (
              <button
                onClick={() => void handleMarkAll()}
                aria-disabled={markAllState === "busy"}
                className="text-xs text-primary-600 hover:text-primary-700 dark:text-primary-400 dark:hover:text-primary-300"
              >
                {markAllState === "busy" ? "Marking…" : "Mark all as read"}
              </button>
            )}
          </div>
          {markAllState === "failed" && unreadCount > 0 && (
            <p role="alert" className="px-4 pt-3 text-sm text-red-600 dark:text-red-400">
              Could not mark them as read. Try again.
            </p>
          )}

          {/* List */}
          <div ref={listRef} className="max-h-80 overflow-y-auto">
            {totalCount === 0 && loadState === "loading" ? (
              <p role="status" className="px-4 py-8 text-center text-sm text-slate-500 dark:text-slate-400">
                Loading notifications…
              </p>
            ) : totalCount === 0 && loadState === "failed" ? (
              <div className="px-4 py-6 text-center">
                <p role="alert" className="text-sm text-red-600 dark:text-red-400">
                  Could not load notifications.
                </p>
                <button
                  type="button"
                  onClick={handleRetry}
                  aria-disabled={isLoading}
                  className="mt-2 px-3 py-2 text-sm font-medium text-primary-600 hover:underline dark:text-primary-400"
                >
                  {isLoading ? "Loading…" : "Try again"}
                </button>
              </div>
            ) : totalCount === 0 ? (
              <p className="px-4 py-8 text-center text-sm text-slate-500 dark:text-slate-400">
                No notifications
              </p>
            ) : (
              notifications.map((n) => {
                const Icon = iconByType[n.type] || Bell;
                const iconColor = colorByType[n.type] || "text-slate-400";
                const url = getTargetUrl(n);

                return (
                  <button
                    key={n.id}
                    data-notification
                    onClick={() => handleNotificationClick(n.id, url, n.is_read)}
                    className={cn(
                      "flex w-full items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-slate-50 dark:hover:bg-slate-700/50",
                      !n.is_read && "bg-primary-50/50 dark:bg-primary-900/10",
                    )}
                  >
                    <Icon className={cn("mt-0.5 h-4 w-4 flex-shrink-0", iconColor)} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <p className={cn(
                          "text-sm truncate",
                          n.is_read
                            ? "text-slate-700 dark:text-slate-300"
                            : "font-medium text-slate-900 dark:text-white",
                        )}>
                          {n.title}
                        </p>
                        {!n.is_read && (
                          <span className="mt-1.5 h-2 w-2 flex-shrink-0 rounded-full bg-primary-500" />
                        )}
                      </div>
                      {n.body && (
                        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 line-clamp-2">
                          {n.body}
                        </p>
                      )}
                      <p className="mt-0.5 text-xs text-slate-400 dark:text-slate-500">
                        {n.project_name
                          ? `${n.project_name} · ${formatTimeAgo(n.created_at)}`
                          : formatTimeAgo(n.created_at)}
                      </p>
                    </div>
                  </button>
                );
              })
            )}
            {olderFailed && (
              <p role="alert" className="px-4 pt-3 text-sm text-red-600 dark:text-red-400">
                Could not load older notifications.
              </p>
            )}
            {hasOlder && (
              <button
                type="button"
                onClick={handleShowOlder}
                aria-disabled={isLoadingOlder}
                className="w-full px-4 py-3 text-center text-sm font-medium text-primary-600 hover:bg-slate-50 dark:text-primary-400 dark:hover:bg-slate-700/50"
              >
                {isLoadingOlder ? "Loading…" : "Show older"}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
