import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { ReviewBarSlot } from "@/components/review/ReviewBarSlot";

const status = vi.hoisted(() => ({ value: { status: "loading" as "off" | "loading" | "ready" | "failed", retry: (() => {}) as () => void } }));
vi.mock("@/components/review/ReviewModeProvider", () => ({ useReviewModeStatus: () => status.value }));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams({ review: "1", base: "main", head: "ai-draft/enrichment-2026-12-04" }),
}));
vi.mock("next/dynamic", () => ({ default: () => () => <section aria-label="Review" data-testid="review-bar" /> }));

describe("review bar slot", () => {
  beforeEach(() => {
    status.value = { status: "loading", retry: vi.fn() };
  });

  it("holds the bar's place and says the review is loading", () => {
    const onHeightChange = vi.fn();
    render(<ReviewBarSlot onHeightChange={onHeightChange} />);
    const loading = screen.getByRole("status");
    expect(loading.getAttribute("aria-busy")).toBe("true");
    expect(loading.textContent).toContain("Loading review…");
    // The stand-in draws the bar's controls, off and out of reach, so the bar arrives without a jump.
    expect(loading.textContent).toContain("ai-draft/enrichment-2026-12-04 into main");
    expect(screen.queryAllByRole("button")).toHaveLength(0);
    expect(onHeightChange).toHaveBeenCalled();
  });

  it("offers Retry when the review code fails to load", () => {
    const retry = vi.fn();
    status.value = { status: "failed", retry };
    render(<ReviewBarSlot />);
    expect(screen.getByRole("alert").textContent).toBe("Review could not load. Check the connection, then retry.");
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(retry).toHaveBeenCalledOnce();
  });

  it("shows the bar once the review code is in place", () => {
    status.value = { status: "ready", retry: vi.fn() };
    render(<ReviewBarSlot />);
    expect(screen.getByTestId("review-bar")).toBeTruthy();
    expect(screen.queryByRole("status")).toBeNull();
  });
});
