import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import userEvent from "@testing-library/user-event";
import SuggestionReviewPage from "@/app/projects/[id]/suggestions/review/page";
import type { SuggestionSessionSummary } from "@/lib/api/suggestions";
import { NOTIFICATIONS_CHANGED_EVENT } from "@/lib/hooks/useNotifications";
import { ToastProvider } from "@/lib/context/ToastContext";
import { ToastContainer } from "@/components/ui/toast-container";

const auth = vi.hoisted(() => ({ token: "review-token" as string | undefined, userId: "reviewer-one" }));
vi.mock("next-auth/react", () => ({ useSession: () => ({ data: auth.token ? { accessToken: auth.token, user: { id: auth.userId } } : null, status: "authenticated" }) }));
vi.mock("next/navigation", () => ({ useParams: () => ({ id: "project-review" }), useSearchParams: () => new URLSearchParams() }));
// Site chrome has separate notification/auth queries unrelated to the review workflow.
vi.mock("@/components/layout/header", () => ({ Header: () => <header>Site header</header> }));

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const suggestion = (id: string): SuggestionSessionSummary => ({ session_id: id, branch: `suggestion/${id}`, changes_count: 1, last_activity: "2026-09-18T10:00:00Z", entities_modified: ["Thing"], status: "submitted", submitter: { id, name: id }, summary: `Update ${id}`, submitter_tier: "trusted" });
let items: SuggestionSessionSummary[];
let role: string;
let projectStatus: number;
let pendingStatus: number;
let bulk: (body: { session_ids: string[]; action: string }) => Response | Promise<Response>;
let actionStatus: number;
let actionGate: Promise<void> | undefined;
let fetchMock: ReturnType<typeof vi.fn>;
let client: QueryClient;
let diffResponse: (url: URL) => Response | Promise<Response>;

