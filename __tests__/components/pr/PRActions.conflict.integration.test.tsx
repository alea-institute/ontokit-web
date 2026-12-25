import { afterEach, describe, expect, it, vi } from "vitest";
import { useState } from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { PRActions } from "@/components/pr/PRActions";
import type { PullRequest } from "@/lib/api/pullRequests";

const base: PullRequest = {
  id: "pr", project_id: "project", pr_number: 7, title: "Add leases",
  source_branch: "feature/leases", target_branch: "main", status: "open", author_id: "author",
  github_sync_status: "not_configured", created_at: "2026-09-01T12:00:00Z",
  review_count: 0, approval_count: 0, comment_count: 0, commits_ahead: 1, can_merge: true,
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

/** The page around PRActions keeps the pull request it is handed, as PRDetail does. */
function Page({ initial }: { initial: PullRequest }) {
  const [pr, setPR] = useState(initial);
  return <PRActions projectId="project" pr={pr} accessToken="token" userRole="owner" onUpdate={setPR} />;
}
function mount(initial: PullRequest, action: "merge" | "reopen", answers: Response[], current: () => Response) {
  const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const { pathname } = new URL(String(input));
    if (init?.method === "POST" && pathname.endsWith(`/pull-requests/7/${action}`)) return answers.shift()!;
    if (init?.method === "GET" && pathname.endsWith("/pull-requests/7")) return current();
    if (init?.method === "GET" && pathname.endsWith("/branches")) return json({ items: [{ name: "main" }] });
    throw new Error(`Unexpected request: ${init?.method} ${pathname}`);
  });
  vi.stubGlobal("fetch", fetcher);
  render(<Page initial={initial} />);
  return fetcher;
}
async function confirm(button: string) {
  fireEvent.click(screen.getByRole("button", { name: button }));
  fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: button }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
}
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("a merge the server refuses as a conflict", () => {
  const conflict = () => json({ detail: "Both branches changed ontology.ttl" }, 409);

  it("closes the dialog, says why, and links to the two places that settle it", async () => {
    mount(base, "merge", [conflict()], () => json(base));
    await confirm("Merge");
    const notice = await screen.findByRole("alert");
    expect(notice.textContent).toContain("This pull request was not merged.");
    expect(notice.textContent).toContain("Both branches changed ontology.ttl");
    expect(within(notice).getByRole("link", { name: "Compare branches" }).getAttribute("href"))
      .toBe("/projects/project/compare?base=main&head=feature%2Fleases");
    expect(within(notice).getByRole("link", { name: "Edit source branch" }).getAttribute("href"))
      .toBe("/projects/project/editor?branch=feature%2Fleases");
    expect(screen.getByRole("button", { name: "Merge" }).hasAttribute("disabled")).toBe(false);
  });

  it("treats an unsuccessful 200 answer the same way", async () => {
    mount(base, "merge", [json({ success: false, message: "Merge conflict in ontology.ttl" })], () => json(base));
    await confirm("Merge");
    expect((await screen.findByRole("alert")).textContent).toContain("Merge conflict in ontology.ttl");
  });

  it("drops the notice when a second attempt succeeds", async () => {
    let current = base;
    mount(base, "merge", [conflict(), json({ success: true, message: "Merged" })], () => json(current));
    await confirm("Merge");
    await screen.findByRole("alert");
    current = { ...base, status: "merged", can_merge: false };
    await confirm("Merge");
    expect(await screen.findByRole("link", { name: "Continue to Editor" })).toBeDefined();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it.each([
    { status: "merged" as const, text: "This pull request was already merged." },
    { status: "closed" as const, text: "This pull request was closed before it could merge." },
  ])("shows the pull request as $status when someone else decided it first", async ({ status, text }) => {
    mount(base, "merge", [conflict()], () => json({ ...base, status, can_merge: false }));
    await confirm("Merge");
    expect((await screen.findByRole("alert")).textContent).toContain(text);
    expect(screen.queryByRole("button", { name: "Merge" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Compare branches" })).toBeNull();
  });

  it("still says what happened when the refresh fails too", async () => {
    mount(base, "merge", [conflict()], () => json({ detail: "Unavailable" }, 403));
    await confirm("Merge");
    expect((await screen.findByRole("alert")).textContent).toContain("Both branches changed ontology.ttl");
  });

  it("keeps any other refusal in the dialog", async () => {
    mount(base, "merge", [json({ detail: "Approval required" }, 403)], () => json(base));
    fireEvent.click(screen.getByRole("button", { name: "Merge" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Merge" }));
    expect(await within(dialog).findByText("Approval required")).toBeDefined();
  });
});

describe("a reopen the server refuses as a conflict", () => {
  const closed: PullRequest = { ...base, status: "closed", can_merge: false };

  it("says why and links to the open pull requests and the branch", async () => {
    mount(closed, "reopen", [json({ detail: "Pull request #9 already covers this branch" }, 409)], () => json(closed));
    await confirm("Reopen");
    const notice = await screen.findByRole("alert");
    expect(notice.textContent).toContain("This pull request was not reopened.");
    expect(notice.textContent).toContain("Pull request #9 already covers this branch");
    expect(within(notice).getByRole("link", { name: "See pull requests" }).getAttribute("href")).toBe("/projects/project/pull-requests");
    expect(within(notice).getByRole("link", { name: "Edit source branch" })).toBeDefined();
    expect(screen.getByRole("button", { name: "Reopen" })).toBeDefined();
  });

  it("shows the pull request as open when someone else reopened it", async () => {
    mount(closed, "reopen", [json({ detail: "Pull request is not closed" }, 409)], () => json(base));
    await confirm("Reopen");
    expect((await screen.findByRole("alert")).textContent).toContain("This pull request is already open.");
    expect(screen.getByRole("button", { name: "Merge" })).toBeDefined();
  });
});
