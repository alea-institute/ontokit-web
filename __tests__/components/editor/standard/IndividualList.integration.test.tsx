import { useState } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IndividualList } from "@/components/editor/standard/IndividualList";

const fetchBoundary = vi.fn<typeof fetch>();
const alice = { iri: "https://example.test#Alice", label: "Alice", deprecated: false };
const bob = { iri: "https://example.test#Bob", label: "", deprecated: true };
const json = (results: unknown[]) => new Response(JSON.stringify({ results }), { status: 200 });
function Harness({ branch = "main", token = "fixture-token" }: { branch?: string; token?: string }) {
  const [selectedIri, onSelect] = useState<string | null>(null);
  return <IndividualList projectId="people" accessToken={token} branch={branch} selectedIri={selectedIri} onSelect={onSelect} />;
}
beforeEach(() => { HTMLElement.prototype.scrollIntoView = vi.fn(); fetchBoundary.mockReset(); vi.stubGlobal("fetch", fetchBoundary); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("individual list through the real API and entity tree", () => {
  it("selects returned individuals, including a deprecated individual with a fallback label", async () => {
    fetchBoundary.mockResolvedValue(json([alice, bob]));
    render(<Harness />);
    const aliceRow = await screen.findByRole("treeitem", { name: "Alice" });
    const bobRow = screen.getByRole("treeitem", { name: "Bob" });
    fireEvent.click(aliceRow);
    expect(aliceRow.getAttribute("aria-selected")).toBe("true");
    fireEvent.click(bobRow);
    expect(aliceRow.getAttribute("aria-selected")).toBe("false");
    expect(bobRow.getAttribute("aria-selected")).toBe("true");
    expect(bobRow.className).toContain("opacity-60");
    fireEvent.doubleClick(bobRow);
    expect(bobRow.hasAttribute("aria-expanded")).toBe(false);
    expect(fetchBoundary).toHaveBeenCalledTimes(1);
    const [input, init] = fetchBoundary.mock.calls[0];
    const url = new URL(String(input));
    expect(url.pathname).toBe("/api/v1/projects/people/ontology/search");
    expect(Object.fromEntries(url.searchParams)).toEqual({ q: "*", branch: "main", entity_types: "individual" });
    expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer fixture-token");
  });

  it.each(["success", "error"])("discards a late %s from the previous branch", async outcome => {
    let release!: (response: Response) => void;
    const pending = new Promise<Response>(resolve => { release = resolve; });
    fetchBoundary.mockReturnValueOnce(pending).mockResolvedValueOnce(json([bob]));
    const view = render(<Harness />);
    view.rerender(<Harness branch="review" />);
    await screen.findByRole("treeitem", { name: "Bob" });
    await act(async () => {
      release(outcome === "success" ? json([alice]) : new Response("Old branch failed", { status: 403 }));
    });
    expect(screen.queryByText("Alice")).toBeNull();
    expect(screen.queryByText("Old branch failed")).toBeNull();
    expect(screen.getByRole("treeitem", { name: "Bob" })).toBeDefined();
    expect(fetchBoundary.mock.calls.map(([url]) => new URL(String(url)).searchParams.get("branch"))).toEqual(["main", "review"]);
  });

  it("recovers from a rejected search to an empty branch and then a populated branch", async () => {
    fetchBoundary
      .mockResolvedValueOnce(new Response("Search unavailable", { status: 403 }))
      .mockResolvedValueOnce(json([]))
      .mockResolvedValueOnce(json([alice]));
    const view = render(<Harness />);
    await screen.findByText("Search unavailable");
    view.rerender(<Harness branch="empty" />);
    await screen.findByText("No individuals found in this ontology");
    expect(screen.queryByText("Search unavailable")).toBeNull();
    view.rerender(<Harness branch="populated" />);
    await screen.findByRole("treeitem", { name: "Alice" });
    expect(screen.queryByText("No individuals found in this ontology")).toBeNull();
  });

  it("opens an individual from the keyboard alone", async () => {
    fetchBoundary.mockResolvedValue(json([alice, bob]));
    render(<Harness />);
    const bobRow = await screen.findByRole("treeitem", { name: "Bob" });
    const tree = screen.getByRole("tree", { name: "Individuals" });
    await userEvent.tab();
    expect(document.activeElement).toBe(tree);
    await userEvent.keyboard("{ArrowDown}{ArrowDown}{Enter}");
    expect(bobRow.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(tree);
  });

  it("keeps the list on screen when the session token refreshes", async () => {
    fetchBoundary.mockImplementation(async () => json([alice, bob]));
    const view = render(<Harness />);
    const row = await screen.findByRole("treeitem", { name: "Alice" });
    view.rerender(<Harness token="refreshed-token" />);
    expect(row.isConnected).toBe(true);
  });

  it.each([
    { when: "failed before", early: true },
    { when: "is refused after", early: false },
  ])("loads again with the new token when the load $when the refresh", async ({ early }) => {
    let refuse!: (response: Response) => void;
    fetchBoundary.mockReturnValueOnce(new Promise(resolve => { refuse = resolve; })).mockImplementation(async () => json([alice]));
    const view = render(<Harness />);
    const answer = () => act(async () => { refuse(new Response("Token expired", { status: 403 })); });
    if (early) { await answer(); expect(screen.getByRole("alert")).toBeDefined(); }
    view.rerender(<Harness token="refreshed-token" />);
    if (!early) await answer();
    expect(await screen.findByRole("treeitem", { name: "Alice" })).toBeDefined();
    expect(new Headers(fetchBoundary.mock.calls.at(-1)![1]?.headers).get("Authorization")).toBe("Bearer refreshed-token");
  });

  it("keeps the list when the reload behind it fails, and drops it when access is refused", async () => {
    fetchBoundary.mockResolvedValueOnce(json([alice]))
      .mockResolvedValueOnce(new Response("Server problem", { status: 400 }))
      .mockResolvedValueOnce(new Response("No access", { status: 403 }));
    const view = render(<Harness />);
    await screen.findByRole("treeitem", { name: "Alice" });
    view.rerender(<Harness token="second-token" />);
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
    expect(fetchBoundary).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("treeitem", { name: "Alice" })).toBeDefined();
    expect(screen.queryByRole("alert")).toBeNull();
    view.rerender(<Harness token="third-token" />);
    expect((await screen.findByRole("alert")).textContent).toBe("No access");
    expect(screen.queryByRole("treeitem", { name: "Alice" })).toBeNull();
  });
});