let onReviewPage: boolean;
function App() {
  return <QueryClientProvider client={client}><ToastProvider>{onReviewPage ? <SuggestionReviewPage /> : <p>Another page</p>}<ToastContainer /></ToastProvider></QueryClientProvider>;
}
function mount() {
  onReviewPage = true;
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(<App />);
}
async function ready() {
  await screen.findByRole("heading", { name: "Review Suggestions" });
  await waitFor(() => expect(screen.queryByText("Loading suggestions")).toBeNull());
}
function posted() { return fetchMock.mock.calls.filter(([, init]) => init?.method === "POST"); }
beforeEach(() => {
  auth.token = "review-token"; auth.userId = "reviewer-one"; actionGate = undefined;
  diffResponse = () => json({ files_changed: 1, total_additions: 1, total_deletions: 0, files: [{ path: "ontology.ttl", change_type: "modified", additions: 1, deletions: 0, patch: "+:Person a owl:Class ." }] });
  items = [suggestion("Ada"), suggestion("Bea")]; role = "editor"; projectStatus = 200; pendingStatus = 200; actionStatus = 200;
  bulk = () => { items = []; return json({ succeeded: ["Ada", "Bea"], failed: [] }); };
  fetchMock = vi.fn(async (input: string, init?: RequestInit) => {
    const url = new URL(input);
    if (url.pathname === "/api/v1/projects/project-review") return json(projectStatus === 200 ? { id: "project-review", name: "Review project", user_role: role } : { detail: "Missing" }, projectStatus);
    if (url.pathname.endsWith("/diff")) return diffResponse(url);
    if (url.pathname.endsWith("/pending")) return json(pendingStatus === 200 ? { items } : { detail: "Queue unavailable" }, pendingStatus);
    if (url.pathname.endsWith("/bulk-review")) return bulk(JSON.parse(init?.body as string));
    if (/\/sessions\/[^/]+\/(approve|dismiss|reject|request-changes)$/.test(url.pathname)) {
      if (actionGate) await actionGate;
      if (actionStatus !== 200) return json({ detail: "Review conflict" }, actionStatus);
      items = items.filter(item => !url.pathname.includes(`/sessions/${item.session_id}/`));
      return json({});
    }
    throw new Error(`Unexpected request ${input}`);
  });
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => { cleanup(); client?.clear(); vi.unstubAllGlobals(); });

describe("Suggestion review page through real project hook, API client and review controls", () => {
  it.each([
    { label: "reviewer@example.test", submitter: { id: "person", email: "reviewer@example.test" }, anonymous: false },
    { label: "Anonymous", submitter: undefined, anonymous: true },
    { label: "Unknown user", submitter: undefined, anonymous: false },
  ])("keeps a resubmitted suggestion reviewable when its author is $label", async ({ label, submitter, anonymous }) => {
    items = [{ ...suggestion("resubmitted"), submitter, is_anonymous: anonymous,
      submitter_tier: null, revision: 2, changes_count: 2, entities_modified: [], summary: undefined,
      pr_number: 19, github_pr_url: "https://github.com/example/ontology/pull/19",
    }];
    mount(); await ready();
    expect(screen.getByRole("checkbox", { name: `Select suggestion from ${label}` })).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: new RegExp(label.replaceAll(".", "\\.") + ".*v2.*2 changes") }));
    const panel = within(screen.getByRole("tabpanel"));
    expect(panel.getAllByText(label).length).toBeGreaterThan(0);
    expect(panel.getByText("Revision 2 (resubmitted after changes were requested)")).toBeDefined();
    expect(panel.queryByText("Entities Modified")).toBeNull();
    expect(panel.getByRole("link", { name: "PR #19" }).getAttribute("href")).toBe("/projects/project-review/pull-requests/19");
    expect(panel.getByRole("link", { name: "GitHub" }).getAttribute("href")).toBe("https://github.com/example/ontology/pull/19");
    fireEvent.click(screen.getByRole("button", { name: "Approve" }));
    await screen.findByText("No pending suggestions");
    expect(posted()).toHaveLength(1);
    expect(new URL(posted()[0][0]).pathname).toContain("/sessions/resubmitted/approve");
    expect(new Headers(posted()[0][1].headers).get("Authorization")).toBe("Bearer review-token");
  });

  it("shows the submitter's note as plain, whitespace-preserving text", async () => {
    const note = "Please check the label.\n\n  <b>not bold</b> **not markdown**";
    items = [{ ...suggestion("Noted"), summary: note }];
    mount(); await ready();
    fireEvent.click(screen.getByRole("button", { name: /Noted.*1 change/ }));
    const panel = within(screen.getByRole("tabpanel"));
    expect(panel.getByText("Note from submitter")).toBeDefined();
    const body = panel.getByText((_, el) => el?.tagName === "P" && el.textContent === note);
    expect(body.className).toContain("whitespace-pre-wrap");
    expect(body.className).toContain("break-words");
    expect(body.querySelector("b")).toBeNull();
  });

  it.each([undefined, "", "   "])("omits the note block when the summary is %j", async summary => {
    items = [{ ...suggestion("Quiet"), summary }];
    mount(); await ready();
    fireEvent.click(screen.getByRole("button", { name: /Quiet.*1 change/ }));
    const panel = within(screen.getByRole("tabpanel"));
    expect(panel.getByText("Submitted by")).toBeDefined();
    expect(panel.queryByText("Note from submitter")).toBeNull();
  });

  it("shares the real project query between page and home-link hook and authenticates queue requests", async () => {
    mount(); await ready();
    expect(fetchMock.mock.calls.filter(([url]) => new URL(url).pathname === "/api/v1/projects/project-review")).toHaveLength(1);
    const [url, options] = fetchMock.mock.calls.find(([url]) => url.includes("/pending"))!;
    expect(new URL(url).search).toBe("");
    expect(new Headers(options.headers).get("Authorization")).toBe("Bearer review-token");
    expect(screen.getAllByRole("checkbox")).toHaveLength(2);
  });

  it("keeps only failed bulk items selected, shows their reason, and retries just those items", async () => {
    const notified = vi.fn(); window.addEventListener(NOTIFICATIONS_CHANGED_EVENT, notified);
    try {
      bulk = body => {
        if (body.session_ids.length === 2) { items = [suggestion("Bea")]; return json({ succeeded: ["Ada"], failed: [{ session_id: "Bea", reason: "Merge conflict" }] }); }
        items = []; return json({ succeeded: ["Bea"], failed: [] });
      };
      mount(); await ready();
      fireEvent.click(screen.getByRole("checkbox", { name: "Select suggestion from Ada" }));
      fireEvent.click(screen.getByRole("checkbox", { name: "Select all 2" }));
      fireEvent.click(screen.getByRole("button", { name: "Accept" }));
      expect((await screen.findByRole("alert")).textContent).toContain("Merge conflict");
      expect((screen.getByRole("checkbox", { name: "Select suggestion from Bea" }) as HTMLInputElement).checked).toBe(true);
      expect(screen.queryByRole("checkbox", { name: "Select suggestion from Ada" })).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Accept" }));
      await screen.findByText("No pending suggestions");
      expect(posted().map(([, init]) => JSON.parse(init.body))).toEqual([{ session_ids: ["Ada", "Bea"], action: "accept" }, { session_ids: ["Bea"], action: "accept" }]);
      expect(notified).toHaveBeenCalledTimes(2);
    } finally { window.removeEventListener(NOTIFICATIONS_CHANGED_EVENT, notified); }
  });

  it("clears selection and expanded details when switching queue and sends the filter", async () => {
    mount(); await ready();
    fireEvent.click(screen.getByRole("checkbox", { name: "Select suggestion from Ada" }));
    fireEvent.click(screen.getByRole("button", { name: /Ada.*Update Ada/ }));
    expect(screen.getByRole("tabpanel")).not.toBeNull();
    items = []; fireEvent.click(screen.getByRole("button", { name: "Triage" }));
    await screen.findByText("Nothing waiting in triage");
    expect(screen.queryByRole("region", { name: "Bulk actions" })).toBeNull();
    expect(screen.queryByRole("tabpanel")).toBeNull();
    expect(fetchMock.mock.calls.some(([url]) => new URL(url).searchParams.get("queue") === "triage")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Trusted" }));
    await screen.findByText("No trusted suggestions waiting");
  });

  it("caps select-all at 100 and re-enables unchecked rows after clearing", async () => {
    items = Array.from({ length: 101 }, (_, i) => suggestion(`Person${i}`)); mount(); await ready();
    fireEvent.click(screen.getByRole("checkbox", { name: "Select suggestion from Person0" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Select all 100" }));
    expect(screen.getByText("100 selected")).not.toBeNull();
    expect((screen.getByRole("checkbox", { name: "Select suggestion from Person100" }) as HTMLInputElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect((screen.getByRole("checkbox", { name: "Select suggestion from Person100" }) as HTMLInputElement).disabled).toBe(false);
    expect(screen.queryByRole("region", { name: "Bulk actions" })).toBeNull();
  });

  it.each(["viewer", "suggester"])("denies review controls for %s permissions", async deniedRole => {
    role = deniedRole; mount();
    await screen.findByRole("heading", { name: "Access Restricted" });
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(posted()).toHaveLength(0);
  });

  it("does not request an authenticated queue when signed out", async () => {
    auth.token = undefined; role = "viewer"; mount();
    await screen.findByRole("heading", { name: "Access Restricted" });
    expect(fetchMock.mock.calls.some(([url]) => url.includes("/pending"))).toBe(false);
  });

  it("renders missing project and pending-list failures without action controls", async () => {
    projectStatus = 404; mount(); await screen.findByRole("heading", { name: "Project not found" });
    expect(screen.queryByRole("checkbox")).toBeNull();
  });

  it("tries the project again when the server could not answer", async () => {
    // The hook waits between its own three attempts at a server failure.
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      projectStatus = 422;
      mount();
      await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });
      fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
      // The page waits again, and comes back to the button when the server still fails.
      await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
      await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });
      projectStatus = 200;
      fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
      await screen.findByRole("heading", { name: "Review Suggestions" });
      expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    } finally { vi.useRealTimers(); }
  });

  it("offers no second try for a project that does not exist", async () => {
    projectStatus = 404;
    mount();
    await screen.findByText("Project not found");
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });

  it("exposes a queue HTTP failure instead of presenting a false empty queue", async () => {
    pendingStatus = 403; mount();
    expect((await screen.findByRole("alert")).textContent).toContain("Queue unavailable");
    expect(screen.queryByText("No pending suggestions")).toBeNull();
    pendingStatus = 200;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findAllByRole("checkbox")).toHaveLength(2);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it.each(["Approve", "Dismiss"])("%s removes the individual item and its bulk selection", async action => {
    mount(); await ready();
    fireEvent.click(screen.getByRole("checkbox", { name: "Select suggestion from Ada" }));
    fireEvent.click(screen.getByRole("button", { name: /Ada.*Update Ada/ }));
    fireEvent.click(within(screen.getByRole("tabpanel").parentElement!).getByRole("button", { name: action }));
    await waitFor(() => expect(screen.queryByRole("checkbox", { name: "Select suggestion from Ada" })).toBeNull());
    expect(screen.queryByRole("region", { name: "Bulk actions" })).toBeNull();
    expect(posted()[0][0]).toContain(`/sessions/Ada/${action.toLowerCase()}`);
  });

  it.each([["Reject", "Reason for rejection", "reject", "reason"], ["Request Changes", "Feedback", "request-changes", "feedback"]])("submits %s dialog feedback through the API", async (action, label, endpoint, field) => {
    mount(); await ready(); fireEvent.click(screen.getByRole("button", { name: /Ada.*Update Ada/ }));
    fireEvent.click(screen.getByRole("button", { name: action }));
    const dialog = screen.getByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText(label), { target: { value: "  Please revise the label  " } });
    fireEvent.click(within(dialog).getByRole("button", { name: action }));
    await waitFor(() => expect(screen.queryByRole("checkbox", { name: "Select suggestion from Ada" })).toBeNull());
    expect(posted()[0][0]).toContain(`/sessions/Ada/${endpoint}`);
    expect(JSON.parse(posted()[0][1].body)).toEqual({ [field]: "Please revise the label" });
  });

  it.each([["Reject", "Reason for rejection", "Rejecting..."], ["Request Changes", "Feedback", "Sending..."]])("keeps %s open and prevents another submission until the real request completes", async (action, label, busyLabel) => {
    let release!: () => void;
    actionGate = new Promise<void>(resolve => { release = resolve; });
    mount(); await ready();
    fireEvent.click(screen.getByRole("button", { name: /Ada.*Update Ada/ }));
    fireEvent.click(screen.getByRole("button", { name: action }));
    const dialog = screen.getByRole("dialog");
    const ui = within(dialog);
    fireEvent.change(ui.getByLabelText(label), { target: { value: "Please revise" } });
    fireEvent.click(ui.getByRole("button", { name: action }));
    const submitting = await ui.findByRole("button", { name: busyLabel });
    expect(submitting).toHaveProperty("disabled", true);
    expect(ui.getByLabelText(label)).toHaveProperty("disabled", true);
    expect(ui.getByRole("button", { name: "Cancel" })).toHaveProperty("disabled", true);
    fireEvent.keyDown(dialog, { key: "Escape", code: "Escape" });
    fireEvent.click(submitting);
    expect(screen.getByRole("dialog")).toBe(dialog);
    expect(posted()).toHaveLength(1);
    expect(items).toHaveLength(2);
    await act(async () => { release(); });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(screen.queryByRole("checkbox", { name: "Select suggestion from Ada" })).toBeNull());
    expect(screen.getByRole("checkbox", { name: "Select suggestion from Bea" })).toBeDefined();
    expect(posted()).toHaveLength(1);
  });

  it.each([["Reject", "Reason for rejection"], ["Request Changes", "Feedback"]])("surfaces the server rejection of %s without removing the suggestion", async (action, label) => {
    actionStatus = 409;
    mount(); await ready();
    fireEvent.click(screen.getByRole("button", { name: /Ada.*Update Ada/ }));
    fireEvent.click(screen.getByRole("button", { name: action }));
    const ui = within(screen.getByRole("dialog"));
    fireEvent.change(ui.getByLabelText(label), { target: { value: "Please revise" } });
    fireEvent.click(ui.getByRole("button", { name: action }));
    // The dialog stays, with the reason and the reviewer's own words, to retry.
    expect((await ui.findByRole("alert")).textContent).toContain("Review conflict");
    expect((ui.getByLabelText(label) as HTMLTextAreaElement).value).toBe("Please revise");
    expect(items.map(item => item.session_id)).toEqual(["Ada", "Bea"]);
    expect(posted()).toHaveLength(1);
    expect(screen.queryByText("No pending suggestions")).toBeNull();
    actionStatus = 200;
    fireEvent.click(ui.getByRole("button", { name: action }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.queryByRole("checkbox", { name: "Select suggestion from Ada" })).toBeNull();
    expect(screen.getByRole("checkbox", { name: "Select suggestion from Bea" })).toBeDefined();
    expect(posted()).toHaveLength(2);
  });

  it.each([["Reject", "Reason for rejection"], ["Request Changes", "Feedback"]])("dismisses %s with Escape without posting and clears its draft when reopened", async (action, label) => {
    mount(); await ready();
    fireEvent.click(screen.getByRole("button", { name: /Ada.*Update Ada/ }));
    fireEvent.click(screen.getByRole("button", { name: action }));
    const dialog = screen.getByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText(label), { target: { value: "Unsubmitted feedback" } });
    fireEvent.keyDown(dialog, { key: "Escape", code: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(posted()).toHaveLength(0);
    expect(screen.getByRole("checkbox", { name: "Select suggestion from Ada" })).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: action }));
    const reopened = within(screen.getByRole("dialog"));
    expect((reopened.getByLabelText(label) as HTMLTextAreaElement).value).toBe("");
    expect((reopened.getByRole("button", { name: action }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(reopened.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(posted()).toHaveLength(0);
  });

  it("reports failed bulk review without silently clearing it as successful", async () => {
    bulk = () => json({ detail: "Batch conflict" }, 409); mount(); await ready();
    fireEvent.click(screen.getByRole("checkbox", { name: "Select suggestion from Ada" }));
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Batch conflict");
    expect((screen.getByRole("checkbox", { name: "Select suggestion from Ada" }) as HTMLInputElement).checked).toBe(true);
    expect(posted()).toHaveLength(1);
    expect(items).toHaveLength(2);
  });

  it("locks selection and filters while a bulk request is pending", async () => {
    let finish!: (response: Response) => void;
    bulk = () => new Promise<Response>(resolve => { finish = resolve; });
    mount(); await ready();
    fireEvent.click(screen.getByRole("checkbox", { name: "Select suggestion from Ada" }));
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    await waitFor(() => expect(posted()).toHaveLength(1));
    expect((screen.getByRole("button", { name: "Triage" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("checkbox", { name: "Select suggestion from Bea" }) as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Clear" }) as HTMLButtonElement).disabled).toBe(true);
    items = []; finish(json({ succeeded: ["Ada"], failed: [] }));
    await screen.findByText("No pending suggestions");
    expect((screen.getByRole("button", { name: "Triage" }) as HTMLButtonElement).disabled).toBe(false);
    expect(JSON.parse(posted()[0][1].body)).toEqual({ session_ids: ["Ada"], action: "dismiss" });
  });

  it("toggles select-all off and collapses a detail row without server mutation", async () => {
    mount(); await ready();
    fireEvent.click(screen.getByRole("checkbox", { name: "Select suggestion from Ada" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Select all 2" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Select all 2" }));
    expect(screen.queryByRole("region", { name: "Bulk actions" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Ada.*Update Ada/ }));
    fireEvent.click(screen.getByRole("tab", { name: "Files" }));
    expect(screen.getByText("No PR associated with this suggestion yet.")).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Ada.*Update Ada/ }));
    expect(screen.queryByRole("tabpanel")).toBeNull();
    expect(posted()).toHaveLength(0);
  });

  it.each(["Approve", "Dismiss"])("shows %s failure and leaves the server queue unchanged", async action => {
    actionStatus = 409; mount(); await ready();
    fireEvent.click(screen.getByRole("button", { name: /Ada.*Update Ada/ }));
    fireEvent.click(screen.getByRole("button", { name: action }));
    expect((await screen.findByRole("alert")).textContent).toContain("Review conflict");
    expect(screen.getByRole("tabpanel")).toBeDefined();
    expect(screen.getAllByRole("checkbox")).toHaveLength(2);
    expect(items).toHaveLength(2);
    expect(posted()).toHaveLength(1);
  });

  it("keeps the open suggestion on screen while a refreshed session reloads the queue", async () => {
    const view = mount(); await ready();
    fireEvent.click(await screen.findByRole("button", { name: /Ada.*Update Ada/ }));
    const panel = screen.getByRole("tabpanel");
    auth.token = "refreshed-token";
    view.rerender(<App />);
    expect(panel.isConnected).toBe(true);
    await waitFor(() => expect(fetchMock.mock.calls.filter(([url]) => url.includes("/pending"))).toHaveLength(2));
    expect(panel.isConnected).toBe(true);
  });

});

describe("a suggestion whose pull request was already decided", () => {
  const refuse = (decided: string[], status = 400) => {
    const answer = fetchMock.getMockImplementation() as (input: string, init?: RequestInit) => Promise<Response>;
    fetchMock.mockImplementation(async (input: string, init?: RequestInit) => {
      if (init?.method !== "POST" || input.includes("/bulk-review")) return answer(input, init);
      items = items.filter(item => !decided.includes(item.session_id));
      return json({ detail: "Pull request is already merged" }, status);
    });
  };
  const open = (id: string) => fireEvent.click(screen.getByRole("button", { name: new RegExp(`${id}.*1 change`) }));

  it.each(["Approve", "Dismiss"])("%s refreshes the queue and says the suggestion was decided", async action => {
    refuse(["Ada"]); mount(); await ready(); open("Ada");
    fireEvent.click(screen.getByRole("button", { name: action }));
    const notice = await screen.findByText("Someone already decided the suggestion from Ada.");
    expect(notice.closest('[role="alert"]')!.textContent).toContain("Pull request is already merged");
    expect(screen.queryByRole("button", { name: /Ada.*1 change/ })).toBeNull();
    expect(screen.getByRole("button", { name: /Bea.*1 change/ })).toBeDefined();
    // The next suggestion starts without the last one's news.
    open("Bea");
    expect(screen.queryByText(/Someone already decided/)).toBeNull();
  });

  it.each([["Reject", "Reason for rejection"], ["Request Changes", "Feedback"]])("%s closes its dialog and hands the unsent words back", async (action, label) => {
    refuse(["Ada"]); mount(); await ready(); open("Ada");
    fireEvent.click(screen.getByRole("button", { name: action }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText(label), { target: { value: "Please keep the lease term." } });
    fireEvent.click(within(dialog).getByRole("button", { name: action }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const notice = screen.getByText("Someone already decided the suggestion from Ada.").closest('[role="alert"]')!;
    expect(notice.textContent).toContain("Your message was not sent:");
    expect(notice.textContent).toContain("Please keep the lease term.");
  });

  it("keeps the unsent words through a token renewal, and starts over when the session changes", async () => {
    refuse(["Ada"]); const view = mount(); await ready(); open("Ada");
    fireEvent.click(screen.getByRole("button", { name: "Reject" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Reason for rejection"), { target: { value: "Please keep the lease term." } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Reject" }));
    expect(await screen.findByText("Please keep the lease term.")).toBeDefined();
    const rerender = async () => {
      view.rerender(<App />);
      await ready(); await screen.findByRole("button", { name: /Bea.*1 change/ });
    };
    auth.token = "renewed-token"; await rerender();
    expect(screen.getByText("Please keep the lease term.")).toBeDefined();
    auth.token = "next-account-token"; auth.userId = "reviewer-two"; await rerender();
    expect(screen.queryByText("Please keep the lease term.")).toBeNull();
    expect(screen.queryByText(/Someone already decided/)).toBeNull();
  });

  it("keeps the reviewer's place when the refreshed queue still lists the suggestion", async () => {
    refuse([]); mount(); await ready(); open("Ada");
    fireEvent.click(screen.getByRole("button", { name: "Approve" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Pull request is already merged");
    expect(screen.getByRole("button", { name: /Ada.*1 change/ })).toBeDefined();
    expect(screen.queryByText(/Someone already decided/)).toBeNull();
    expect(fetchMock.mock.calls.filter(([url]) => String(url).endsWith("/pending"))).toHaveLength(2);
  });

  describe("after the reviewer moves to another queue tab", () => {
    let queues: Record<string, SuggestionSessionSummary[]>;
    let reads: string[];
    let answerAction: () => void;
    const moveOn = async (outcome: () => Response) => {
      queues = { triage: [suggestion("Ada")], review: [suggestion("Bea"), suggestion("Cy")] };
      reads = [];
      const answer = fetchMock.getMockImplementation() as (input: string, init?: RequestInit) => Promise<Response>;
      const gate = new Promise<void>(resolve => { answerAction = resolve; });
      fetchMock.mockImplementation(async (input: string, init?: RequestInit) => {
        const url = new URL(input);
        if (url.pathname.endsWith("/pending")) {
          const queue = url.searchParams.get("queue") ?? "all";
          reads.push(queue);
          return json({ items: queues[queue] ?? [] });
        }
        if (init?.method !== "POST") return answer(input, init);
        await gate;
        return outcome();
      });
      mount(); await ready();
      fireEvent.click(screen.getByRole("button", { name: "Triage" }));
      await screen.findByRole("button", { name: /Ada.*1 change/ }); open("Ada");
      fireEvent.click(screen.getByRole("button", { name: "Approve" }));
      fireEvent.click(screen.getByRole("button", { name: "Trusted" }));
      await screen.findByRole("button", { name: /Bea.*1 change/ }); open("Bea");
      reads.length = 0;
      await act(async () => { answerAction(); });
    };
    const expectTrustedTabUntouched = () => {
      expect(screen.getAllByRole("button", { name: /1 change/ }).map(row => /Bea|Cy|Ada/.exec(row.textContent!)![0])).toEqual(["Bea", "Cy"]);
      expect(screen.getByRole("tabpanel")).toBeDefined();
      expect(reads).not.toContain("review");
    };

    it("checks the queue the decision was made in and leaves the visible one alone", async () => {
      await moveOn(() => { queues.triage = []; return json({ detail: "Pull request is already merged" }, 400); });
      expect(await screen.findByText("Someone already decided the suggestion from Ada.")).toBeDefined();
      expect(reads).toEqual(["triage"]);
      expectTrustedTabUntouched();
    });

    it("names the suggestion when the refusal stands, because its row is out of sight", async () => {
      await moveOn(() => json({ detail: "Review conflict" }, 409));
      expect((await screen.findByRole("alert")).textContent).toBe("The suggestion from Ada was not changed. Review conflict");
      expect(reads).toEqual(["triage"]);
      expectTrustedTabUntouched();
    });

    it("leaves the visible queue alone after a decision that went through", async () => {
      await moveOn(() => { queues.triage = []; return json({}); });
      await waitFor(() => expect(posted()).toHaveLength(1));
      await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
      expectTrustedTabUntouched();
      expect(screen.queryByRole("alert")).toBeNull();
    });
  });

  it("counts the bulk items that left the queue before the action reached them", async () => {
    bulk = () => { items = []; return json({ succeeded: ["Bea"], failed: [{ session_id: "Ada", reason: "Pull request is already merged" }] }); };
    mount(); await ready();
    for (const box of screen.getAllByRole("checkbox")) fireEvent.click(box);
    fireEvent.click(screen.getByRole("button", { name: /^Accept/ }));
    expect(await screen.findByText("1 suggestion was already decided, so your action did not change it.")).toBeDefined();
  });
});

it("uses one tab stop and manual keyboard activation before loading Files", async () => {
  items[0].pr_number = 19;
  let release!: (response: Response) => void;
  diffResponse = () => new Promise<Response>(resolve => { release = resolve; });
  const user = userEvent.setup();
  mount(); await ready();
  await user.click(screen.getByRole("button", { name: /Ada.*Update Ada/ }));
  const summary = screen.getByRole("tab", { name: "Summary" });
  const files = screen.getByRole("tab", { name: "Files" });
  await user.tab();
  expect(document.activeElement).toBe(summary);
  expect(summary.tabIndex).toBe(0);
  expect(files.tabIndex).toBe(-1);
  const summaryPanel = screen.getByRole("tabpanel", { name: "Summary" });
  expect(summary.getAttribute("aria-controls")).toBe(summaryPanel.id);
  expect(summaryPanel.getAttribute("aria-labelledby")).toBe(summary.id);
  await user.keyboard("{ArrowRight}");
  await waitFor(() => expect(document.activeElement).toBe(files));
  expect(summary.getAttribute("aria-selected")).toBe("true");
  expect(fetchMock.mock.calls.filter(([url]) => url.includes("/diff"))).toHaveLength(0);
  await user.keyboard("{Enter}");
  await waitFor(() => expect(fetchMock.mock.calls.filter(([url]) => url.includes("/diff"))).toHaveLength(1));
  const filesPanel = screen.getByRole("tabpanel", { name: "Files" });
  expect(files.getAttribute("aria-controls")).toBe(filesPanel.id);
  expect(filesPanel.getAttribute("aria-labelledby")).toBe(files.id);
  expect(files.getAttribute("aria-selected")).toBe("true");
  await act(async () => release(json({ files_changed: 1, total_additions: 1, total_deletions: 0, files: [{ path: "ontology.ttl", change_type: "modified", additions: 1, deletions: 0, patch: "+:Person a owl:Class ." }] })));
  expect(await within(filesPanel).findByText("+:Person a owl:Class .")).toBeDefined();
  await user.keyboard("{Home}");
  await waitFor(() => expect(document.activeElement).toBe(summary));
  expect(files.getAttribute("aria-selected")).toBe("true");
  await user.keyboard(" ");
  expect(summary.getAttribute("aria-selected")).toBe("true");
  expect(fetchMock.mock.calls.filter(([url]) => url.includes("/diff"))).toHaveLength(1);
  await user.keyboard("{End}");
  await waitFor(() => expect(document.activeElement).toBe(files));
  expect(summary.getAttribute("aria-selected")).toBe("true");
});

it("says what a renamed file was called before", async () => {
  items = [{ ...suggestion("Ada"), pr_number: 7 }];
  diffResponse = () => json({ files_changed: 2, total_additions: 0, total_deletions: 0, files: [
    { path: "terms.ttl", change_type: "renamed", old_path: "ontology.ttl", additions: 0, deletions: 0 },
    { path: "notes.ttl", change_type: "added", additions: 0, deletions: 0 },
  ] });
  mount(); await ready();
  fireEvent.click(screen.getByRole("button", { name: /Ada.*1 change/ }));
  fireEvent.click(await screen.findByRole("tab", { name: "Files" }));
  expect((await screen.findByRole("button", { name: /terms\.ttl/ })).textContent).toContain("renamed from ontology.ttl");
  expect(screen.getByRole("button", { name: /notes\.ttl/ }).textContent).not.toContain("renamed from");
});

it("renders a linked PR diff and retries its visible HTTP failure", async () => {
  items[0].pr_number = 19;
  diffResponse = () => json({ detail: "Diff unavailable" }, 404);
  mount(); await ready();
  fireEvent.click(screen.getByRole("button", { name: /Ada.*Update Ada/ }));
  fireEvent.click(screen.getByRole("tab", { name: "Files" }));
  await screen.findByRole("alert");
  diffResponse = () => json({ files_changed: 1, total_additions: 1, total_deletions: 0, files: [{ path: "ontology.ttl", change_type: "modified", additions: 1, deletions: 0, patch: "+:Person a owl:Class ." }] });
  fireEvent.click(screen.getByRole("button", { name: "Retry diff" }));
  await screen.findByText("ontology.ttl");
  expect(screen.getByText("+:Person a owl:Class .")).toBeDefined();
});
it("renders the current session diff when an old session response arrives last", async () => {
  items[0].pr_number = 19; items[1].pr_number = 20;
  let release!: (r: Response) => void;
  const old = new Promise<Response>(r => { release = r; });
  diffResponse = url => url.pathname.includes('/19/') ? old : json({ files_changed: 1, total_additions: 0, total_deletions: 0, files: [{ path: "current.ttl", change_type: "modified", additions: 0, deletions: 0 }] });
  mount(); await ready();
  fireEvent.click(screen.getByRole("button", { name: /Ada.*Update Ada/ }));
  fireEvent.click(screen.getByRole("tab", { name: "Files" }));
  fireEvent.click(screen.getByRole("button", { name: /Bea.*Update Bea/ }));
  fireEvent.click(screen.getByRole("tab", { name: "Files" }));
  await screen.findByText("current.ttl");
  await act(async () => { release(json({ files_changed: 1, total_additions: 0, total_deletions: 0, files: [{ path: "obsolete.ttl", change_type: "modified", additions: 0, deletions: 0 }] })); });
  expect(screen.queryByText("obsolete.ttl")).toBeNull();
  expect(screen.getByText("current.ttl")).toBeDefined();
});

describe("a decision that the server answers after the reviewer has left", () => {
  let answer: () => Promise<void>;
  beforeEach(() => {
    let open!: () => void;
    actionGate = new Promise<void>(resolve => { open = resolve; });
    answer = () => act(async () => { open(); });
  });
  const leave = (view: ReturnType<typeof mount>) => {
    onReviewPage = false;
    view.rerender(<App />);
    expect(screen.getByText("Another page")).toBeDefined();
  };

  it.each(["Approve", "Dismiss"])("says that %s did not go through", async action => {
    actionStatus = 409;
    const view = mount(); await ready();
    fireEvent.click(screen.getByRole("button", { name: /Ada.*1 change/ }));
    fireEvent.click(screen.getByRole("button", { name: action }));
    leave(view);
    expect(screen.queryByRole("alert")).toBeNull();
    const requests = fetchMock.mock.calls.length;
    await answer();
    expect((await screen.findByRole("alert")).textContent).toContain("The suggestion from Ada was not changed.Review conflict");
    expect(fetchMock.mock.calls.length).toBe(requests);
  });

  it.each([["Reject", "Reason for rejection"], ["Request Changes", "Feedback"]])("hands back the words of a failed %s", async (action, label) => {
    actionStatus = 403;
    const view = mount(); await ready();
    fireEvent.click(screen.getByRole("button", { name: /Ada.*1 change/ }));
    fireEvent.click(screen.getByRole("button", { name: action }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText(new RegExp(label)), { target: { value: "Cite the statute" } });
    fireEvent.submit(dialog.querySelector("form")!);
    await waitFor(() => expect(posted()).toHaveLength(1));
    leave(view);
    await answer();
    expect((await screen.findByRole("alert")).textContent).toContain("Your message was not sent: Cite the statute");
    expect(screen.getByText(/Your message was not sent/).className).toContain("break-words");
  });

  it.each([
    [() => json({ succeeded: ["Ada"], failed: [{ session_id: "Bea", reason: "Merge conflict" }] }), "1 of 2 suggestions were not changed.Merge conflict"],
    [() => json({ detail: "Bulk review is off" }, 403), "The selected suggestions were not changed."],
  ])("says what a bulk action left undone (%#)", async (result, text) => {
    bulk = async () => { await actionGate; return result(); };
    const view = mount(); await ready();
    fireEvent.click(screen.getByRole("checkbox", { name: "Select suggestion from Ada" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Select all 2" }));
    fireEvent.click(screen.getByRole("button", { name: "Accept" }));
    leave(view);
    await answer();
    expect((await screen.findByRole("alert")).textContent).toContain(text);
  });

  it("says nothing of a decision that went through", async () => {
    const view = mount(); await ready();
    fireEvent.click(screen.getByRole("button", { name: /Ada.*1 change/ }));
    fireEvent.click(screen.getByRole("button", { name: "Approve" }));
    leave(view);
    await answer();
    await act(async () => {});
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("tells the next person to sign in nothing of it", async () => {
    actionStatus = 409;
    const view = mount(); await ready();
    fireEvent.click(screen.getByRole("button", { name: /Ada.*1 change/ }));
    fireEvent.click(screen.getByRole("button", { name: "Approve" }));
    auth.token = "other-token"; auth.userId = "reviewer-two";
    view.rerender(<App />);
    await answer();
    await ready();
    expect(screen.queryByText(/was not changed/)).toBeNull();
  });
});

describe("an open diff when the session renews", () => {
  const openThenRenew = async () => {
    items[0].pr_number = 19;
    const view = mount(); await ready();
    fireEvent.click(screen.getByRole("button", { name: /Ada.*Update Ada/ }));
    fireEvent.click(screen.getByRole("tab", { name: "Files" }));
    const line = await screen.findByText("+:Person a owl:Class .");
    let answer!: (response: Response) => void;
    diffResponse = () => new Promise<Response>((resolve) => { answer = resolve; });
    auth.token = "renewed-token";
    view.rerender(<App />);
    await waitFor(() => expect(fetchMock.mock.calls.filter(([url]) => url.includes("/diff"))).toHaveLength(2));
    return { line, answer };
  };

  it("stays on screen, and shows the new answer", async () => {
    const { line, answer } = await openThenRenew();
    expect(line.isConnected).toBe(true);
    await act(async () => answer(json({ files_changed: 1, total_additions: 1, total_deletions: 0, files: [{ path: "ontology.ttl", change_type: "modified", additions: 1, deletions: 0, patch: "+:Animal a owl:Class ." }] })));
    expect(await screen.findByText("+:Animal a owl:Class .")).toBeDefined();
  });

  it("stays on screen when the reload fails", async () => {
    const { line, answer } = await openThenRenew();
    await act(async () => answer(json({ detail: "Down" }, 503)));
    expect(line.isConnected).toBe(true);
    expect(screen.queryByText("Could not load the suggestion diff.")).toBeNull();
  });

  it("goes when access is refused", async () => {
    const { line, answer } = await openThenRenew();
    await act(async () => answer(json({ detail: "No access" }, 403)));
    expect(await screen.findByText("Could not load the suggestion diff.")).toBeDefined();
    expect(line.isConnected).toBe(false);
  });
});
