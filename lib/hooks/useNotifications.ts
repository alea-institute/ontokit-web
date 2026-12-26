"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { useSession } from "next-auth/react";
import {
  notificationsApi,
  type Notification,
} from "@/lib/api/notifications";
/** Event name dispatched to trigger an immediate notification refetch. */
export const NOTIFICATIONS_CHANGED_EVENT = "notifications:changed";

const POLL_INTERVAL = 30_000; // 30 seconds
const EMPTY_NOTIFICATIONS = { notifications: [] as Notification[], unreadCount: 0, total: 0, hasLoaded: false };

/** A fresh first page, followed by the older rows already loaded. */
function withOlder(firstPage: Notification[], total: number, loaded: Notification[]): Notification[] {
  const last = firstPage.at(-1);
  if (!last || firstPage.length >= total) return firstPage;
  const ids = new Set(firstPage.map((item) => item.id));
  const oldest = Date.parse(last.created_at);
  return [...firstPage, ...loaded.filter((item) => !ids.has(item.id) && Date.parse(item.created_at) <= oldest)];
}

export interface UseNotificationsReturn {
  notifications: Notification[];
  unreadCount: number;
  isLoading: boolean;
  /** Only "loaded" may read as "no notifications". A failed refresh keeps what loaded before. */
  loadState: "loading" | "failed" | "loaded";
  /** The server holds older notifications than those loaded. */
  hasOlder: boolean;
  isLoadingOlder: boolean;
  olderFailed: boolean;
  loadOlder: () => Promise<void>;
  markAsRead: (id: string) => Promise<void>;
  /** Resolves to false when the server did not take it. */
  markAllAsRead: () => Promise<boolean>;
  refetch: () => void;
}

