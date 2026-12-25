import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RevisionHistoryPanel } from "@/components/revision/RevisionHistoryPanel";
import type { RevisionCommit } from "@/lib/api/revisions";

vi.mock("@/lib/context/BranchContext", () => ({ useBranch: () => ({ defaultBranch: "main" }) }));

// Only HTTP is replaced, and each answer waits until the test gives it.
interface Pending { path: string; authorization: string | null; answer: (body: unknown, status?: number) => Promise<void> }
let pending: Pending[];
const root: RevisionCommit = { hash: "abc123000", short_hash: "abc1230", message: "Create ontology", author_name: "Ada", author_email: "ada@example.test", parent_hashes: [], timestamp: "2025-02-01T12:00:00Z" };
const head: RevisionCommit = { ...root, hash: "def456000", short_hash: "def4560", message: "Clarify terminology", parent_hashes: [root.hash] };
const history = (...commits: RevisionCommit[]) => ({ project_id: "p", commits, total: commits.length, refs: {} });
const diff = (line: string) => ({ project_id: "p", from_version: root.hash, to_version: head.hash, files_changed: 1, changes: [{ path: "ontology.ttl", change_type: "M", additions: 1, deletions: 0, patch: `@@ -1 +1 @@\n+${line}` }] });

beforeEach(() => {
  pending = [];
  vi.stubGlobal("fetch", vi.fn((input: string, init?: RequestInit) => new Promise<Response>((resolve) => {
    pending.push({
      path: new URL(input).pathname,
      authorization: new Headers(init?.headers).get("Authorization"),
      answer: (body, status = 200) => act(async () => { resolve(new Response(JSON.stringify(body), { status })); }),
    });
  })));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const panel = (accessToken: string, isOpen = true) => <RevisionHistoryPanel projectId="p" accessToken={accessToken} isOpen={isOpen} onClose={() => {}} />;
const retry = () => screen.getByRole("button", { name: "Try again" });

describe("revision history on a slow or failing server", () => {
  it("says it is loading, says what went wrong, and tries again", async () => {
    render(panel("one"));
    expect(screen.getByRole("status").textContent).toBe("Loading history");
    await pending[0].answer({ detail: "History is unavailable" }, 403);
    expect(screen.getByRole("alert").textContent).toContain("History is unavailable");
    retry().focus();
    fireEvent.click(retry());
    expect(screen.queryByRole("alert")).toBeNull();
    const kept = document.activeElement!;
    expect(kept.contains(screen.getByRole("status"))).toBe(true);
    expect(kept).not.toBe(document.body);
    await pending[1].answer(history(head));
    expect(screen.getByText("Clarify terminology")).toBeDefined();
  });

  it("keeps the list while the session renews, even when that load fails", async () => {
    const view = render(panel("one"));
    await pending[0].answer(history(head));
    view.rerender(panel("two"));
    expect(pending[1].authorization).toBe("Bearer two");
    expect(screen.getByText("Clarify terminology")).toBeDefined();
    await pending[1].answer({ detail: "Too many requests" }, 429);
    expect(screen.getByText("Clarify terminology")).toBeDefined();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("stops showing a history the reader may no longer see", async () => {
    const view = render(panel("one"));
    await pending[0].answer(history(head));
    view.rerender(panel("two"));
    await pending[1].answer({ detail: "No access" }, 403);
    expect(screen.queryByText("Clarify terminology")).toBeNull();
    expect(screen.getByRole("alert").textContent).toContain("No access");
  });

  it.each([[history(root), 200], [{ detail: "Expired" }, 401]])("ignores an answer that a newer one overtook (%#)", async (late, status) => {
    const view = render(panel("one"));
    view.rerender(panel("two"));
    await pending[1].answer(history(head));
    await pending[0].answer(late, status);
    expect(screen.getByText("Clarify terminology")).toBeDefined();
    expect(screen.queryByText("Create ontology")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("loads afresh when opened again, whatever the closed panel's request answers", async () => {
    const view = render(panel("one"));
    view.rerender(panel("one", false));
    view.rerender(panel("one"));
    await pending[0].answer(history(root));
    expect(screen.getByRole("status").textContent).toBe("Loading history");
    await pending[1].answer(history(head));
    expect(screen.getByText("Clarify terminology")).toBeDefined();
    expect(screen.queryByText("Create ontology")).toBeNull();
  });
});

describe("a commit's changes on a slow or failing server", () => {
  async function openCommit() {
    const view = render(panel("one"));
    await pending.shift()!.answer(history(head));
    fireEvent.click(screen.getByText("Clarify terminology"));
    return view;
  }

  it("says it is loading, says what went wrong, and tries again", async () => {
    await openCommit();
    expect(screen.getByRole("status").textContent).toBe("Loading changes");
    await pending[0].answer({ detail: "Diff is unavailable" }, 403);
    expect(screen.getByRole("alert").textContent).toContain("Diff is unavailable");
    retry().focus();
    fireEvent.click(retry());
    await pending[1].answer(diff("Lease"));
    expect(document.activeElement).not.toBe(document.body);
    expect(document.activeElement!.contains(screen.getByText("+Lease"))).toBe(true);
    expect(screen.getByText("+Lease")).toBeDefined();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("ignores a failure that a newer answer overtook", async () => {
    const view = await openCommit();
    view.rerender(panel("two"));
    const [old, renewed] = pending.filter((request) => request.path.endsWith("/diff"));
    expect(renewed.authorization).toBe("Bearer two");
    await renewed.answer(diff("Lease"));
    await old.answer({ detail: "Expired" }, 401);
    expect(screen.getByText("+Lease")).toBeDefined();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
