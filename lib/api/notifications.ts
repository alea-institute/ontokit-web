/**
 * Notifications API client
 *
 * Unified notification system for suggestion reviews, join requests,
 * PR events, and other project-level activities.
 */

import { api } from "./client";

// --- Types ---

export type NotificationType =
  | "suggestion_submitted"
  | "suggestion_approved"
  | "suggestion_rejected"
  | "suggestion_changes_requested"
  | "suggestion_auto_submitted"
  | "join_request"
  | "pr_opened"
  | "pr_merged"
  | "pr_review"
  | "remote_update_applied"
  | "remote_update_available"
  | "remote_sync_error"
  /** PR Party: a brief finished brewing and the card is ready to review. */
  | "pr_party_ready";

export interface Notification {
  id: string;
  type: NotificationType;
  title: string;
  body?: string;
  /**
   * Absent on notifications that are not about a project. PR Party rows are the
   * first of these — a review card belongs to a GitHub PR, not to an OntoKit
   * project — and the API sends null for both fields.
   */
  project_id?: string | null;
  project_name?: string | null;
  target_id?: string;
  target_url?: string;
  is_read: boolean;
  created_at: string;
}

export interface NotificationListResponse {
  items: Notification[];
  total: number;
  unread_count: number;
}

// --- API ---

export const notificationsApi = {
  /**
   * List notifications for the current user.
   * Optionally filter to unread only, or skip the newest `skip` of them.
   */
  list: (token: string, unreadOnly?: boolean, skip?: number) =>
    api.get<NotificationListResponse>("/api/v1/notifications", {
      headers: { Authorization: `Bearer ${token}` },
      params: { unread_only: unreadOnly, skip },
    }),

  /**
   * Mark a single notification as read.
   */
  markAsRead: (id: string, token: string) =>
    api.post<void>(`/api/v1/notifications/${id}/read`, undefined, {
      headers: { Authorization: `Bearer ${token}` },
    }),

  /**
   * Mark all notifications as read.
   */
  markAllAsRead: (token: string) =>
    api.post<void>("/api/v1/notifications/read-all", undefined, {
      headers: { Authorization: `Bearer ${token}` },
    }),
};
