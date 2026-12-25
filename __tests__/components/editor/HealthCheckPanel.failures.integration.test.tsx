import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HealthCheckPanel } from "@/components/editor/HealthCheckPanel";

// Only the HTTP and browser socket boundaries are replaced.
class Socket {
  static instances: Socket[] = [];
  onmessage: ((event: MessageEvent) => void) | null = null;
  onopen: (() => void) | null = null;
  close = vi.fn();
  constructor(public url: string) { Socket.instances.push(this); }
  emit(data: unknown) { this.onmessage?.({ data: JSON.stringify(data) } as MessageEvent); }
}
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });
const props = { projectId: "health", accessToken: "test-token", branch: "review", isOpen: true, canRunLint: true, onClose: vi.fn() };
let route: (url: URL, init?: RequestInit) => Response | undefined;

const checks = [
  {
    tab: "Consistency", button: "Run Check", clear: "No consistency issues", unchecked: "Not checked yet",
    trigger: "/quality/check", job: "/quality/jobs/job-1", cached: "/quality/issues", failure: "Consistency check failed",
    event: "consistency", empty: { issues: [], checked_at: "2026-10-20T12:00:00Z" }, loadFailure: /Could not load the last consistency check/,
  },
  {
    tab: "Duplicates", button: "Find Duplicates", clear: "No duplicates detected", unchecked: "Not checked for duplicates yet",
    trigger: "/quality/duplicates", job: "/quality/duplicates/jobs/job-1", cached: "/quality/duplicates/latest", failure: "Duplicate detection failed",
    event: "duplicates", empty: { clusters: [], checked_at: "2026-10-20T12:00:00Z" }, loadFailure: /Could not load the last duplicate check/,
  },
];
const notReady = "The search index isn't ready. Reindex the project, then try again.";

