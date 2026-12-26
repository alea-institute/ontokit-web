import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ParentClassPicker } from "@/components/editor/ParentClassPicker";
import { updateClassInTurtle } from "@/lib/ontology/turtleClassUpdater";
import { parseBlockTriples } from "@/lib/ontology/turtleBlockParser";

const child = "https://example.test/Child";
const parent = "https://example.test/Parent";
const excluded = "https://example.test/Excluded";
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
let request: ReturnType<typeof vi.fn>;
let route: (url: URL) => Response | undefined;
beforeEach(() => {
  route = () => undefined;
  request = vi.fn(async (input: string, init: RequestInit) => {
    const url = new URL(input);
    expect(new Headers(init.headers).get("Authorization")).toBe("Bearer test-token");
    return route(url) ?? (url.pathname.endsWith("rank-suggestions") ? json([{ iri: parent, label: "Ranked parent", score: 0.91 }]) : json({ results: [parent, excluded].map(iri => ({ iri, label: "", entity_type: "class", deprecated: false })), total: 2 }));
  });
  vi.stubGlobal("fetch", request);
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
function mount() {
  let output = '@prefix ex: <https://example.test/> .\n@prefix owl: <http://www.w3.org/2002/07/owl#> .\n@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .\nex:Child a owl:Class .';
  const select = vi.fn((iri: string, _label: string) => { output = updateClassInTurtle(output, child, { labels: [], comments: [], parent_iris: [iri] }); });
  const close = vi.fn();
  const view = render(<ParentClassPicker projectId="parent-project" accessToken="test-token" branch="review" contextIri={child} excludeIris={[excluded]} onSelect={select} onClose={close} />);
  return { ...view, select, close, triples: () => parseBlockTriples(output, child) };
}
function search(query: string) { fireEvent.change(screen.getByPlaceholderText("Search for a class..."), { target: { value: query } }); }

describe("parent selection through search, ranking and Turtle persistence", () => {
  it.each(["Ranked parent", ""])("persists a ranked parent with label %j and excludes selected candidates from ranking", async (label) => {
    route = url => url.pathname.endsWith("rank-suggestions") ? json([{ iri: parent, label, score: 0.91 }]) : undefined;
    const view = mount(); search(" parent ");
    fireEvent.click(await screen.findByRole("button", { name: /91%/ }));
    expect(view.select).toHaveBeenCalledExactlyOnceWith(parent, label || "Parent");
    expect(view.close).toHaveBeenCalledOnce();
    expect(view.triples()).toContainEqual({ predicate: "http://www.w3.org/2000/01/rdf-schema#subClassOf", object: { type: "iri", value: parent } });
    const rank = request.mock.calls.find(([url]) => String(url).endsWith("rank-suggestions"))!;
    expect(JSON.parse(rank[1].body)).toEqual({ context_iri: child, candidates: [parent], relationship: "parent" });
    const query = new URL(request.mock.calls[0][0]);
    expect(query.searchParams.get("q")).toBe("parent");
    expect(query.searchParams.get("branch")).toBe("review");
  });

  it("recovers from a failed search on the next query", async () => {
    route = url => url.searchParams.get("q") === "denied" ? json({ detail: "Denied" }, 403) : undefined;
    const view = mount(); search("denied");
    await screen.findByText("The search failed, so matches may exist.");
    expect(screen.queryByText("No classes found")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Search again" }));
    expect(document.activeElement).toBe(screen.getByPlaceholderText("Search for a class..."));
    await screen.findByText("The search failed, so matches may exist.");
    expect(view.select).not.toHaveBeenCalled();
    search("parent");
    expect(await screen.findByRole("button", { name: /91%/ })).toBeDefined();
  });

  it("keeps unranked results selectable when ranking fails", async () => {
    route = url => url.pathname.endsWith("rank-suggestions") ? json({ detail: "Denied" }, 403) : undefined;
    const view = mount(); search("parent");
    fireEvent.click(await screen.findByRole("button", { name: /https:\/\/example.test\/Parent/ }));
    expect(view.select).toHaveBeenCalledExactlyOnceWith(parent, "Parent");
    expect(view.triples()).toContainEqual({ predicate: "http://www.w3.org/2000/01/rdf-schema#subClassOf", object: { type: "iri", value: parent } });
    expect(screen.queryByText("Suggested")).toBeNull();
  });

  it("offers no class that sits below the one being edited, however deep, and says why", async () => {
    // Child is above Middle, which is above Deep. Another parent of Deep sits elsewhere.
    const parents: Record<string, string[]> = { Child: ["Parent"], Middle: ["Child"], Deep: ["Other", "Middle"], Other: [], Parent: [] };
    const name = (url: URL) => decodeURIComponent(url.pathname).split("/").at(-1)!;
    route = url => {
      if (url.pathname.endsWith("/ontology/search")) return json({ results: ["Middle", "Deep", "Other", "Imported"].map(n => ({ iri: `https://example.test/${n}`, label: n, entity_type: "class", deprecated: false })), total: 4 });
      if (!url.pathname.includes("/ontology/classes/")) return undefined;
      expect(url.searchParams.get("branch")).toBe("review");
      const above = parents[name(url)];
      return above ? json({ parent_iris: above.map(n => `https://example.test/${n}`), child_count: 1 }) : json({ detail: "Not found" }, 404);
    };
    const view = mount(); search("e");
    for (const below of ["Middle", "Deep"]) {
      const row = await screen.findByRole("button", { name: new RegExp(`${below} Sits below this class, so it cannot be its parent`) }) as HTMLButtonElement;
      expect(row.disabled).toBe(true);
      fireEvent.click(row);
    }
    expect(view.select).not.toHaveBeenCalled();
    expect((screen.getByRole("button", { name: /Imported$/ }) as HTMLButtonElement).disabled).toBe(false);
    await screen.findByRole("button", { name: /91%/ });
    const rank = request.mock.calls.find(([url]) => String(url).endsWith("rank-suggestions"))!;
    expect(JSON.parse(rank[1].body).candidates).toEqual(["Other", "Imported"].map(n => `https://example.test/${n}`));
    const lookups = request.mock.calls.map(([url]) => new URL(String(url))).filter(url => url.pathname.includes("/ontology/classes/")).map(name);
    expect(lookups.length).toBe(new Set(lookups).size);
    fireEvent.click(screen.getByRole("button", { name: /Other$/ }));
    expect(view.select).toHaveBeenCalledExactlyOnceWith("https://example.test/Other", "Other");
  });

  it("looks up nothing but the class itself when it has no subclass", async () => {
    route = url => url.pathname.includes("/ontology/classes/") ? json({ parent_iris: [], child_count: 0 }) : undefined;
    mount(); search("parent");
    await screen.findByRole("button", { name: /91%/ });
    expect(request.mock.calls.filter(([url]) => String(url).includes("/ontology/classes/")).length).toBe(1);
  });

  it("offers nothing when it cannot tell what sits below the class", async () => {
    route = url => url.pathname.includes("/ontology/classes/") ? json({ detail: "Denied" }, 403) : undefined;
    mount(); search("parent");
    await screen.findByText("The search failed, so matches may exist.");
    expect(screen.queryByRole("button", { name: /Parent/ })).toBeNull();
  });

  it("settles every result, and the next search, from the short list of subclasses", async () => {
    const names = ["Below", ...Array.from({ length: 19 }, (_, i) => `Other${i}`)];
    route = url => {
      if (url.pathname.endsWith("/ontology/search")) return json({ results: names.map(n => ({ iri: `https://example.test/${n}`, label: `${n} for ${url.searchParams.get("q")}`, entity_type: "class", deprecated: false })), total: 20 });
      if (url.pathname.endsWith("/children")) return json({ nodes: [{ iri: "https://example.test/Below", label: "Below", child_count: 0 }], total_classes: 21 });
      return url.pathname.includes("/ontology/classes/") ? json({ parent_iris: decodeURIComponent(url.pathname).endsWith("/Below") ? [child] : [], child_count: 1 }) : undefined;
    };
    mount(); search("a");
    expect((await screen.findByRole("button", { name: /Below for a .*Sits below this class/ }) as HTMLButtonElement).disabled).toBe(true);
    search("ab");
    await screen.findByRole("button", { name: /Below for ab .*Sits below this class/ });
    expect(request.mock.calls.filter(([url]) => /\/ontology\/(classes|tree)\//.test(String(url)))).toHaveLength(2);
  });

  it("offers the classes it could check when one check fails, and checks that one again", async () => {
    let status = 403;
    route = url => {
      if (url.pathname.endsWith("/ontology/search")) return json({ results: ["Parent", "Other"].map(n => ({ iri: `https://example.test/${n}`, label: n, entity_type: "class", deprecated: false })), total: 2 });
      if (!url.pathname.includes("/ontology/classes/")) return undefined;
      return decodeURIComponent(url.pathname).endsWith("/Other") ? json({ parent_iris: [], child_count: 1 }, status) : json({ parent_iris: [], child_count: 1 });
    };
    const view = mount(); search("e");
    const other = await screen.findByRole("button", { name: /Other Could not check where this class sits/ }) as HTMLButtonElement;
    expect(other.disabled).toBe(true);
    expect((screen.getByRole("button", { name: /Parent$/ }) as HTMLButtonElement).disabled).toBe(false);
    expect(screen.getByRole("alert").textContent).toBe("Some classes could not be checked.");
    status = 200;
    const asked = () => request.mock.calls.filter(([url]) => String(url).includes("/ontology/classes/")).length;
    const before = asked();
    fireEvent.click(screen.getByRole("button", { name: "Search again" }));
    fireEvent.click(await screen.findByRole("button", { name: /Other$/ }));
    expect(asked()).toBe(before + 1);
    expect(view.select).toHaveBeenCalledExactlyOnceWith("https://example.test/Other", "Other");
  });

  it("cancels a queued search when unmounted before the debounce expires", async () => {
    vi.useFakeTimers();
    try {
      const view = mount(); search("parent"); view.unmount();
      await vi.advanceTimersByTimeAsync(350);
      expect(request).not.toHaveBeenCalled();
      expect(view.select).not.toHaveBeenCalled();
    } finally { vi.useRealTimers(); }
  });
});
