import { describe, expect, it, vi, beforeEach } from "vitest";
import { act, fireEvent, render, screen, within, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

// ---- BranchContext mock ----
const mockSwitchBranch = vi.fn().mockResolvedValue(undefined);
const mockCreateBranch = vi.fn().mockResolvedValue({ name: "feature/new", is_default: false });
const mockDeleteBranch = vi.fn().mockResolvedValue(undefined);

let mockBranchState = {
  branches: [
    {
      name: "main",
      is_current: true,
      is_default: true,
      commit_hash: "abc1234567890",
      commit_message: "init",
      commit_date: new Date().toISOString(),
      commits_ahead: 0,
      commits_behind: 0,
      remote_commits_ahead: null,
      remote_commits_behind: null,
      can_delete: false,
      has_open_pr: false,
      has_delete_permission: false,
    },
    {
      name: "feature/test",
      is_current: false,
      is_default: false,
      commit_hash: "def4567890123",
      commit_message: "feat",
      commit_date: new Date().toISOString(),
      commits_ahead: 2,
      commits_behind: 0,
      remote_commits_ahead: null,
      remote_commits_behind: null,
      can_delete: true,
      has_open_pr: false,
      has_delete_permission: true,
    },
  ],
  currentBranch: "main",
  defaultBranch: "main",
  isLoading: false,
  isFeatureBranch: false,
  switchBranch: mockSwitchBranch,
  createBranch: mockCreateBranch,
  deleteBranch: mockDeleteBranch,
  hasGitHubRemote: false,
  lastSyncAt: null as string | null,
  syncStatus: null as string | null,
  error: null,
  pendingChanges: false,
  refreshBranches: vi.fn(),
  setPendingChanges: vi.fn(),
};

vi.mock("@/lib/context/BranchContext", () => ({
  useBranch: () => mockBranchState,
}));

import { BranchSelector } from "@/components/revision/BranchSelector";

beforeEach(() => {
  mockSwitchBranch.mockClear().mockResolvedValue(undefined);
  mockCreateBranch.mockClear().mockResolvedValue({ name: "feature/new", is_default: false });
  mockDeleteBranch.mockClear().mockResolvedValue(undefined);

  mockBranchState = {
    ...mockBranchState,
    branches: [
      {
        name: "main",
        is_current: true,
        is_default: true,
        commit_hash: "abc1234567890",
        commit_message: "init",
        commit_date: new Date().toISOString(),
        commits_ahead: 0,
        commits_behind: 0,
        remote_commits_ahead: null,
        remote_commits_behind: null,
        can_delete: false,
        has_open_pr: false,
        has_delete_permission: false,
      },
      {
        name: "feature/test",
        is_current: false,
        is_default: false,
        commit_hash: "def4567890123",
        commit_message: "feat",
        commit_date: new Date().toISOString(),
        commits_ahead: 2,
        commits_behind: 0,
        remote_commits_ahead: null,
        remote_commits_behind: null,
        can_delete: true,
        has_open_pr: false,
        has_delete_permission: true,
      },
    ],
    currentBranch: "main",
    defaultBranch: "main",
    isLoading: false,
    isFeatureBranch: false,
    hasGitHubRemote: false,
    lastSyncAt: null,
    syncStatus: null,
  };
});

describe("BranchSelector", () => {
  it("renders the current branch name", () => {
    render(<BranchSelector />);
    expect(screen.getByText("main")).toBeDefined();
  });

  it("renders the abbreviated commit hash", () => {
    render(<BranchSelector />);
    expect(screen.getByText("abc1234")).toBeDefined();
  });

  it("does not show dropdown initially", () => {
    render(<BranchSelector />);
    // The branch list items are not visible before opening
    expect(screen.queryByRole("option")).toBeNull();
  });

  it("opens dropdown on button click", async () => {
    const user = userEvent.setup();
    render(<BranchSelector />);

    const trigger = screen.getByRole("button");
    await user.click(trigger);

    // Branch list should now be visible
    const options = screen.getAllByRole("option");
    expect(options.length).toBe(2);
  });

  it("shows branch names in dropdown", async () => {
    const user = userEvent.setup();
    render(<BranchSelector />);

    await user.click(screen.getByRole("button"));

    expect(screen.getByText("feature/test")).toBeDefined();
  });

  it("shows 'default' badge on default branch", async () => {
    const user = userEvent.setup();
    render(<BranchSelector />);
    await user.click(screen.getByRole("button"));

    expect(screen.getByText("default")).toBeDefined();
  });

  it("marks current branch as selected", async () => {
    const user = userEvent.setup();
    render(<BranchSelector />);
    await user.click(screen.getByRole("button"));

    const mainOption = screen.getAllByRole("option").find(
      (o) => o.getAttribute("aria-selected") === "true"
    );
    expect(mainOption).toBeDefined();
    expect(within(mainOption!).getByText("main")).toBeDefined();
  });

  it("calls switchBranch when selecting a different branch", async () => {
    const user = userEvent.setup();
    render(<BranchSelector />);
    await user.click(screen.getByRole("button"));

    const featureOption = screen.getAllByRole("option").find(
      (o) => within(o).queryByText("feature/test") !== null
    );
    await user.click(featureOption!);

    expect(mockSwitchBranch).toHaveBeenCalledWith("feature/test");
  });

  it("does not call switchBranch when clicking the current branch", async () => {
    const user = userEvent.setup();
    render(<BranchSelector />);
    await user.click(screen.getByRole("button"));

    const mainOption = screen.getAllByRole("option").find(
      (o) => o.getAttribute("aria-selected") === "true"
    );
    await user.click(mainOption!);

    expect(mockSwitchBranch).not.toHaveBeenCalled();
  });

  it("closes dropdown after selecting a branch", async () => {
    const user = userEvent.setup();
    render(<BranchSelector />);
    await user.click(screen.getByRole("button"));

    const featureOption = screen.getAllByRole("option").find(
      (o) => within(o).queryByText("feature/test") !== null
    );
    await user.click(featureOption!);

    // Dropdown should be closed after the async switchBranch resolves
    await waitFor(() => {
      expect(screen.queryByRole("option")).toBeNull();
    });
  });

  it("shows 'Create new branch' button when canCreateBranch is true", async () => {
    const user = userEvent.setup();
    render(<BranchSelector canCreateBranch />);
    await user.click(screen.getByRole("button"));

    expect(screen.getByText("Create new branch")).toBeDefined();
  });

  it("hides 'Create new branch' when canCreateBranch is false", async () => {
    const user = userEvent.setup();
    render(<BranchSelector canCreateBranch={false} />);
    await user.click(screen.getByRole("button"));

    expect(screen.queryByText("Create new branch")).toBeNull();
  });

  it("does not open dropdown when readOnly", async () => {
    const user = userEvent.setup();
    render(<BranchSelector readOnly />);

    const trigger = screen.getByRole("button");
    await user.click(trigger);

    expect(screen.queryByRole("option")).toBeNull();
  });

  it("disables trigger button when readOnly", () => {
    render(<BranchSelector readOnly />);
    const trigger = screen.getByRole("button");
    expect(trigger.hasAttribute("disabled")).toBe(true);
  });

  it("does not show chevron when readOnly", () => {
    render(<BranchSelector readOnly />);
    // ChevronDown is only rendered when !readOnly
    // The non-readOnly version has 3 SVGs (GitBranch + ChevronDown), readOnly has 1 (GitBranch only)
    const button = screen.getByRole("button");
    const svgs = button.querySelectorAll("svg");
    // GitBranch icon only (no ChevronDown)
    expect(svgs.length).toBe(1);
  });

  it("shows create branch input when clicking 'Create new branch'", async () => {
    const user = userEvent.setup();
    render(<BranchSelector canCreateBranch />);
    await user.click(screen.getByRole("button"));
    await user.click(screen.getByText("Create new branch"));

    expect(screen.getByPlaceholderText("feature/my-changes")).toBeDefined();
  });

  it("calls createBranch with the typed name", async () => {
    const user = userEvent.setup();
    render(<BranchSelector canCreateBranch />);
    await user.click(screen.getByRole("button"));
    await user.click(screen.getByText("Create new branch"));

    const input = screen.getByPlaceholderText("feature/my-changes");
    await user.type(input, "feature/new-branch");
    await user.click(screen.getByText("Create"));

    expect(mockCreateBranch).toHaveBeenCalledWith("feature/new-branch");
  });

  it("does not call createBranch with empty name", async () => {
    const user = userEvent.setup();
    render(<BranchSelector canCreateBranch />);
    await user.click(screen.getByRole("button"));
    await user.click(screen.getByText("Create new branch"));

    await user.click(screen.getByText("Create"));

    expect(mockCreateBranch).not.toHaveBeenCalled();
  });

  it("hides create form when Cancel is clicked", async () => {
    const user = userEvent.setup();
    render(<BranchSelector canCreateBranch />);
    await user.click(screen.getByRole("button"));
    await user.click(screen.getByText("Create new branch"));

    expect(screen.getByPlaceholderText("feature/my-changes")).toBeDefined();

    await user.click(screen.getByText("Cancel"));

    expect(screen.queryByPlaceholderText("feature/my-changes")).toBeNull();
  });

  it("creates branch on Enter key", async () => {
    const user = userEvent.setup();
    render(<BranchSelector canCreateBranch />);
    await user.click(screen.getByRole("button"));
    await user.click(screen.getByText("Create new branch"));

    const input = screen.getByPlaceholderText("feature/my-changes");
    await user.type(input, "feature/enter-branch{Enter}");

    expect(mockCreateBranch).toHaveBeenCalledWith("feature/enter-branch");
  });

  it("creates the branch once when Enter and Create both land before it answers", async () => {
    let finish!: (branch: { name: string; is_default: boolean }) => void;
    mockCreateBranch.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    const user = userEvent.setup();
    render(<BranchSelector canCreateBranch />);
    await user.click(screen.getByRole("button"));
    await user.click(screen.getByText("Create new branch"));

    await user.type(screen.getByPlaceholderText("feature/my-changes"), "feature/x{Enter}{Enter}");
    fireEvent.click(screen.getByText("Create"));
    expect(mockCreateBranch).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Create").closest("button")?.disabled).toBe(true);

    await act(async () => { finish({ name: "feature/x", is_default: false }); });
    expect(mockCreateBranch).toHaveBeenCalledTimes(1);
  });

  it("lets the user try again after a failed create", async () => {
    mockCreateBranch.mockRejectedValueOnce(new Error("Branch already exists"));
    const user = userEvent.setup();
    render(<BranchSelector canCreateBranch />);
    await user.click(screen.getByRole("button"));
    await user.click(screen.getByText("Create new branch"));

    await user.type(screen.getByPlaceholderText("feature/my-changes"), "feature/x{Enter}");
    expect(await screen.findByText("Branch already exists")).toBeDefined();
    expect(screen.getByText("Create").closest("button")?.disabled).toBe(false);

    await user.click(screen.getByText("Create"));
    expect(mockCreateBranch).toHaveBeenCalledTimes(2);
  });

  it("cancels create on Escape key", async () => {
    const user = userEvent.setup();
    render(<BranchSelector canCreateBranch />);
    await user.click(screen.getByRole("button"));
    await user.click(screen.getByText("Create new branch"));

    const input = screen.getByPlaceholderText("feature/my-changes");
    await user.type(input, "test");
    await user.keyboard("{Escape}");

    expect(screen.queryByPlaceholderText("feature/my-changes")).toBeNull();
  });

  it("shows delete button for non-default, non-current branch with permission", async () => {
    const user = userEvent.setup();
    render(<BranchSelector />);
    await user.click(screen.getByRole("button"));

    // feature/test should have a delete button (has_delete_permission=true, can_delete=true)
    const featureOption = screen.getAllByRole("option").find(
      (o) => within(o).queryByText("feature/test") !== null
    );
    const deleteBtn = featureOption!.querySelector("button");
    expect(deleteBtn).not.toBeNull();
  });

  it("shows loading state when isLoading is true", () => {
    mockBranchState = { ...mockBranchState, isLoading: true };
    render(<BranchSelector />);

    const trigger = screen.getByRole("button");
    expect(trigger.hasAttribute("disabled")).toBe(true);
  });

  it("displays commits ahead count", () => {
    // feature/test has commits_ahead: 2 but it's not currentBranch
    // Set currentBranch to feature/test to see commits_ahead on trigger
    mockBranchState = {
      ...mockBranchState,
      currentBranch: "feature/test",
      isFeatureBranch: true,
    };
    render(<BranchSelector />);

    expect(screen.getByText("+2")).toBeDefined();
  });

  it("shows GitHub sync status when hasGitHubRemote is true", async () => {
    mockBranchState = {
      ...mockBranchState,
      hasGitHubRemote: true,
      lastSyncAt: new Date().toISOString(),
      syncStatus: "synced",
    };
    const user = userEvent.setup();
    render(<BranchSelector />);
    await user.click(screen.getByRole("button"));

    expect(screen.getByText(/Last synced/)).toBeDefined();
  });

  it("shows 'Syncing...' when syncStatus is syncing", async () => {
    mockBranchState = {
      ...mockBranchState,
      hasGitHubRemote: true,
      syncStatus: "syncing",
    };
    const user = userEvent.setup();
    render(<BranchSelector />);
    await user.click(screen.getByRole("button"));

    expect(screen.getByText("Syncing...")).toBeDefined();
  });

  it("shows 'Sync error' when syncStatus is error", async () => {
    mockBranchState = {
      ...mockBranchState,
      hasGitHubRemote: true,
      syncStatus: "error",
    };
    const user = userEvent.setup();
    render(<BranchSelector />);
    await user.click(screen.getByRole("button"));

    expect(screen.getByText("Sync error")).toBeDefined();
  });

  it("shows 'Sync conflict' when syncStatus is conflict", async () => {
    mockBranchState = {
      ...mockBranchState,
      hasGitHubRemote: true,
      syncStatus: "conflict",
    };
    const user = userEvent.setup();
    render(<BranchSelector />);
    await user.click(screen.getByRole("button"));

    expect(screen.getByText("Sync conflict")).toBeDefined();
  });

  it("shows 'GitHub connected' when no lastSyncAt", async () => {
    mockBranchState = {
      ...mockBranchState,
      hasGitHubRemote: true,
      syncStatus: null,
      lastSyncAt: null,
    };
    const user = userEvent.setup();
    render(<BranchSelector />);
    await user.click(screen.getByRole("button"));

    expect(screen.getByText("GitHub connected")).toBeDefined();
  });

  it("calls onBranchChange callback when switching branches", async () => {
    const onBranchChange = vi.fn();
    const user = userEvent.setup();
    render(<BranchSelector onBranchChange={onBranchChange} />);
    await user.click(screen.getByRole("button"));

    const featureOption = screen.getAllByRole("option").find(
      (o) => within(o).queryByText("feature/test") !== null
    );
    await user.click(featureOption!);

    await waitFor(() => {
      expect(onBranchChange).toHaveBeenCalledWith("feature/test");
    });
  });

  it("shows error message when switchBranch fails", async () => {
    mockSwitchBranch.mockRejectedValueOnce(new Error("Network error"));
    const user = userEvent.setup();
    render(<BranchSelector />);
    await user.click(screen.getByRole("button"));

    const featureOption = screen.getAllByRole("option").find(
      (o) => within(o).queryByText("feature/test") !== null
    );
    await user.click(featureOption!);

    await waitFor(() => {
      expect(screen.getByText("Network error")).toBeDefined();
    });
  });

  it("shows 'No branches found' when branch list is empty", async () => {
    mockBranchState = { ...mockBranchState, branches: [] };
    const user = userEvent.setup();
    render(<BranchSelector />);
    await user.click(screen.getByRole("button"));

    expect(screen.getByText("No branches found")).toBeDefined();
  });
});

describe("formatSyncTime", () => {
  // We test formatSyncTime indirectly through the component since it's not exported
  it("shows 'just now' for recent sync", async () => {
    mockBranchState = {
      ...mockBranchState,
      hasGitHubRemote: true,
      syncStatus: null,
      lastSyncAt: new Date().toISOString(),
    };
    const user = userEvent.setup();
    render(<BranchSelector />);
    await user.click(screen.getByRole("button"));

    expect(screen.getByText("Last synced just now")).toBeDefined();
  });

  it("shows minutes ago for sync within the hour", async () => {
    const fiveMinAgo = new Date(Date.now() - 5 * 60_000).toISOString();
    mockBranchState = {
      ...mockBranchState,
      hasGitHubRemote: true,
      syncStatus: null,
      lastSyncAt: fiveMinAgo,
    };
    const user = userEvent.setup();
    render(<BranchSelector />);
    await user.click(screen.getByRole("button"));

    expect(screen.getByText("Last synced 5 min ago")).toBeDefined();
  });

  it("shows hours ago for sync within the day", async () => {
    const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60_000).toISOString();
    mockBranchState = {
      ...mockBranchState,
      hasGitHubRemote: true,
      syncStatus: null,
      lastSyncAt: twoHoursAgo,
    };
    const user = userEvent.setup();
    render(<BranchSelector />);
    await user.click(screen.getByRole("button"));

    expect(screen.getByText("Last synced 2h ago")).toBeDefined();
  });

  it("shows days ago for older syncs", async () => {
    const threeDaysAgo = new Date(Date.now() - 3 * 24 * 60 * 60_000).toISOString();
    mockBranchState = {
      ...mockBranchState,
      hasGitHubRemote: true,
      syncStatus: null,
      lastSyncAt: threeDaysAgo,
    };
    const user = userEvent.setup();
    render(<BranchSelector />);
    await user.click(screen.getByRole("button"));

    expect(screen.getByText("Last synced 3d ago")).toBeDefined();
  });

  describe("a requested branch the list never names", () => {
    beforeEach(() => { vi.mocked(mockBranchState.refreshBranches).mockClear(); });

    it("refreshes the loaded list once, then reports Branch not found instead of waiting forever", async () => {
      render(<BranchSelector lockedReason="Exit review to switch branches" requestedBranch="ai-draft/missing" />);
      const alert = await screen.findByRole("alert");
      expect(alert.textContent).toBe("Branch not found: ai-draft/missing");
      expect(mockBranchState.refreshBranches).toHaveBeenCalledTimes(1);
      expect(mockSwitchBranch).not.toHaveBeenCalled();
    });

    it("waits while the list is still loading", async () => {
      mockBranchState = { ...mockBranchState, isLoading: true };
      render(<BranchSelector requestedBranch="ai-draft/missing" />);
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(screen.queryByRole("alert")).toBeNull();
      expect(mockBranchState.refreshBranches).not.toHaveBeenCalled();
    });

    it("follows the branch when the refresh brings it in", async () => {
      const { rerender } = render(<BranchSelector requestedBranch="ai-draft/new" />);
      mockBranchState = { ...mockBranchState, branches: [...mockBranchState.branches, { ...mockBranchState.branches[1], name: "ai-draft/new" }] };
      rerender(<BranchSelector requestedBranch="ai-draft/new" />);
      await waitFor(() => expect(mockSwitchBranch).toHaveBeenCalledWith("ai-draft/new", { persist: false }));
      expect(screen.queryByRole("alert")).toBeNull();
    });
  });

  describe("locked during review", () => {
    it("stays focusable, names the reason, and opens no menu", async () => {
      const user = userEvent.setup();
      render(<BranchSelector canCreateBranch lockedReason="Exit review to switch branches" />);
      const trigger = screen.getByRole("button", { name: /main/ });
      expect(trigger.getAttribute("aria-disabled")).toBe("true");
      expect(trigger.hasAttribute("disabled")).toBe(false);
      expect(trigger.getAttribute("title")).toBe("Exit review to switch branches");
      expect(document.getElementById(trigger.getAttribute("aria-describedby")!)?.textContent).toBe("Exit review to switch branches");
      await user.click(trigger);
      expect(screen.queryByText("feature/test")).toBeNull();
      expect(mockSwitchBranch).not.toHaveBeenCalled();
    });

    it("closes a menu that was open when the lock arrived, and opens again once it lifts", async () => {
      const user = userEvent.setup();
      const { rerender } = render(<BranchSelector canCreateBranch />);
      await user.click(screen.getByRole("button", { name: /main/ }));
      expect(screen.getByText("feature/test")).toBeTruthy();
      rerender(<BranchSelector canCreateBranch lockedReason="Exit review to switch branches" />);
      expect(screen.queryByText("feature/test")).toBeNull();
      rerender(<BranchSelector canCreateBranch />);
      expect(screen.getByRole("button", { name: /main/ }).hasAttribute("aria-disabled")).toBe(false);
    });

    it("still follows the branch review asks for, without saving it as the member's preference", async () => {
      render(<BranchSelector lockedReason="Exit review to switch branches" requestedBranch="feature/test" />);
      await waitFor(() => expect(mockSwitchBranch).toHaveBeenCalledWith("feature/test", { persist: false }));
    });
  });

  describe("by keyboard", () => {
    const trigger = () => screen.getByRole("button", { name: /^main/ });

    it.each(["{Enter}", " "])("asks before deleting when %s lands on the delete button, and switches nothing", async (key) => {
      const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
      const user = userEvent.setup();
      render(<BranchSelector />);
      await user.click(trigger());
      screen.getByRole("button", { name: "Delete branch feature/test" }).focus();
      await user.keyboard(key);
      expect(confirm).toHaveBeenCalledOnce();
      await waitFor(() => expect(mockDeleteBranch).toHaveBeenCalledExactlyOnceWith("feature/test"));
      expect(mockSwitchBranch).not.toHaveBeenCalled();
      confirm.mockRestore();
    });

    it("keeps focus in the menu after a delete removes the row that held it", async () => {
      const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
      const { branches } = mockBranchState;
      const user = userEvent.setup();
      const { rerender } = render(<BranchSelector />);
      mockDeleteBranch.mockImplementationOnce(async () => {
        mockBranchState = { ...mockBranchState, branches: branches.filter(({ name }) => name !== "feature/test") };
        rerender(<BranchSelector />);
      });
      try {
        await user.click(trigger());
        screen.getByRole("button", { name: "Delete branch feature/test" }).focus();
        await user.keyboard("{Enter}");
        await waitFor(() => expect(screen.queryByRole("option", { name: /feature\/test/ })).toBeNull());
        await waitFor(() => expect(screen.getByRole("listbox").contains(document.activeElement)).toBe(true));
        // Escape still reaches the menu.
        await user.keyboard("{Escape}");
        expect(screen.queryByRole("listbox")).toBeNull();
        expect(document.activeElement).toBe(trigger());
      } finally {
        mockBranchState = { ...mockBranchState, branches };
        confirm.mockRestore();
      }
    });

    it("Escape on the new-branch box's own buttons closes only the box", async () => {
      const user = userEvent.setup();
      render(<BranchSelector canCreateBranch />);
      await user.click(trigger());
      await user.click(screen.getByRole("button", { name: "Create new branch" }));
      screen.getByRole("button", { name: "Cancel" }).focus();
      await user.keyboard("{Escape}");
      expect(screen.queryByRole("textbox", { name: "New branch name" })).toBeNull();
      expect(document.activeElement).toBe(screen.getByRole("button", { name: "Create new branch" }));
    });

    it("says whether the menu is open, and Escape closes it and returns to the trigger", async () => {
      const user = userEvent.setup();
      render(<BranchSelector canCreateBranch />);
      expect(trigger().getAttribute("aria-expanded")).toBe("false");
      await user.click(trigger());
      expect(trigger().getAttribute("aria-expanded")).toBe("true");
      await user.tab();
      await user.keyboard("{Escape}");
      expect(screen.queryByRole("listbox")).toBeNull();
      expect(document.activeElement).toBe(trigger());
    });

    it("ArrowDown on the trigger opens the menu on the current branch", async () => {
      const user = userEvent.setup();
      mockBranchState = { ...mockBranchState, currentBranch: "feature/test" };
      render(<BranchSelector canCreateBranch />);
      screen.getByRole("button", { name: /feature\/test/ }).focus();
      await user.keyboard("{ArrowDown}");
      expect(document.activeElement).toBe(screen.getByRole("option", { name: /feature\/test/ }));
      expect(mockSwitchBranch).not.toHaveBeenCalled();
    });

    it("arrow keys, Home, and End move through the menu and stop at its ends", async () => {
      const user = userEvent.setup();
      render(<BranchSelector canCreateBranch />);
      const trigger = screen.getByRole("button", { name: /main/ });
      trigger.focus();
      await user.keyboard("{Enter}");
      expect(document.activeElement).toBe(trigger);
      await user.keyboard("{ArrowDown}");
      const create = screen.getByRole("button", { name: "Create new branch" });
      const [main, feature] = screen.getAllByRole("option");
      expect(document.activeElement).toBe(main);
      for (const [key, item] of [["ArrowDown", feature], ["ArrowDown", feature], ["ArrowUp", main], ["ArrowUp", create], ["ArrowUp", create], ["End", feature], ["Home", create]] as const) {
        await user.keyboard(`{${key}}`);
        expect(document.activeElement).toBe(item);
      }
      await user.keyboard("{End}{Enter}");
      expect(mockSwitchBranch).toHaveBeenCalledExactlyOnceWith("feature/test");
      await waitFor(() => expect(document.activeElement).toBe(trigger));
    });

    it("arrow keys leave a row's delete button for the next row, and stay with the text in the new-branch box", async () => {
      const user = userEvent.setup();
      render(<BranchSelector canCreateBranch />);
      await user.click(screen.getByRole("button", { name: /main/ }));
      screen.getByRole("button", { name: "Delete branch feature/test" }).focus();
      await user.keyboard("{ArrowUp}");
      expect(document.activeElement).toBe(screen.getAllByRole("option")[0]);
      await user.click(screen.getByRole("button", { name: "Create new branch" }));
      const box = screen.getByRole("textbox", { name: "New branch name" });
      await user.type(box, "draft{ArrowDown}{Home}");
      expect(document.activeElement).toBe(box);
    });

    it("Escape in the new-branch box leaves the menu open, on the button that opened the box", async () => {
      const user = userEvent.setup();
      render(<BranchSelector canCreateBranch />);
      await user.click(trigger());
      await user.click(screen.getByRole("button", { name: "Create new branch" }));
      await user.type(screen.getByRole("textbox", { name: "New branch name" }), "draft{Escape}");
      expect(document.activeElement).toBe(screen.getByRole("button", { name: "Create new branch" }));
      expect(screen.getByRole("listbox", { name: "Branches" })).toBeDefined();
    });

    it.each(["switch", "create"])("leaves focus where the person is typing when a slow %s finishes", async (kind) => {
      let finish = () => {};
      const slow = () => new Promise<never>((resolve) => { finish = () => resolve({ name: "feature/new" } as never); });
      const user = userEvent.setup();
      render(<><BranchSelector canCreateBranch /><input aria-label="Definition" /></>);
      await user.click(trigger());
      if (kind === "switch") {
        mockSwitchBranch.mockImplementationOnce(slow);
        await user.click(screen.getByRole("option", { name: /feature\/test/ }));
      } else {
        mockCreateBranch.mockImplementationOnce(slow);
        await user.click(screen.getByRole("button", { name: "Create new branch" }));
        await user.keyboard("feature/new{Enter}");
      }
      const field = screen.getByRole("textbox", { name: "Definition" });
      field.focus();
      await user.keyboard("A le");
      await act(async () => { finish(); });
      expect(screen.queryByRole("listbox")).toBeNull();
      expect(document.activeElement).toBe(field);
      await user.keyboard("ase");
      expect((field as HTMLInputElement).value).toBe("A lease");
    });

    it("returns to the trigger when closing the menu left focus on nothing", async () => {
      let finish = () => {};
      mockSwitchBranch.mockImplementationOnce(() => new Promise<void>((resolve) => { finish = resolve; }));
      const user = userEvent.setup();
      render(<BranchSelector />);
      await user.click(trigger());
      await user.click(screen.getByRole("option", { name: /feature\/test/ }));
      (document.activeElement as HTMLElement).blur();
      expect(document.activeElement).toBe(document.body);
      await act(async () => { finish(); });
      expect(document.activeElement).toBe(trigger());
    });

    it("returns to the trigger after a switch and announces a failed one", async () => {
      mockSwitchBranch.mockRejectedValueOnce(new Error("Branch is busy"));
      const user = userEvent.setup();
      render(<BranchSelector />);
      await user.click(trigger());
      screen.getByRole("option", { name: /feature\/test/ }).focus();
      await user.keyboard("{Enter}");
      expect((await screen.findByRole("alert")).textContent).toBe("Branch is busy");
      await user.keyboard("{Enter}");
      await waitFor(() => expect(document.activeElement).toBe(trigger()));
    });
  });
});

describe("BranchSelector on a phone", () => {
  it("moves the menu back on screen when it runs past the left edge", async () => {
    const rect = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({ left: -40, right: 216 } as DOMRect);
    render(<BranchSelector />);
    await userEvent.click(screen.getByRole("button"));
    expect(screen.getByRole("listbox", { name: "Branches" }).parentElement!.style.translate).toBe("48px");
    rect.mockRestore();
  });
});
