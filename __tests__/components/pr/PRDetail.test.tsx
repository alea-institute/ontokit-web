import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, act } from "@testing-library/react";
import type {
  PullRequest,
  Review,
  Comment,
  PRCommit,
  PRDiffResponse,
} from "@/lib/api/pullRequests";

// ---- mocks (must precede component import) ----

vi.mock("@/lib/api/pullRequests", () => ({
  pullRequestsApi: {
    get: vi.fn(),
    listReviews: vi.fn(),
    listComments: vi.fn(),
    createComment: vi.fn(),
    getCommits: vi.fn(),
    getDiff: vi.fn(),
    retryGitHubSync: vi.fn(),
  },
}));

vi.mock("@/components/pr/PRActions", () => ({
  PRActions: (props: Record<string, unknown>) => (
    <div data-testid="pr-actions" data-project-id={props.projectId} />
  ),
}));

vi.mock("@/components/pr/PRCommentThread", () => ({
  PRCommentThread: (props: Record<string, unknown>) => (
    <div data-testid="pr-comment-thread" data-pr-number={props.prNumber} />
  ),
}));

vi.mock("@/components/ui/button", () => ({
  Button: ({
    children,
    ...props
  }: React.ButtonHTMLAttributes<HTMLButtonElement> & {
    size?: string;
    variant?: string;
    children?: React.ReactNode;
  }) => <button {...props}>{children}</button>,
}));

import { PRDetail } from "@/components/pr/PRDetail";
import { pullRequestsApi } from "@/lib/api/pullRequests";

// ---- helpers ----

function makePR(overrides: Partial<PullRequest> = {}): PullRequest {
  return {
    id: "pr-1",
    project_id: "proj-1",
    pr_number: 7,
    title: "Add owl:Thing subclass",
    description: "Introduces a new top-level class.",
    source_branch: "feature/thing",
    target_branch: "main",
    status: "open",
    author_id: "user-1",
    github_sync_status: "not_configured",
    author: { id: "user-1", name: "Alice" },
    created_at: "2025-06-01T10:00:00Z",
    review_count: 0,
    approval_count: 0,
    comment_count: 2,
    commits_ahead: 3,
    can_merge: true,
    ...overrides,
  };
}

function makeReview(overrides: Partial<Review> = {}): Review {
  return {
    id: "rev-1",
    pull_request_id: "pr-1",
    reviewer_id: "user-2",
    reviewer: { id: "user-2", name: "Bob" },
    status: "approved",
    body: "Looks good!",
    created_at: "2025-06-02T10:00:00Z",
    ...overrides,
  };
}

function makeComment(overrides: Partial<Comment> = {}): Comment {
  return {
    id: "comment-1",
    pull_request_id: "pr-1",
    author_id: "user-1",
    author: { id: "user-1", name: "Alice" },
    body: "Ready for review.",
    created_at: "2025-06-01T12:00:00Z",
    replies: [],
    ...overrides,
  };
}

function makeCommit(overrides: Partial<PRCommit> = {}): PRCommit {
  return {
    hash: "abc123def456",
    short_hash: "abc123d",
    message: "Add owl:Thing subclass\n\nExtended description",
    author_name: "Alice",
    author_email: "alice@example.com",
    timestamp: "2025-06-01T11:00:00Z",
    ...overrides,
  };
}

const mockApi = pullRequestsApi as unknown as {
  get: ReturnType<typeof vi.fn>;
  listReviews: ReturnType<typeof vi.fn>;
  listComments: ReturnType<typeof vi.fn>;
  createComment: ReturnType<typeof vi.fn>;
  getCommits: ReturnType<typeof vi.fn>;
  getDiff: ReturnType<typeof vi.fn>;
  retryGitHubSync: ReturnType<typeof vi.fn>;
};

