import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { PRActions } from "@/components/pr/PRActions";
import type { PullRequest } from "@/lib/api/pullRequests";

const pr: PullRequest = {
  id: "pr", project_id: "project", pr_number: 7, title: "Merged ontology",
  source_branch: "feature/topic", target_branch: "main", status: "merged", author_id: "author",
  github_sync_status: "not_configured", created_at: "2026-09-01T12:00:00Z",
  review_count: 0, approval_count: 0, comment_count: 0, commits_ahead: 0, can_merge: false,
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
function mount(list: Response, rejectDelete = false, alreadyDeleted = false) {
  let deletes = 0;
  const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer test-token");
    if (init?.method === "GET" && url.pathname.endsWith("/branches")) return list;
    if (init?.method === "DELETE" && url.pathname.endsWith("/branches/feature%2Ftopic")) {
      if (alreadyDeleted) return json({ detail: "Branch not found" }, 404);
      if (rejectDelete && ++deletes === 1) return json({ detail: "Branch deletion denied" }, 403);
      return new Response(null, { status: 204 });
    }
    throw new Error(`Unexpected request: ${init?.method} ${url.pathname}`);
  });
  vi.stubGlobal("fetch", fetcher);
  render(<PRActions projectId="project" pr={pr} accessToken="test-token" userRole="owner" onUpdate={vi.fn()} />);
  return fetcher;
}
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("a write that succeeds before its refresh fails", () => {
  const open: PullRequest = { ...pr, status: "open", can_merge: true };
  function mountOpen(writePath: string) {
    const onUpdate = vi.fn();
    const onReviewSubmitted = vi.fn();
    const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const { pathname } = new URL(String(input));
      if (init?.method === "POST" && pathname.endsWith(writePath)) return json({ success: true });
      return json({ detail: "Service unavailable" }, 403);
    });
    vi.stubGlobal("fetch", fetcher);
    render(<PRActions projectId="project" pr={open} accessToken="test-token" userRole="owner" onUpdate={onUpdate} onReviewSubmitted={onReviewSubmitted} />);
    return { onUpdate, onReviewSubmitted };
  }

  it("shows a completed merge as merged and closes the dialog", async () => {
    const { onUpdate } = mountOpen("/merge");
    fireEvent.click(screen.getByRole("button", { name: "Merge" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Merge" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(onUpdate).toHaveBeenCalledWith(expect.objectContaining({ pr_number: 7, status: "merged" }));
  });

  it("says a submitted review went in and clears its form", async () => {
    const { onReviewSubmitted } = mountOpen("/reviews");
    fireEvent.click(screen.getByRole("button", { name: "Review" }));
    fireEvent.click(screen.getByRole("button", { name: "Approve" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Your review was submitted.");
    expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
    expect(onReviewSubmitted).toHaveBeenCalledTimes(1);
  });
});

describe("merged PR actions through the real branch API and confirmation dialog", () => {
  it("deletes the listed source branch only after confirmation and preserves the editor destination", async () => {
    const fetcher = mount(json({ items: [{ name: "main" }, { name: pr.source_branch }] }));
    fireEvent.click(await screen.findByRole("button", { name: /Delete Branch/ }));
    expect(fetcher.mock.calls.some(([, init]) => init?.method === "DELETE")).toBe(false);
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete Branch" }));
    await screen.findByText(/Branch .* deleted/);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(fetcher.mock.calls.filter(([, init]) => init?.method === "DELETE")).toHaveLength(1);
    expect(screen.getByRole("link", { name: "Continue to Editor" }).getAttribute("href")).toBe("/projects/project/editor?branch=main");
  });

  it("keeps deletion available after a failed branch lookup and retries a rejected deletion", async () => {
    const fetcher = mount(json({ detail: "Branch listing unavailable" }, 403), true);
    fireEvent.click(await screen.findByRole("button", { name: /Delete Branch/ }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete Branch" }));
    await screen.findByText(/Branch deletion denied/);
    expect(screen.queryByText(/Branch .* deleted/)).toBeNull();
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete Branch" }));
    await screen.findByText(/Branch .* deleted/);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(fetcher.mock.calls.filter(([, init]) => init?.method === "DELETE")).toHaveLength(2);
  });

  it("reports the branch as deleted when it was already gone", async () => {
    const fetcher = mount(json({ items: [{ name: "main" }, { name: pr.source_branch }] }), false, true);
    fireEvent.click(await screen.findByRole("button", { name: /Delete Branch/ }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete Branch" }));
    await screen.findByText(/Branch .* deleted/);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.queryByText(/not found/i)).toBeNull();
    expect(fetcher.mock.calls.filter(([, init]) => init?.method === "DELETE")).toHaveLength(1);
  });

  it("shows an already deleted source branch without offering a destructive action", async () => {
    const fetcher = mount(json({ items: [{ name: "main" }] }));
    await screen.findByText(/Branch .* deleted/);
    expect(screen.queryByRole("button", { name: /Delete Branch/ })).toBeNull();
    expect(fetcher).toHaveBeenCalledOnce();
  });
});
