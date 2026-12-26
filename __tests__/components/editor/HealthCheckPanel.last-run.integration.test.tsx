import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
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
const STALE = "The ontology has changed since this check.";
const CHECKED = "2026-10-20T12:00:00Z";

const checks = [
  {
    tab: "Consistency", button: "Run Check", clear: "No consistency issues", unchecked: "Not checked yet", event: "consistency",
    cached: "/quality/issues", running: "A consistency check is running.", failed: "The last consistency check failed.", finding: "Lease has no label",
    found: { issues: [{ rule_id: "missing_label", severity: "warning", entity_iri: "https://ex.example/Lease", entity_type: "class", message: "Lease has no label" }] },
    none: { issues: [] },
  },
  {
    tab: "Duplicates", button: "Find Duplicates", clear: "No duplicates detected", unchecked: "Not checked for duplicates yet", event: "duplicates",
    cached: "/quality/duplicates/latest", running: "A duplicate check is running.", failed: "The last duplicate check failed.", finding: "Tenancy",
    found: { clusters: [{ similarity: 0.9, entities: [{ iri: "https://ex.example/Tenancy", label: "Tenancy", entity_type: "class" }] }] },
    none: { clusters: [] },
  },
];
let answer: unknown;

beforeEach(() => {
  Socket.instances = [];
  vi.stubGlobal("WebSocket", Socket);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.stubGlobal("fetch", vi.fn(async (input: string, init?: RequestInit) => {
    const { pathname } = new URL(input);
    if (pathname.endsWith("/lint/status")) return json({ last_run: null, total_issues: 0, error_count: 0, warning_count: 0, info_count: 0 });
    if (pathname.endsWith("/lint/issues")) return json({ items: [] });
    if (pathname.endsWith("/lint/config")) return json({ lint_level: null, effective_rules: [] });
    if (pathname.endsWith("/lint/levels")) return json({ levels: [] });
    if (init?.method !== "POST" && /quality\/(issues|duplicates\/latest)$/.test(pathname)) return json(answer);
    if (init?.method === "POST") return json({ detail: "The index is not ready." }, 409);
    throw new Error(`Unhandled test request: ${pathname}`);
  }));
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const runButton = (name: string) => screen.queryByRole("button", { name });
async function openTab(tab: string, settled: string | RegExp) {
  render(<HealthCheckPanel {...props} />);
  fireEvent.click(screen.getByRole("tab", { name: tab }));
  await screen.findByText(settled);
}
const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

describe.each(checks)("what the server says about the last $tab check", ({ tab, button, clear, unchecked, cached, running, failed, finding, found, none, event }) => {
  it("says a check that never ran has not run", async () => {
    answer = { ...none, checked_at: null, last_run: "none", is_current: false, commit_hash: null };
    await openTab(tab, unchecked);
    expect(screen.queryByText(clear)).toBeNull();
    expect(screen.queryByText(STALE)).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("calls a finished check clean on the server's word alone", async () => {
    answer = { ...none, last_run: "finished", is_current: true, commit_hash: "abc" };
    await openTab(tab, clear);
    expect(screen.queryByText(STALE)).toBeNull();
  });

  it("says when the ontology has changed since a clean check", async () => {
    answer = { ...none, checked_at: CHECKED, last_run: "finished", is_current: false, commit_hash: "abc" };
    await openTab(tab, clear);
    expect(screen.getByText(STALE)).toBeDefined();
    expect(document.querySelector(".text-green-500")).toBeNull();
  });

  it("says when the ontology has changed since the findings on screen", async () => {
    answer = { ...found, checked_at: CHECKED, last_run: "finished", is_current: false, commit_hash: "abc" };
    await openTab(tab, finding);
    expect(screen.getByText(STALE)).toBeDefined();
  });

  it("does not call a failed check clean or unchecked", async () => {
    answer = { ...none, checked_at: null, last_run: "failed", is_current: false, commit_hash: null };
    await openTab(tab, `${failed} Run a new one to see the current state.`);
    expect(screen.getByRole("alert").textContent).toContain(failed);
    expect(screen.queryByText(clear)).toBeNull();
    expect(screen.queryByText(unchecked)).toBeNull();
    expect(runButton(button)?.hasAttribute("disabled")).toBe(false);
  });

  it("says findings beside a failed check are older", async () => {
    answer = { ...found, checked_at: CHECKED, last_run: "failed", is_current: true, commit_hash: "abc" };
    await openTab(tab, `${failed} These results come from an earlier check.`);
    expect(screen.getByText(finding)).toBeDefined();
  });

  it("follows a check that was already running until it finishes", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    answer = { ...none, checked_at: null, last_run: "running", is_current: false, commit_hash: null };
    await openTab(tab, running);
    expect(runButton(button)).toBeNull();
    expect(screen.queryByText(unchecked)).toBeNull();
    answer = { ...none, checked_at: CHECKED, last_run: "finished", is_current: true, commit_hash: "abc" };
    await wait(5_000);
    expect(screen.getByText(clear)).toBeDefined();
    expect(runButton(button)).not.toBeNull();
    const asked = () => vi.mocked(fetch).mock.calls.filter(([url]) => String(url).includes(cached)).length;
    const settled = asked();
    await wait(20_000);
    expect(asked()).toBe(settled);
  });

  it("offers a new check when a running one never ends", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    answer = { ...none, checked_at: null, last_run: "running", is_current: false, commit_hash: null };
    await openTab(tab, running);
    await wait(121_000);
    expect(screen.queryByText(running)).toBeNull();
    expect(screen.getByRole("alert").textContent).toContain("did not report back");
    expect(runButton(button)?.hasAttribute("disabled")).toBe(false);
  });

  it("drops a failure on screen once the server names a later finished check", async () => {
    answer = { ...none, checked_at: CHECKED, last_run: "finished", is_current: true, commit_hash: "abc" };
    await openTab(tab, clear);
    await vi.waitFor(() => expect(Socket.instances.some(s => s.url.includes("/quality/ws"))).toBe(true));
    act(() => Socket.instances.find(s => s.url.includes("/quality/ws"))!.emit({ type: `${event}_failed`, project_id: "health", branch: "review", error: "Out of memory" }));
    expect(screen.getByRole("alert").textContent).toContain("Out of memory");
    fireEvent.click(screen.getByRole("tab", { name: "Lint" }));
    fireEvent.click(screen.getByRole("tab", { name: tab }));
    expect(await screen.findByText(clear)).toBeDefined();
    expect(screen.queryByText("Out of memory")).toBeNull();
  });

  it.each([
    ["clean", { ...none, checked_at: CHECKED }, clear],
    ["never run", { ...none, checked_at: null }, unchecked],
    ["with findings", found, finding],
  ])("still reads an older server's answer (%s)", async (_, old, shown) => {
    answer = old;
    await openTab(tab, shown);
    expect(screen.queryByText(STALE)).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