export function useNotifications(): UseNotificationsReturn {
  const { data: session, status } = useSession();
  const [{ notifications, unreadCount, total, hasLoaded }, setNotificationState] = useState(EMPTY_NOTIFICATIONS);
  const [isLoading, setIsLoading] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [isLoadingOlder, setIsLoadingOlder] = useState(false);
  const [olderFailed, setOlderFailed] = useState(false);
  // A server without paging repeats its first page; asking it again would never end.
  const [olderEnded, setOlderEnded] = useState(false);
  const olderRequestRef = useRef(0);
  const stopPollingRef = useRef(false);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const scopeRef = useRef(0);
  const requestRef = useRef(0);
  const mountedRef = useRef(false);
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  // A renewed session for the same person keeps the list on screen while it reloads.
  const reader = session?.accessToken ? session.user?.id ?? session.accessToken : null;
  useEffect(() => {
    setNotificationState(EMPTY_NOTIFICATIONS);
    setOlderEnded(false);
  }, [reader]);

  useEffect(() => {
    const scope = ++scopeRef.current;
    stopPollingRef.current = false;
    setLoadFailed(false);
    setIsLoading(false);
    setIsLoadingOlder(false);
    setOlderFailed(false);
    return () => { scopeRef.current = scope + 1; };
  }, [session?.accessToken, status]);

  const fetchNotifications = useCallback(async () => {
    if (status !== "authenticated" || !session?.accessToken || stopPollingRef.current) return;
    const scope = scopeRef.current;
    const request = ++requestRef.current;
    const isCurrent = () => scope === scopeRef.current && request === requestRef.current;

    try {
      setIsLoading(true);
      const response = await notificationsApi.list(session.accessToken);
      if (!isCurrent()) return;
      const total = response.total ?? response.items.length;
      setNotificationState((prev) => ({
        notifications: withOlder(response.items, total, prev.notifications),
        unreadCount: response.unread_count,
        total,
        hasLoaded: true,
      }));
      setLoadFailed(false);
    } catch (err) {
      if (!isCurrent()) return;
      setLoadFailed(true);
      // Stop polling on 401 (expired session)
      if (err && typeof err === "object" && "status" in err && (err as { status: number }).status === 401) {
        stopPollingRef.current = true;
      }
    } finally {
      if (isCurrent()) setIsLoading(false);
    }
  }, [session?.accessToken, status]);

  const loadOlder = useCallback(async () => {
    if (!session?.accessToken) return;
    const scope = scopeRef.current;
    const request = ++olderRequestRef.current;
    const isCurrent = () => scope === scopeRef.current && request === olderRequestRef.current;
    const known = new Set(notifications.map((item) => item.id));
    setIsLoadingOlder(true);
    setOlderFailed(false);
    try {
      const response = await notificationsApi.list(session.accessToken, undefined, notifications.length);
      if (!isCurrent()) return;
      if (response.items.every((item) => known.has(item.id))) setOlderEnded(true);
      setNotificationState((prev) => {
        const shown = new Set(prev.notifications.map((item) => item.id));
        return { ...prev, notifications: [...prev.notifications, ...response.items.filter((item) => !shown.has(item.id))] };
      });
    } catch {
      if (isCurrent()) setOlderFailed(true);
    } finally {
      if (isCurrent()) setIsLoadingOlder(false);
    }
  }, [session?.accessToken, notifications]);

  // Initial fetch + polling
  useEffect(() => {
    fetchNotifications();

    intervalRef.current = setInterval(fetchNotifications, POLL_INTERVAL);
    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current);
    };
  }, [fetchNotifications]);

  // Listen for immediate refetch events
  useEffect(() => {
    const handler = () => fetchNotifications();
    window.addEventListener(NOTIFICATIONS_CHANGED_EVENT, handler);
    return () => window.removeEventListener(NOTIFICATIONS_CHANGED_EVENT, handler);
  }, [fetchNotifications]);

  const markAsRead = useCallback(async (id: string) => {
    if (!session?.accessToken) return;
    const scope = scopeRef.current;
    try {
      await notificationsApi.markAsRead(id, session.accessToken);
      // The page it opened has a bell of its own, which may have counted this one as unread.
      if (!mountedRef.current) window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED_EVENT));
      if (scope !== scopeRef.current) return;
      setNotificationState((prev) => {
        const notification = prev.notifications.find((item) => item.id === id);
        if (!notification || notification.is_read) return prev;
        return {
          ...prev,
          notifications: prev.notifications.map((item) =>
            item.id === id ? { ...item, is_read: true } : item,
          ),
          unreadCount: Math.max(0, prev.unreadCount - 1),
        };
      });
      // Starting a fresh list supersedes requests made before the read succeeded.
      void fetchNotifications();
    } catch {
      // Silently fail — not critical
    }
  }, [session?.accessToken, fetchNotifications]);

  const markAllAsRead = useCallback(async () => {
    if (!session?.accessToken) return false;
    const scope = scopeRef.current;
    try {
      await notificationsApi.markAllAsRead(session.accessToken);
      if (scope !== scopeRef.current) return true;
      setNotificationState((prev) => ({
        ...prev,
        notifications: prev.notifications.map((item) => ({ ...item, is_read: true })),
        unreadCount: 0,
      }));
      // An older page asked for before this would still show its rows as unread.
      olderRequestRef.current += 1;
      setIsLoadingOlder(false);
      void fetchNotifications();
      return true;
    } catch {
      return false;
    }
  }, [session?.accessToken, fetchNotifications]);

  // Someone asking again is worth a try even after an expired session stopped the polling.
  const refetch = useCallback(() => {
    stopPollingRef.current = false;
    void fetchNotifications();
  }, [fetchNotifications]);

  return {
    notifications,
    unreadCount,
    isLoading,
    // Nobody signed in has none to wait for.
    loadState: hasLoaded || status === "unauthenticated" ? "loaded" : loadFailed ? "failed" : "loading",
    hasOlder: !olderEnded && notifications.length < total,
    isLoadingOlder,
    olderFailed,
    loadOlder,
    markAsRead,
    markAllAsRead,
    refetch,
  };
}
