import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { RevisionCommit } from "@/lib/api/revisions";

const LEGACY = "suggest/abcd1234/xyz";
const ctx = vi.hoisted(() => ({
  currentBranch: "suggest/abcd1234/xyz",
  defaultBranch: "main",
  branches: [{ name: "suggest/abcd1234/xyz", commits_ahead: 1, commits_behind: 0 }],
  isFeatureBranch: true,
  isLoading: false,
}));
vi.mock("@/lib/context/BranchContext", () => ({ useBranch: () => ctx }));
vi.mock("@/lib/api/revisions", () => ({
  revisionsApi: {
    getDiff: vi.fn().mockResolvedValue({ files: [] }),
    getHistory: vi.fn().mockResolvedValue({
      project_id: "p",
      commits: [],
      total: 1,
      refs: { c1: ["suggest/abcd1234/xyz"] },
    }),
  },
}));
vi.mock("@/components/revision/GitGraph", () => ({ GitGraph: () => <div /> }));
vi.mock("@/components/ui/button", () => ({
  Button: ({ children, ...props }: React.ComponentProps<"button">) => <button {...props}>{children}</button>,
}));

import { BranchBadge } from "@/components/revision/BranchBadge";
import { CommitDetailView } from "@/components/revision/CommitDetailView";
import { RefPickers, CreatePullRequest } from "@/components/compare/CompareControls";

afterEach(cleanup);

/** Every string a user or screen reader can reach in the rendered tree. */
function reachable(root: HTMLElement): string {
  const parts = [root.textContent ?? ""];
  for (const el of root.querySelectorAll("[title],[aria-label],option,input")) {
    parts.push(el.getAttribute("title") ?? "", el.getAttribute("aria-label") ?? "");
    if (el.tagName === "OPTION") parts.push(el.textContent ?? "");
    if (el.tagName === "INPUT") parts.push((el as HTMLInputElement).value);
  }
  return parts.join("\n");
}

const commit: RevisionCommit = {
  hash: "m1", short_hash: "m1", message: "Merge", author_name: "A", author_email: "a@example.test",
  timestamp: "2025-07-01T10:00:00Z", parent_hashes: ["x", "y"], is_merge: true, merged_branch: LEGACY,
};

describe("legacy suggestion branches in visible text and accessible names", () => {
  it("BranchBadge", () => {
    const { container } = render(<BranchBadge />);
    expect(reachable(container)).not.toContain(LEGACY);
    expect(screen.getByText(/^Suggestion branch [a-z0-9]{1,8}$/)).toBeDefined();
  });

  it("CommitDetailView merged-from line", () => {
    const { container } = render(
      <CommitDetailView commit={commit} projectId="p" onBack={() => {}} commits={[commit]} />,
    );
    expect(reachable(container)).not.toContain(LEGACY);
    expect(container.textContent).toMatch(/Merged from Suggestion branch [a-z0-9]{1,8}/);
  });

  it("RevisionHistoryPanel ref badges", async () => {
    const { RevisionHistoryPanel } = await import("@/components/revision/RevisionHistoryPanel");
    const { revisionsApi } = await import("@/lib/api/revisions");
    vi.mocked(revisionsApi.getHistory).mockResolvedValue({
      project_id: "p",
      total: 1,
      commits: [{ ...commit, is_merge: false, merged_branch: undefined, hash: "c1", short_hash: "c1" }],
      refs: { c1: [LEGACY] },
    } as never);
    const { container } = render(<RevisionHistoryPanel projectId="p" isOpen onClose={() => {}} />);
    await screen.findByText(/Suggestion branch/);
    expect(reachable(container)).not.toContain(LEGACY);
  });

  it("Compare ref pickers and the default pull request title", () => {
    const { container } = render(
      <>
        <RefPickers refs={["main", LEGACY]} base="main" head={LEGACY} onChange={() => {}} />
        <CreatePullRequest
          projectId="p" accepted={1} head={LEGACY} busy={false} result={undefined}
          existing={undefined} error={undefined} onCreate={() => {}}
        />
      </>,
    );
    fireEvent.click(screen.getByRole("button", { name: /Create pull request/ }));
    expect(reachable(container)).not.toContain(LEGACY);
    expect((screen.getByLabelText("Pull request title") as HTMLInputElement).value).toMatch(/^Apply reviewed changes from Suggestion branch [a-z0-9]{1,8}$/);
  });
});
