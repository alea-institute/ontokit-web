import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HealthCheckPanel } from "@/components/editor/HealthCheckPanel";

const response = (data: unknown) => new Response(JSON.stringify(data), { status: 200, headers: { "Content-Type": "application/json" } });

beforeEach(() => {
  vi.stubGlobal("WebSocket", class { static OPEN = 1; static CONNECTING = 0; readyState = 0; close() {} });
  vi.stubGlobal("fetch", vi.fn(async (input: string) => {
    const { pathname } = new URL(input);
    if (pathname.endsWith("/lint/status")) return response({ last_run: null, total_issues: 1, warning_count: 1, error_count: 0, info_count: 0 });
    if (pathname.endsWith("/lint/issues")) return response({ items: [] });
    if (pathname.endsWith("/lint/config")) return response({ lint_level: 1, effective_rules: [] });
    if (pathname.endsWith("/lint/levels")) return response({ levels: [] });
    if (pathname.endsWith("/quality/issues")) return response({ issues: [], checked_at: "2026-09-26T00:00:00Z" });
    return response({ clusters: [] });
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const mount = () => render(<HealthCheckPanel projectId="p" accessToken="t" branch="main" canRunLint isOpen onClose={vi.fn()} />);

describe("health panel tabs for keyboards and screen readers", () => {
  it("names the tab list, says which tab is open, and ties the panel to it", async () => {
    mount();
    const list = screen.getByRole("tablist", { name: "Health checks" });
    expect(within(list).getAllByRole("tab").map((tab) => [tab.textContent, tab.getAttribute("aria-selected")]))
      .toEqual([["Lint", "true"], ["Consistency", "false"], ["Duplicates", "false"]]);
    expect(screen.getByRole("tabpanel", { name: "Lint" })).toBeTruthy();
    await userEvent.click(within(list).getByRole("tab", { name: "Consistency" }));
    const panel = screen.getByRole("tabpanel", { name: "Consistency" });
    expect(await within(panel).findByText("No consistency issues")).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Consistency" }).getAttribute("aria-controls")).toBe(panel.id);
  });

  it("moves between tabs with the arrow, Home, and End keys as one Tab stop", async () => {
    const user = userEvent.setup();
    mount();
    screen.getByRole("tab", { name: "Lint" }).focus();
    for (const [key, name] of [["{ArrowRight}", "Consistency"], ["{ArrowRight}", "Duplicates"], ["{ArrowRight}", "Lint"], ["{ArrowLeft}", "Duplicates"], ["{Home}", "Lint"], ["{End}", "Duplicates"]]) {
      await user.keyboard(key);
      const tab = screen.getByRole("tab", { name });
      expect(document.activeElement).toBe(tab);
      expect(tab.getAttribute("aria-selected")).toBe("true");
    }
    await user.tab();
    expect(document.activeElement?.getAttribute("role")).not.toBe("tab");
  });

  it("says which severity filter is on", async () => {
    mount();
    const total = await screen.findByRole("button", { name: "1 Total" });
    expect(total.getAttribute("aria-pressed")).toBe("true");
    await userEvent.click(screen.getByRole("button", { name: "1 Warnings" }));
    expect(screen.getByRole("button", { name: "1 Warnings" }).getAttribute("aria-pressed")).toBe("true");
    expect(total.getAttribute("aria-pressed")).toBe("false");
  });
});
