import { describe, expect, it, vi, beforeEach } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

let ReviewBarSlot: typeof import("@/components/review/ReviewBarSlot").ReviewBarSlot;

const status = vi.hoisted(() => ({ value: { status: "loading" as "off" | "loading" | "ready" | "failed", retry: (() => {}) as () => void } }));
vi.mock("@/components/review/ReviewModeProvider", () => ({ useReviewModeStatus: () => status.value }));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams({ review: "1", base: "main", head: "ai-draft/enrichment-2026-12-04" }),
}));
const bar = vi.hoisted(() => ({ release: undefined as (() => void) | undefined }));
vi.mock("@/components/review/ReviewBar", async () => {
  await new Promise<void>((resolve) => { bar.release = resolve; });
  return { ReviewBar: () => <section aria-label="Review" data-testid="review-bar" /> };
});

describe("review bar slot", () => {
  beforeEach(async () => {
    cleanup();
    vi.resetModules();
    bar.release = undefined;
    status.value = { status: "loading", retry: vi.fn() };
    ({ ReviewBarSlot } = await import("@/components/review/ReviewBarSlot"));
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

  it("keeps the height reserved while the bar's chunk loads, then shows the bar", async () => {
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(120);
    status.value = { status: "ready", retry: vi.fn() };
    const onHeightChange = vi.fn();
    render(<ReviewBarSlot onHeightChange={onHeightChange} />);
    // Ready, but the chunk is still loading: the stand-in stays and no height drop to 0 is reported.
    expect(screen.getByTestId("review-bar-loading")).toBeTruthy();
    await waitFor(() => expect(bar.release).toBeTypeOf("function"));
    expect(onHeightChange.mock.calls.map(([height]) => height)).toEqual([120]);
    await act(async () => { bar.release?.(); });
    expect(await screen.findByTestId("review-bar")).toBeTruthy();
    expect(screen.queryByRole("status")).toBeNull();
    vi.restoreAllMocks();
  });

  it("offers Retry when the bar's chunk fails to load, instead of throwing to the page", async () => {
    vi.doMock("@/components/review/ReviewBar", () => { throw new Error("chunk failed"); });
    const retry = vi.fn();
    status.value = { status: "ready", retry };
    render(<ReviewBarSlot />);
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe("Review could not load. Check the connection, then retry.");
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(retry).toHaveBeenCalledOnce();
  });
});