beforeEach(() => {
  Socket.instances = [];
  route = () => undefined;
  vi.stubGlobal("WebSocket", Socket);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.stubGlobal("fetch", vi.fn(async (input: string, init?: RequestInit) => {
    const url = new URL(input);
    const override = route(url, init);
    if (override) return override;
    if (url.pathname.endsWith("/lint/status")) return json({ last_run: null, total_issues: 0, error_count: 0, warning_count: 0, info_count: 0 });
    if (url.pathname.endsWith("/lint/issues")) return json({ items: [] });
    if (url.pathname.endsWith("/lint/config")) return json({ lint_level: null, effective_rules: [] });
    if (url.pathname.endsWith("/lint/levels")) return json({ levels: [] });
    if (url.pathname.endsWith("/quality/issues")) return json({ issues: [], checked_at: "2026-10-20T12:00:00Z" });
    if (url.pathname.endsWith("/quality/duplicates/latest")) return json({ clusters: [], checked_at: "2026-10-20T12:00:00Z" });
    if (init?.method === "POST") return json({ job_id: "job-1" });
    throw new Error(`Unhandled test request: ${url}`);
  }));
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

async function openTab(tab: string, settled: string | RegExp) {
  const view = render(<HealthCheckPanel {...props} />);
  fireEvent.click(screen.getByRole("button", { name: tab }));
  await screen.findByText(settled);
  return view;
}

describe.each(checks)("a failed $tab check", ({ tab, button, clear, unchecked, trigger, job, cached, failure, event, empty, loadFailure }) => {
  it("reports a refused start and withdraws the all-clear", async () => {
    await openTab(tab, clear);
    route = (url, init) => init?.method === "POST" && url.pathname.endsWith(trigger) ? json({ detail: notReady }, 409) : undefined;
    fireEvent.click(screen.getByRole("button", { name: button }));
    expect((await screen.findByRole("alert")).textContent).toContain(notReady);
    expect(screen.queryByText(clear)).toBeNull();
    expect(screen.getByRole("button", { name: button }).hasAttribute("disabled")).toBe(false);
  });

  it.each([
    { body: { job_id: "job-1", status: "failed", error: notReady }, text: notReady },
    { body: { job_id: "job-1", status: "failed" }, text: failure },
    { body: { job_id: "job-1", status: "not_found" }, text: failure },
  ])("reports a job that ended as $body.status ($text)", async ({ body, text }) => {
    await openTab(tab, clear);
    route = url => url.pathname.endsWith(job) ? json(body) : undefined;
    vi.useFakeTimers();
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: button })); });
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    expect(screen.getByRole("alert").textContent).toContain(text);
    expect(screen.queryByText(clear)).toBeNull();
    expect(screen.getByRole("button", { name: button }).hasAttribute("disabled")).toBe(false);
  });

  it("keeps waiting while the job is queued or running", async () => {
    await openTab(tab, clear);
    let status = "queued";
    route = url => url.pathname.endsWith(job) ? json(status === "done" ? empty : { job_id: "job-1", status }) : undefined;
    vi.useFakeTimers();
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: button })); });
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    status = "running";
    await act(async () => { await vi.advanceTimersByTimeAsync(1500); });
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByText(clear)).toBeNull();
    status = "done";
    await act(async () => { await vi.advanceTimersByTimeAsync(2500); });
    expect(screen.getByText(clear)).toBeDefined();
  });

  it("drops the failure once a later check succeeds", async () => {
    await openTab(tab, clear);
    await waitFor(() => expect(Socket.instances.some(s => s.url.includes("/quality/ws"))).toBe(true));
    const ws = Socket.instances.find(s => s.url.includes("/quality/ws"))!;
    act(() => ws.emit({ type: `${event}_failed`, project_id: "health", branch: "review", error: notReady }));
    expect(screen.getByRole("alert").textContent).toContain(notReady);
    expect(screen.queryByText(clear)).toBeNull();
    await act(async () => ws.emit({ type: `${event}_complete`, project_id: "health", branch: "review" }));
    expect(await screen.findByText(clear)).toBeDefined();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("says when the last result could not be loaded", async () => {
    route = url => url.pathname.endsWith(cached) ? json({ detail: "Quality results are unavailable" }, 403) : undefined;
    await openTab(tab, loadFailure);
    expect(screen.getByRole("alert").textContent).toContain("Quality results are unavailable");
    expect(screen.queryByText(clear)).toBeNull();
  });

  it("drops the load failure once the last result loads", async () => {
    route = url => url.pathname.endsWith(cached) ? json({ detail: "Quality results are unavailable" }, 403) : undefined;
    await openTab(tab, loadFailure);
    route = () => undefined;
    fireEvent.click(screen.getByRole("button", { name: "Lint" }));
    fireEvent.click(screen.getByRole("button", { name: tab }));
    expect(await screen.findByText(clear)).toBeDefined();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("keeps a failed run's reason when an older result loads", async () => {
    await openTab(tab, clear);
    await waitFor(() => expect(Socket.instances.some(s => s.url.includes("/quality/ws"))).toBe(true));
    const ws = Socket.instances.find(s => s.url.includes("/quality/ws"))!;
    act(() => ws.emit({ type: `${event}_failed`, project_id: "health", branch: "review", error: notReady }));
    const reads = () => vi.mocked(fetch).mock.calls.filter(([url]) => String(url).includes(cached)).length;
    const before = reads();
    fireEvent.click(screen.getByRole("button", { name: "Lint" }));
    fireEvent.click(screen.getByRole("button", { name: tab }));
    await waitFor(() => expect(reads()).toBe(before + 1));
    await act(async () => {});
    expect(screen.getByRole("alert").textContent).toContain(notReady);
    expect(screen.queryByText(clear)).toBeNull();
  });

  it("does not call a project that was never checked clean", async () => {
    route = url => url.pathname.endsWith(cached) ? json({ detail: "No results" }, 404) : undefined;
    await openTab(tab, unchecked);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByText(clear)).toBeNull();
  });

  it.each([{ when: "absent", checked: { checked_at: undefined } }, { when: "null", checked: { checked_at: null } }, { when: "empty", checked: { checked_at: "" } }])(
    "does not call an empty answer clean when its check time is $when", async ({ checked }) => {
      route = url => url.pathname.endsWith(cached) ? json({ ...empty, ...checked }) : undefined;
      await openTab(tab, unchecked);
      expect(screen.queryByText(clear)).toBeNull();
      // A check that finishes settles it, whatever its answer says about time.
      route = url => url.pathname.endsWith(job) ? json(empty) : undefined;
      vi.useFakeTimers();
      await act(async () => { fireEvent.click(screen.getByRole("button", { name: button })); });
      await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
      expect(screen.getByText(clear)).toBeDefined();
    });
});
