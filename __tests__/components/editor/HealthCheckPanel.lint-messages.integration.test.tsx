import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HealthCheckPanel } from "@/components/editor/HealthCheckPanel";

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });
const issue = { id: "i1", run_id: "r1", project_id: "p", issue_type: "warning", rule_id: "missing-label", message: "Court has no label", subject_iri: null, subject_type: null, details: null, created_at: "2026-10-20T12:00:00Z", resolved_at: null };
const run = { id: "r1", project_id: "p", status: "completed", started_at: "2026-10-20T12:00:00Z", completed_at: "2026-10-20T12:00:00Z", issues_found: 1, error_message: null };
const summary = { last_run: run as typeof run | null, total_issues: 1, error_count: 0, warning_count: 1, info_count: 0 };
let status: () => Response;
let issues: (type: string | null) => Response | Promise<Response>;

beforeEach(() => {
  status = () => json(summary);
  issues = (type) => json({ items: !type || type === "warning" ? [issue] : [] });
  vi.stubGlobal("WebSocket", class { static OPEN = 1; static CONNECTING = 0; readyState = 0; close() {} });
  vi.stubGlobal("fetch", vi.fn(async (input: string) => {
    const { pathname, searchParams } = new URL(input);
    if (pathname.endsWith("/lint/status")) return status();
    if (pathname.endsWith("/lint/issues")) return issues(searchParams.get("issue_type"));
    if (pathname.endsWith("/lint/config")) return json({ lint_level: 1, effective_rules: [] });
    if (pathname.endsWith("/lint/levels")) return json({ levels: [] });
    return json({ issues: [], clusters: [] });
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const mount = () => render(<HealthCheckPanel projectId="p" accessToken="t" branch="main" canRunLint isOpen onClose={vi.fn()} />);

describe("what the Lint tab says", () => {
  it("does not claim that no lint ran when the last run failed to load, and loads again on request", async () => {
    status = () => json({ detail: "You cannot read this project." }, 403);
    mount();
    expect((await screen.findByRole("alert")).textContent).toContain("You cannot read this project.");
    expect(screen.queryByText("No lint run yet")).toBeNull();
    status = () => json(summary);
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Court has no label")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("says when a severity has no issues instead of going blank", async () => {
    mount();
    await screen.findByText("Court has no label");
    for (const [filter, text] of [["0 Errors", "No errors"], ["0 Info", "No info issues"]]) {
      await userEvent.click(screen.getByRole("button", { name: filter }));
      expect(await screen.findByText(text)).toBeTruthy();
    }
    await userEvent.click(screen.getByRole("button", { name: "1 Total" }));
    expect(await screen.findByText("Court has no label")).toBeTruthy();
    expect(screen.queryByText("No info issues")).toBeNull();
  });

  it("shows that a severity is loading", async () => {
    mount();
    await screen.findByText("Court has no label");
    issues = () => new Promise(() => {});
    await userEvent.click(screen.getByRole("button", { name: "1 Warnings" }));
    expect(await screen.findByRole("status", { name: "Loading issues" })).toBeTruthy();
  });
});