function setupSuccessfulLoad(
  pr: PullRequest = makePR(),
  reviews: Review[] = [],
  comments: Comment[] = []
) {
  mockApi.get.mockResolvedValue(pr);
  mockApi.listReviews.mockResolvedValue({ items: reviews, total: reviews.length });
  mockApi.listComments.mockResolvedValue({ items: comments, total: comments.length });
}

// ---- tests ----

describe("PRDetail", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // -- loading / error states --

  it("shows a loading spinner initially", () => {
    // Never resolve so we stay in loading state
    mockApi.get.mockReturnValue(new Promise(() => {}));
    const { container } = render(<PRDetail projectId="proj-1" prNumber={7} />);
    expect(container.querySelector(".animate-spin")).toBeTruthy();
  });

  it("shows error message when API call fails", async () => {
    mockApi.get.mockRejectedValue(new Error("Network failure"));
    render(<PRDetail projectId="proj-1" prNumber={7} />);
    await waitFor(() => {
      expect(screen.getByText("Network failure")).toBeDefined();
    });
  });

  it("shows 'Pull request not found' when PR is null and no error", async () => {
    mockApi.get.mockResolvedValue(null);
    mockApi.listReviews.mockResolvedValue({ items: [], total: 0 });
    mockApi.listComments.mockResolvedValue({ items: [], total: 0 });
    render(<PRDetail projectId="proj-1" prNumber={7} />);
    await waitFor(() => {
      expect(screen.getByText("Pull request not found")).toBeDefined();
    });
  });

  // -- header rendering --

  it("renders PR title and number", async () => {
    setupSuccessfulLoad();
    render(<PRDetail projectId="proj-1" prNumber={7} />);
    await waitFor(() => {
      expect(screen.getByText("Add owl:Thing subclass")).toBeDefined();
      expect(screen.getByText("#7")).toBeDefined();
    });
  });

  it("renders Open status badge for open PRs", async () => {
    setupSuccessfulLoad(makePR({ status: "open" }));
    render(<PRDetail projectId="proj-1" prNumber={7} />);
    await waitFor(() => {
      expect(screen.getByText("Open")).toBeDefined();
    });
  });

  it("renders Merged status badge for merged PRs", async () => {
    setupSuccessfulLoad(makePR({ status: "merged", merged_at: "2025-06-05T10:00:00Z" }));
    render(<PRDetail projectId="proj-1" prNumber={7} />);
    await waitFor(() => {
      expect(screen.getByText("Merged")).toBeDefined();
    });
  });

  it("renders Closed status badge for closed PRs", async () => {
    setupSuccessfulLoad(makePR({ status: "closed" }));
    render(<PRDetail projectId="proj-1" prNumber={7} />);
    await waitFor(() => {
      expect(screen.getByText("Closed")).toBeDefined();
    });
  });

  // -- metadata --

  it("shows branch names", async () => {
    setupSuccessfulLoad();
    render(<PRDetail projectId="proj-1" prNumber={7} />);
    await waitFor(() => {
      expect(screen.getByText("feature/thing")).toBeDefined();
      expect(screen.getByText("main")).toBeDefined();
    });
  });

  it("shows author name", async () => {
    setupSuccessfulLoad();
    render(<PRDetail projectId="proj-1" prNumber={7} />);
    await waitFor(() => {
      expect(screen.getByText("Alice")).toBeDefined();
    });
  });

  it("falls back to author_id when author name is absent", async () => {
    setupSuccessfulLoad(makePR({ author: undefined, author_id: "uid-xyz" }));
    render(<PRDetail projectId="proj-1" prNumber={7} />);
    await waitFor(() => {
      expect(screen.getByText("uid-xyz")).toBeDefined();
    });
  });

  it("says in plain words who merged the pull request on GitHub", async () => {
    setupSuccessfulLoad(makePR({ status: "merged", merged_at: "2025-06-05T10:00:00Z", merged_by: "github:octocat" }));
    render(<PRDetail projectId="proj-1" prNumber={7} />);
    expect(await screen.findByText(/^merged by octocat on GitHub, /)).toBeDefined();
  });

  it("shows merged date for merged PRs", async () => {
    setupSuccessfulLoad(
      makePR({ status: "merged", merged_at: "2025-06-05T10:00:00Z" })
    );
    render(<PRDetail projectId="proj-1" prNumber={7} />);
    await waitFor(() => {
      expect(screen.getByText(/merged/)).toBeDefined();
    });
  });

  it("shows opened date for open PRs", async () => {
    setupSuccessfulLoad(makePR({ status: "open" }));
    render(<PRDetail projectId="proj-1" prNumber={7} />);
    await waitFor(() => {
      expect(screen.getByText(/opened/)).toBeDefined();
    });
  });

  // -- description --

  it("renders PR description when present", async () => {
    setupSuccessfulLoad(makePR({ description: "Some details here." }));
    render(<PRDetail projectId="proj-1" prNumber={7} />);
    await waitFor(() => {
      expect(screen.getByText("Some details here.")).toBeDefined();
    });
  });

  it("does not render description block when absent", async () => {
    setupSuccessfulLoad(makePR({ description: undefined }));
    render(<PRDetail projectId="proj-1" prNumber={7} />);
    await waitFor(() => {
      expect(screen.getByText("Add owl:Thing subclass")).toBeDefined();
    });
    expect(screen.queryByText("Some details here.")).toBeNull();
  });

  // -- PRActions --

  it("renders PRActions when accessToken is provided", async () => {
    setupSuccessfulLoad();
    render(<PRDetail projectId="proj-1" prNumber={7} accessToken="tok-123" />);
    await waitFor(() => {
      expect(screen.getByTestId("pr-actions")).toBeDefined();
    });
  });

  it("does not render PRActions when accessToken is absent", async () => {
    setupSuccessfulLoad();
    render(<PRDetail projectId="proj-1" prNumber={7} />);
    await waitFor(() => {
      expect(screen.getByText("Add owl:Thing subclass")).toBeDefined();
    });
    expect(screen.queryByTestId("pr-actions")).toBeNull();
  });

  // -- tab navigation --

  it("defaults to conversation tab", async () => {
    setupSuccessfulLoad(makePR(), [], [makeComment()]);
    render(<PRDetail projectId="proj-1" prNumber={7} accessToken="tok" />);
    await waitFor(() => {
      expect(screen.getByText("Comments")).toBeDefined();
      expect(screen.getByTestId("pr-comment-thread")).toBeDefined();
    });
  });

  it("shows comment count badge on conversation tab", async () => {
    const comments = [makeComment(), makeComment({ id: "comment-2" })];
    setupSuccessfulLoad(makePR(), [], comments);
    render(<PRDetail projectId="proj-1" prNumber={7} />);
    await waitFor(() => {
      expect(screen.getByText("2")).toBeDefined();
    });
  });

  it("shows commits ahead count badge on commits tab", async () => {
    setupSuccessfulLoad(makePR({ commits_ahead: 5 }));
    render(<PRDetail projectId="proj-1" prNumber={7} />);
    await waitFor(() => {
      expect(screen.getByText("5")).toBeDefined();
    });
  });

  it("switches to commits tab and loads commits", async () => {
    setupSuccessfulLoad();
    const commits = [makeCommit({ message: "Implement subclass hierarchy\n\nDetailed changes" })];
    mockApi.getCommits.mockResolvedValue({ items: commits, total: 1 });

    render(<PRDetail projectId="proj-1" prNumber={7} accessToken="tok" />);
    await waitFor(() => {
      expect(screen.getByText("Commits")).toBeDefined();
    });

    await act(async () => {
      fireEvent.click(screen.getByText("Commits"));
    });

    await waitFor(() => {
      expect(mockApi.getCommits).toHaveBeenCalledWith("proj-1", 7, "tok");
      expect(screen.getByText("Implement subclass hierarchy")).toBeDefined();
      expect(screen.getAllByText("abc123d").length).toBeGreaterThanOrEqual(1);
    });
  });

  it("shows 'No commits found' when commits list is empty", async () => {
    setupSuccessfulLoad();
    mockApi.getCommits.mockResolvedValue({ items: [], total: 0 });

    render(<PRDetail projectId="proj-1" prNumber={7} accessToken="tok" />);
    await waitFor(() => screen.getByText("Commits"));

    await act(async () => {
      fireEvent.click(screen.getByText("Commits"));
    });

    await waitFor(() => {
      expect(screen.getByText("No commits found")).toBeDefined();
    });
  });

  it("switches to files tab and loads diff", async () => {
    setupSuccessfulLoad();
    const diffData: PRDiffResponse = {
      files: [
        {
          path: "ontology.ttl",
          change_type: "modified",
          additions: 10,
          deletions: 2,
          patch: "+added line\n-removed line",
        },
      ],
      total_additions: 10,
      total_deletions: 2,
      files_changed: 1,
    };
    mockApi.getDiff.mockResolvedValue(diffData);

    render(<PRDetail projectId="proj-1" prNumber={7} accessToken="tok" />);
    await waitFor(() => screen.getByText("Files Changed"));

    await act(async () => {
      fireEvent.click(screen.getByText("Files Changed"));
    });

    await waitFor(() => {
      expect(mockApi.getDiff).toHaveBeenCalledWith("proj-1", 7, "tok");
      expect(screen.getAllByText("1 file changed").length).toBeGreaterThanOrEqual(1);
      expect(screen.getAllByText("+10").length).toBeGreaterThanOrEqual(1);
      expect(screen.getAllByText("-2").length).toBeGreaterThanOrEqual(1);
      expect(screen.getAllByText("ontology.ttl").length).toBeGreaterThanOrEqual(1);
    });
  });

  it("shows plural 'files changed' for multiple files", async () => {
    setupSuccessfulLoad();
    const diffData: PRDiffResponse = {
      files: [
        { path: "a.ttl", change_type: "added", additions: 1, deletions: 0 },
        { path: "b.ttl", change_type: "modified", additions: 2, deletions: 1 },
      ],
      total_additions: 3,
      total_deletions: 1,
      files_changed: 2,
    };
    mockApi.getDiff.mockResolvedValue(diffData);

    render(<PRDetail projectId="proj-1" prNumber={7} accessToken="tok" />);
    await waitFor(() => screen.getByText("Files Changed"));

    await act(async () => {
      fireEvent.click(screen.getByText("Files Changed"));
    });

    await waitFor(() => {
      expect(screen.getByText("2 files changed")).toBeDefined();
    });
  });

  it("shows 'No file changes found' when diff is empty", async () => {
    setupSuccessfulLoad();
    mockApi.getDiff.mockResolvedValue({
      files: [],
      total_additions: 0,
      total_deletions: 0,
      files_changed: 0,
    });

    render(<PRDetail projectId="proj-1" prNumber={7} accessToken="tok" />);
    await waitFor(() => screen.getByText("Files Changed"));

    await act(async () => {
      fireEvent.click(screen.getByText("Files Changed"));
    });

    await waitFor(() => {
      expect(screen.getByText("No file changes found")).toBeDefined();
    });
  });

  // -- reviews in conversation tab --

  it("renders reviews in conversation tab", async () => {
    const reviews = [
      makeReview({ status: "approved", body: "Looks good!", reviewer: { id: "u2", name: "Bob" } }),
    ];
    setupSuccessfulLoad(makePR(), reviews, []);
    render(<PRDetail projectId="proj-1" prNumber={7} />);
    await waitFor(() => {
      expect(screen.getByText("Reviews")).toBeDefined();
      expect(screen.getByText("Bob")).toBeDefined();
      expect(screen.getByText("approved")).toBeDefined();
      expect(screen.getByText("Looks good!")).toBeDefined();
    });
  });

  it("shows 'requested changes' status text for changes_requested reviews", async () => {
    const reviews = [
      makeReview({ status: "changes_requested", reviewer: { id: "u2", name: "Bob" } }),
    ];
    setupSuccessfulLoad(makePR(), reviews, []);
    render(<PRDetail projectId="proj-1" prNumber={7} />);
    await waitFor(() => {
      expect(screen.getByText("requested changes")).toBeDefined();
    });
  });

  it("shows 'commented' status text for commented reviews", async () => {
    const reviews = [
      makeReview({ status: "commented" as Review["status"], reviewer: { id: "u2", name: "Bob" } }),
    ];
    setupSuccessfulLoad(makePR(), reviews, []);
    render(<PRDetail projectId="proj-1" prNumber={7} />);
    await waitFor(() => {
      expect(screen.getByText("commented")).toBeDefined();
    });
  });

  // -- add comment --

  it("shows comment form when accessToken is provided", async () => {
    setupSuccessfulLoad(makePR(), [], []);
    render(<PRDetail projectId="proj-1" prNumber={7} accessToken="tok" />);
    await waitFor(() => {
      expect(screen.getByPlaceholderText("Leave a comment...")).toBeDefined();
      expect(screen.getByText("Comment")).toBeDefined();
    });
  });

  it("does not show comment form when accessToken is absent", async () => {
    setupSuccessfulLoad(makePR(), [], []);
    render(<PRDetail projectId="proj-1" prNumber={7} />);
    await waitFor(() => {
      expect(screen.getByText("Comments")).toBeDefined();
    });
    expect(screen.queryByPlaceholderText("Leave a comment...")).toBeNull();
  });

  it("submits a new comment and reloads comments", async () => {
    setupSuccessfulLoad(makePR(), [], []);
    mockApi.createComment.mockResolvedValue(makeComment({ body: "New comment" }));
    // After comment is created, listComments is called again
    mockApi.listComments.mockResolvedValueOnce({ items: [], total: 0 });
    mockApi.listComments.mockResolvedValue({
      items: [makeComment({ body: "New comment" })],
      total: 1,
    });

    render(<PRDetail projectId="proj-1" prNumber={7} accessToken="tok" />);
    await waitFor(() => screen.getByPlaceholderText("Leave a comment..."));

    const textarea = screen.getByPlaceholderText("Leave a comment...");
    fireEvent.change(textarea, { target: { value: "New comment" } });

    const commentBtn = screen.getByText("Comment");
    await act(async () => {
      fireEvent.click(commentBtn);
    });

    await waitFor(() => {
      expect(mockApi.createComment).toHaveBeenCalledWith(
        "proj-1",
        7,
        { body: "New comment" },
        "tok"
      );
    });
  });

  it("disables comment button when textarea is empty", async () => {
    setupSuccessfulLoad(makePR(), [], []);
    render(<PRDetail projectId="proj-1" prNumber={7} accessToken="tok" />);
    await waitFor(() => screen.getByText("Comment"));

    const commentBtn = screen.getByText("Comment");
    expect(commentBtn.hasAttribute("disabled")).toBe(true);
  });

  // -- GitHub link --

  it("shows the synced GitHub mirror link when its receipt is synced", async () => {
    setupSuccessfulLoad(makePR({
      github_pr_url: "https://github.com/org/repo/pull/7",
      github_sync_status: "synced",
    }));
    render(<PRDetail projectId="proj-1" prNumber={7} />);
    await waitFor(() => {
      expect(screen.getByText("GitHub mirror")).toBeDefined();
    });
  });

  it("shows not-configured state instead of an ungrounded GitHub link", async () => {
    setupSuccessfulLoad(makePR({
      github_pr_url: undefined,
      github_sync_status: "not_configured",
    }));
    render(<PRDetail projectId="proj-1" prNumber={7} />);
    expect(await screen.findByText("GitHub mirror not configured")).toBeDefined();
    expect(screen.queryByRole("link", { name: /GitHub mirror/i })).toBeNull();
  });

  it("shows pending synchronization without offering a duplicate retry", async () => {
    setupSuccessfulLoad(makePR({
      github_sync_status: "pending",
      github_sync_last_attempted_at: new Date().toISOString(),
    }));
    render(
      <PRDetail
        projectId="proj-1"
        prNumber={7}
        accessToken="tok"
        currentUserId="user-1"
      />,
    );

    expect(await screen.findByText("Syncing with GitHub…")).toBeDefined();
    expect(screen.queryByRole("button", { name: "Retry GitHub sync" })).toBeNull();
  });

  it("lets an authorized user recover a stale pending receipt", async () => {
    setupSuccessfulLoad(makePR({
      github_sync_status: "pending",
      github_sync_last_attempted_at: new Date(Date.now() - 6 * 60 * 1000).toISOString(),
    }));
    mockApi.retryGitHubSync.mockResolvedValue(makePR({ github_sync_status: "synced" }));
    render(
      <PRDetail
        projectId="proj-1"
        prNumber={7}
        accessToken="tok"
        currentUserId="user-1"
      />,
    );

    expect(await screen.findByText(/last sync attempt did not finish/i)).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Retry GitHub sync" }));
    await waitFor(() => {
      expect(mockApi.retryGitHubSync).toHaveBeenCalledWith("proj-1", 7, "tok");
    });
  });

  it("lets the PR author safely retry a failed GitHub mirror", async () => {
    setupSuccessfulLoad(makePR({
      github_sync_status: "failed",
      github_sync_message: "GitHub synchronization failed. Retry when the integration is available.",
    }));
    mockApi.retryGitHubSync.mockResolvedValue(makePR({
      github_sync_status: "synced",
      github_pr_url: "https://github.com/org/repo/pull/7",
    }));
    render(
      <PRDetail
        projectId="proj-1"
        prNumber={7}
        accessToken="tok"
        currentUserId="user-1"
      />,
    );

    fireEvent.click(await screen.findByRole("button", { name: "Retry GitHub sync" }));
    await waitFor(() => {
      expect(mockApi.retryGitHubSync).toHaveBeenCalledWith("proj-1", 7, "tok");
    });
    expect(await screen.findByText("GitHub mirror")).toBeDefined();
  });

  it("lets an authorized user retry a failed mirror after the local PR was merged", async () => {
    setupSuccessfulLoad(makePR({
      status: "merged",
      merged_at: "2025-06-05T10:00:00Z",
      github_sync_status: "failed",
    }));
    mockApi.retryGitHubSync.mockResolvedValue(makePR({
      status: "merged",
      github_sync_status: "synced",
      github_pr_url: "https://github.com/org/repo/pull/7",
    }));
    render(
      <PRDetail
        projectId="proj-1"
        prNumber={7}
        accessToken="tok"
        currentUserId="user-1"
      />,
    );

    fireEvent.click(await screen.findByRole("button", { name: "Retry GitHub sync" }));
    await waitFor(() => {
      expect(mockApi.retryGitHubSync).toHaveBeenCalledWith("proj-1", 7, "tok");
    });
  });

  it("marks a pending mirror stale even while the final poll request remains pending", async () => {
    vi.useFakeTimers();
    const now = new Date("2026-08-23T12:00:00Z");
    vi.setSystemTime(now);
    const pending = makePR({
      github_sync_status: "pending",
      github_sync_last_attempted_at: now.toISOString(),
    });
    mockApi.get
      .mockResolvedValueOnce(pending)
      .mockReturnValueOnce(new Promise(() => {}));
    mockApi.listReviews.mockResolvedValue({ items: [], total: 0 });
    mockApi.listComments.mockResolvedValue({ items: [], total: 0 });

    let unmount: (() => void) | undefined;
    try {
      ({ unmount } = render(
        <PRDetail
          projectId="proj-1"
          prNumber={7}
          accessToken="tok"
          currentUserId="user-1"
        />,
      ));

      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });

      await act(async () => {
        await vi.advanceTimersByTimeAsync(5_000);
      });
      expect(mockApi.get).toHaveBeenCalledTimes(2);

      await act(async () => {
        await vi.advanceTimersByTimeAsync(5 * 60 * 1000 - 5_000);
      });

      expect(screen.getByText(/last sync attempt did not finish/i)).toBeDefined();
      expect(screen.getByRole("button", { name: "Retry GitHub sync" })).toBeDefined();
      expect((mockApi.get.mock.calls[1][3] as { signal: AbortSignal }).signal.aborted).toBe(true);
    } finally {
      unmount?.();
      vi.useRealTimers();
    }
  });

  it("does not start another poll at the stale deadline", async () => {
    vi.useFakeTimers();
    const now = new Date("2026-08-23T12:00:00Z");
    vi.setSystemTime(now);
    const pending = makePR({
      github_sync_status: "pending",
      github_sync_last_attempted_at: new Date(now.getTime() - (5 * 60 * 1000 - 10_000)).toISOString(),
    });
    mockApi.get.mockResolvedValue(pending);
    mockApi.listReviews.mockResolvedValue({ items: [], total: 0 });
    mockApi.listComments.mockResolvedValue({ items: [], total: 0 });

    let unmount: (() => void) | undefined;
    try {
      ({ unmount } = render(
        <PRDetail
          projectId="proj-1"
          prNumber={7}
          accessToken="tok"
          currentUserId="user-1"
        />,
      ));

      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });
      expect(mockApi.get).toHaveBeenCalledTimes(1);

      await act(async () => {
        await vi.advanceTimersByTimeAsync(5_000);
      });
      expect(mockApi.get).toHaveBeenCalledTimes(2);
      expect(mockApi.get.mock.calls[1][3]).toMatchObject({ retryOn5xx: false });

      await act(async () => {
        await vi.advanceTimersByTimeAsync(5_000);
      });

      expect(screen.getByText(/last sync attempt did not finish/i)).toBeDefined();
      expect(mockApi.get).toHaveBeenCalledTimes(2);
    } finally {
      unmount?.();
      vi.useRealTimers();
    }
  });

  it("shows failure context but hides retry from a non-author editor", async () => {
    setupSuccessfulLoad(makePR({ github_sync_status: "failed" }));
    render(
      <PRDetail
        projectId="proj-1"
        prNumber={7}
        accessToken="tok"
        currentUserId="user-2"
        userRole="editor"
      />,
    );

    expect(await screen.findByText(/OntoKit pull request is safe/i)).toBeDefined();
    expect(screen.queryByRole("button", { name: "Retry GitHub sync" })).toBeNull();
  });

  // -- file diff expand/collapse --

  it("collapses file diff when header is clicked", async () => {
    setupSuccessfulLoad();
    const diffData: PRDiffResponse = {
      files: [
        {
          path: "ontology.ttl",
          change_type: "modified",
          additions: 1,
          deletions: 0,
          patch: "+new line",
        },
      ],
      total_additions: 1,
      total_deletions: 0,
      files_changed: 1,
    };
    mockApi.getDiff.mockResolvedValue(diffData);

    render(<PRDetail projectId="proj-1" prNumber={7} accessToken="tok" />);
    await waitFor(() => screen.getByText("Files Changed"));

    await act(async () => {
      fireEvent.click(screen.getByText("Files Changed"));
    });

    await waitFor(() => {
      expect(screen.getByText("ontology.ttl")).toBeDefined();
      // Patch is visible (expanded by default)
      expect(screen.getByText("+new line")).toBeDefined();
    });

    // Click the file header to collapse
    await act(async () => {
      fireEvent.click(screen.getByText("ontology.ttl"));
    });

    // Patch should no longer be visible
    expect(screen.queryByText("+new line")).toBeNull();
  });
});
