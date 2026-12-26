import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ToastContainer } from "@/components/ui/toast-container";
import { ToastProvider } from "@/lib/context/ToastContext";
import { useEditorModeStore } from "@/lib/stores/editorModeStore";
import { useSelectionStore } from "@/lib/stores/selectionStore";

const boundary = vi.hoisted(() => ({
  session: { data: null as null | { accessToken: string; user: { id?: string; email: string } }, status: "unauthenticated" },
  replace: vi.fn(), push: vi.fn(), signIn: vi.fn(),
  search: new URLSearchParams(),
}));
vi.mock("next-auth/react", () => ({ useSession: () => boundary.session, signIn: boundary.signIn, signOut: vi.fn() }));
vi.mock("next/navigation", () => ({
  useParams: () => ({ id: "route-project" }),
  useSearchParams: () => boundary.search,
  usePathname: () => "/projects/route-project",
  useRouter: () => ({ replace: boundary.replace, push: boundary.push }),
}));

vi.mock("@monaco-editor/react", () => ({
  loader: { config: vi.fn() },
  default: ({ value, options }: { value: string; options: { readOnly: boolean } }) => (
    <textarea aria-label="Turtle source boundary" value={value} readOnly={options.readOnly} />
  ),
}));
import ViewerPage from "@/app/projects/[id]/page";

// The page, its hooks, API client, stores, header and providers are real.
// HTTP, socket/worker/browser APIs, Monaco, and framework session/router are
// replaced at their boundaries; application orchestration stays real.
let projectResponse: object;
let projectStatus: number;
let client: QueryClient;
const originalSource = '@prefix ex: <https://example.test/> .\nex:Person a <http://www.w3.org/2002/07/owl#Class> .';
let sourceStatus: number;
let sourceContent: string;
let sourceGate: Promise<void> | undefined;
let treeStatus: number;
let branchesGate: Promise<void> | undefined;
let branchesStatus: number;
let ancestorStatus: number;
let emptyTree: boolean;
let searchResults: object[];

let unexpected: string[];
const requests: { path: string; method: string; search: string; authorization: string | null }[] = [];
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

function mount() {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(<ViewerPage />, { wrapper: ({ children }) => <QueryClientProvider client={client}><ToastProvider>{children}<ToastContainer /></ToastProvider></QueryClientProvider> });
}
function authenticate() {
  boundary.session = { data: { accessToken: "route-fixture-token", user: { email: "reader@example.test" } }, status: "authenticated" };
}

beforeEach(() => {
  vi.clearAllMocks();
  useSelectionStore.getState().clear();
  vi.stubEnv("NEXT_PUBLIC_AUTH_MODE", "required");
  vi.stubEnv("NEXT_PUBLIC_ZITADEL_CONFIGURED", "false");
  boundary.session = { data: null, status: "unauthenticated" };
  projectResponse = { id: "route-project", name: "Route ontology", source_file_path: null, user_role: "owner", is_public: false };
  projectStatus = 200;
  sourceStatus = 200;
  sourceContent = originalSource;
  sourceGate = undefined;
  branchesGate = undefined; branchesStatus = 200;
  treeStatus = 200; ancestorStatus = 200; emptyTree = false; searchResults = [];
  boundary.search = new URLSearchParams();
  useEditorModeStore.getState().setEditorMode("developer");
  unexpected = [];
  requests.length = 0;
  // No socket opens against a live service. The production hook still creates
  // and closes its connection when authenticated session state enables it.
  vi.stubGlobal("WebSocket", class { close() {} });
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("Worker", class { postMessage() {} terminate() {} });
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(String(input)).pathname;
    // The header asks the API which optional routes it has; an empty document means "assume all".
    if (path === "/openapi.json") return json({ paths: {} });
    requests.push({ path, method: init?.method ?? "GET", search: new URL(String(input)).search, authorization: new Headers(init?.headers).get("Authorization") });
    if (path === "/api/v1/projects") return json({ items: [], total: 0 });
    if (path.endsWith("/ontology/search")) return json({ results: searchResults, total: searchResults.length });
    if (path.endsWith("/references")) return json({ target_iri: "https://example.test/Person", total: 0, groups: [] });
    if (path.endsWith("/history")) return json({ entity_iri: "https://example.test/Person", total: 0, events: [] });
    if (path.endsWith("/similar")) return json([]);
    if (path.endsWith("/ancestors")) return ancestorStatus === 200 ? json({ nodes: [] }) : json({ detail: "Ancestors unavailable" }, ancestorStatus);
    if (path === "/api/v1/projects/route-project") return json(projectResponse, projectStatus);
    if (path.endsWith("/suggestions/capabilities")) return json({ tier: "reviewer", can_mint_entities: true, accepted_count: 0, promotion_threshold: 3 });
    if (path.endsWith("/ontology/tree")) return treeStatus === 200 ? json({ nodes: emptyTree ? [] : [{ iri: "https://example.test/Person", label: "Person", has_children: false, children_count: 0 }], total_classes: emptyTree ? 0 : 1 }) : json({ detail: "Tree unavailable" }, treeStatus);
    if (path.includes("/ontology/classes/")) return json({ iri: "https://example.test/Person", labels: [{ value: "Person", lang: "en" }], comments: [{ value: "A human being", lang: "en" }], parent_iris: [], parent_labels: {}, annotations: [], deprecated: false, equivalent_iris: [], disjoint_iris: [], child_count: 0, instance_count: 0, is_defined: true });
    if (path.endsWith("/pull-requests")) return json({ items: [], total: 0 });
    if (path.endsWith("/lint/status")) return json(null);
    if (path.endsWith("/llm/status")) return json({ configured: false });
    if (path === "/api/v1/pr-party/me") return json({ is_reviewer: false });
    if (path.endsWith("/suggestions/pending")) return json({ items: [] });
    if (path.endsWith("/branches")) {
      await branchesGate;
      if (branchesStatus !== 200) return json({ detail: "Branches unavailable" }, branchesStatus);
      return json({ items: [{ name: "main", is_current: true }], current_branch: "main", default_branch: "main" });
    }
    if (path.endsWith("/normalization/status")) return json({ needs_normalization: false });
    if (path.endsWith("/revisions/file")) {
      await sourceGate;
      return sourceStatus === 200 ? json({ content: sourceContent, revision: "base-commit", filename: "ontology.ttl" }) : new Response("Source unavailable", { status: sourceStatus });
    }
    if (path.endsWith("/remote-sync")) return json({ enabled: false });
    if (path.endsWith("/translation/config")) return json({ enabled: false, source_language: "en", language_tags: [] });
    if (path.endsWith("/translation/palette")) return json([]);
    if (path.endsWith("/translation/entity-state")) return json({ items: [] });
    if (path.endsWith("/lint/issues")) return json({ items: [], total: 0 });
    unexpected.push(path);
    return json({ detail: "Unexpected test request" }, 404);
  }));
});
afterEach(() => {
  cleanup();
  useSelectionStore.getState().clear();
  useEditorModeStore.getState().setEditorMode("standard");
  client?.clear();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  expect(unexpected).toEqual([]);
});

describe("Project viewer route through real providers and API", () => {
  it("copies the known ontology path from the read-only entity preview", async () => {
    const original = Object.getOwnPropertyDescriptor(navigator, "clipboard");
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    try {
      projectResponse = { ...projectResponse, source_file_path: "ontology.ttl", git_ontology_path: "sources/folio.ttl", user_role: null, is_public: true };
      mount(); fireEvent.click(await screen.findByText("Person"));
      fireEvent.mouseDown(screen.getByRole("tab", { name: "Entity source" }), { button: 0, ctrlKey: false });
      fireEvent.click(await screen.findByRole("button", { name: "Copy snippet" }));
      await screen.findByText("Snippet copied");
      expect(writeText).toHaveBeenCalledWith('# File: sources/folio.ttl, line 2\nex:Person a <http://www.w3.org/2002/07/owl#Class> .');
      expect(requests.every(request => request.method === "GET")).toBe(true);
    } finally {
      if (original) Object.defineProperty(navigator, "clipboard", original);
      else Reflect.deleteProperty(navigator, "clipboard");
    }
  });

  it("recognizes a successfully loaded empty source in the read-only preview", async () => {
    sourceContent = "";
    projectResponse = { ...projectResponse, source_file_path: "ontology.ttl", git_ontology_path: "ontology.ttl", user_role: null, is_public: true };
    mount(); fireEvent.click(await screen.findByText("Person"));
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Entity source" }), { button: 0, ctrlKey: false });
    await screen.findByText("No direct statements available");
    expect(requests.filter(request => request.path.endsWith("/revisions/file"))).toHaveLength(1);
    expect(screen.queryByRole("button", { name: "Copy snippet" })).toBeNull();
  });

  it("shows a private project sign-in action after an anonymous 403", async () => {
    // Required mode always runs with a provider (lib/env.ts enforces it).
    vi.stubEnv("NEXT_PUBLIC_ZITADEL_CONFIGURED", "true");
    projectStatus = 403;
    mount();
    await screen.findByRole("heading", { name: "This is a private project. Sign in to request access." });
    fireEvent.click(screen.getByRole("button", { name: "Sign In" }));
    expect(boundary.signIn).toHaveBeenCalledWith("zitadel");
  });
  it("shows authenticated denial without the private-project sign-in action", async () => {
    authenticate(); projectStatus = 403; mount();
    await screen.findByRole("heading", { name: "You don't have access to this project" });
    expect(screen.queryByRole("button", { name: "Sign In" })).toBeNull();
    expect(requests[0].authorization).toBe("Bearer route-fixture-token");
  });
  it("renders a not-found return path for a missing project", async () => {
    projectStatus = 404; mount();
    await screen.findByRole("heading", { name: "Project not found" });
    expect(screen.getByRole("link", { name: "Back to projects" }).getAttribute("href")).toBe("/");
  });
  it("offers the settings import path only to an authenticated owner of an empty project", async () => {
    authenticate(); mount();
    await screen.findByRole("heading", { name: "No Ontology File" });
    expect(screen.getByRole("link", { name: "Go to Settings" }).getAttribute("href")).toBe("/projects/route-project/settings");
    expect(screen.getByTitle("Project settings")).toBeTruthy();
  });
  it("keeps the anonymous empty-project view free of management controls", async () => {
    projectResponse = { ...projectResponse, is_public: true, user_role: null }; mount();
    await screen.findByRole("heading", { name: "No Ontology File" });
    expect(screen.queryByTitle("Project settings")).toBeNull();
    expect(screen.queryByRole("link", { name: "Go to Settings" })).toBeNull();
  });
  it("waits for required session resolution even after project data arrives", async () => {
    boundary.session.status = "loading"; mount();
    await waitFor(() => expect(client.getQueryData(["project", "route-project", false])).toEqual(projectResponse));
    expect(screen.queryByText("No Ontology File")).toBeNull();
  });
  it("allows disabled-auth loading sessions to read a public project", async () => {
    vi.stubEnv("NEXT_PUBLIC_AUTH_MODE", "disabled"); boundary.session.status = "loading";
    projectResponse = { ...projectResponse, is_public: true, user_role: null }; mount();
    await screen.findByRole("heading", { name: "No Ontology File" });
    expect(requests[0].authorization).toBeNull();
  });
  it("loads the default branch source into a read-only real editor for an owner", async () => {
    authenticate(); projectResponse = { ...projectResponse, source_file_path: "ontology.ttl" }; mount();
    fireEvent.click(await screen.findByRole("button", { name: "Source" }));
    const input = await screen.findByRole("textbox", { name: "Turtle source boundary" });
    await waitFor(() => expect((input as HTMLTextAreaElement).value).toBe(originalSource));
    expect((input as HTMLTextAreaElement).readOnly).toBe(true);
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
    expect(requests.find(r => r.path.endsWith("/revisions/file"))?.search).toContain("version=main");
    expect(useSelectionStore.getState().mode).toBe("viewer");
  });
  it("keeps a pending source request in its loading state until the transport resolves", async () => {
    let release!: () => void;
    sourceGate = new Promise<void>(resolve => { release = resolve; });
    projectResponse = { ...projectResponse, source_file_path: "ontology.ttl" }; mount();
    fireEvent.click(await screen.findByRole("button", { name: "Source" }));
    await screen.findByText("Loading source...");
    expect(screen.queryByRole("textbox", { name: "Turtle source boundary" })).toBeNull();
    await act(async () => release());
    await waitFor(() => expect((screen.getByRole("textbox", { name: "Turtle source boundary" }) as HTMLTextAreaElement).value).toBe(originalSource));
  });
  it("recovers an explicit source read failure through the real retry action", async () => {
    sourceStatus = 403; projectResponse = { ...projectResponse, source_file_path: "ontology.ttl", user_role: null, is_public: true }; mount();
    fireEvent.click(await screen.findByRole("button", { name: "Source" }));
    await screen.findByRole("heading", { name: "Failed to load source" });
    expect(screen.getByText("Source unavailable")).toBeTruthy();
    sourceStatus = 200; fireEvent.click(screen.getByRole("button", { name: "Try Again" }));
    await waitFor(() => expect((screen.getByRole("textbox", { name: "Turtle source boundary" }) as HTMLTextAreaElement).value).toBe(originalSource));
    expect(requests.filter(r => r.path.endsWith("/revisions/file"))).toHaveLength(2);
  });
  it("selects a visible class and renders its read-only detail through the real tree and API", async () => {
    projectResponse = { ...projectResponse, source_file_path: "ontology.ttl", user_role: null, is_public: true }; mount();
    await waitFor(() => expect(requests.some(r => r.path.endsWith("/ontology/tree") && r.search.includes("branch=main"))).toBe(true));
    fireEvent.click(await screen.findByText("Person"));
    await screen.findByText("A human being");
    expect(requests.some(r => r.path.includes("/ontology/classes/") && r.search.includes("branch=main"))).toBe(true);
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
    expect(useSelectionStore.getState().mode).toBe("viewer");
  });
  it("loads the tree once, after the branch is known", async () => {
    let release!: () => void;
    branchesGate = new Promise<void>(resolve => { release = resolve; });
    projectResponse = { ...projectResponse, source_file_path: "ontology.ttl", user_role: null, is_public: true }; mount();
    await waitFor(() => expect(requests.some(r => r.path.endsWith("/branches"))).toBe(true));
    await act(async () => release());
    await screen.findByRole("treeitem", { name: "Person" });
    expect(requests.filter(r => r.path.endsWith("/ontology/tree")).map(r => r.search)).toEqual(["?branch=main"]);
  });
  it("still shows the tree when the branch list cannot be read", async () => {
    branchesStatus = 404;
    projectResponse = { ...projectResponse, source_file_path: "ontology.ttl", user_role: null, is_public: true }; mount();
    expect(await screen.findByRole("treeitem", { name: "Person" })).toBeTruthy();
  });
  it("surfaces a failed tree request without losing project navigation", async () => {
    treeStatus = 403; projectResponse = { ...projectResponse, source_file_path: "ontology.ttl" }; mount();
    await screen.findByText(/Tree unavailable/);
    expect(screen.getByTitle("Project dashboard")).toBeTruthy();
  });
  it("restores a cold class URL after the default branch finishes loading", async () => {
    projectResponse = { ...projectResponse, source_file_path: "ontology.ttl", user_role: null, is_public: true };
    boundary.search = new URLSearchParams({ classIri: "https://example.test/Person" });
    mount();
    await screen.findByText("A human being");
    expect(useSelectionStore.getState().iri).toBe("https://example.test/Person");
  });

  it("keeps the selected class when the URL catches up without fetching its ancestors again", async () => {
    projectResponse = { ...projectResponse, source_file_path: "ontology.ttl", user_role: null, is_public: true };
    const view = mount();
    await waitFor(() => expect(requests.some(r => r.path.endsWith("/ontology/tree") && r.search === "?branch=main")).toBe(true));
    fireEvent.click(await screen.findByRole("treeitem", { name: "Person" }));
    await screen.findByText("A human being");
    expect(useSelectionStore.getState().iri).toBe("https://example.test/Person");
    const ancestors = requests.filter(r => r.path.endsWith("/ancestors")).length;
    boundary.search = new URLSearchParams({ classIri: "https://example.test/Person" });
    view.rerender(<ViewerPage />);
    await screen.findByText("A human being");
    expect(requests.filter(r => r.path.endsWith("/ancestors"))).toHaveLength(ancestors);
    expect(useSelectionStore.getState().iri).toBe("https://example.test/Person");
  });

  it.each([200, 403])("restores a changed URL after branch loading with ancestor status %i", async status => {
    ancestorStatus = status;
    projectResponse = { ...projectResponse, source_file_path: "ontology.ttl", user_role: null, is_public: true };
    const view = mount();
    await waitFor(() => expect(requests.some(r => r.path.endsWith("/ontology/tree") && r.search === "?branch=main")).toBe(true));
    await screen.findByText("Person");
    boundary.search = new URLSearchParams({ classIri: "https://example.test/Person" });
    view.rerender(<ViewerPage />);
    await waitFor(() => expect(requests.some(r => r.path.endsWith("/ancestors")), JSON.stringify(requests)).toBe(true));
    await screen.findByText("A human being");
    expect(requests.filter(r => r.path.endsWith("/ancestors"))).toHaveLength(1);
    expect(requests.find(r => r.path.endsWith("/ancestors"))?.search).toBe("?branch=main");
    expect(useSelectionStore.getState().iri).toBe("https://example.test/Person");
    // A parent rerender must not consume the unchanged URL again.
    view.rerender(<ViewerPage />);
    await screen.findByText("A human being");
    expect(requests.filter(r => r.path.endsWith("/ancestors"))).toHaveLength(1);
  });

  it("waits for a nonempty tree before attempting URL selection", async () => {
    emptyTree = true;
    boundary.search = new URLSearchParams({ classIri: "https://example.test/Missing" });
    projectResponse = { ...projectResponse, source_file_path: "ontology.ttl", user_role: null, is_public: true };
    mount();
    await screen.findByText("No classes found in this ontology");
    expect(requests.some(r => r.path.endsWith("/ancestors"))).toBe(false);
    expect(requests.some(r => r.path.includes("/ontology/classes/"))).toBe(false);
  });

  it.each([false, true])("reports clipboard completion from the read-only class detail (failure: %s)", async failure => {
    const original = Object.getOwnPropertyDescriptor(navigator, "clipboard");
    const writeText = failure ? vi.fn().mockRejectedValue(new Error("Clipboard denied")) : vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    try {
      projectResponse = { ...projectResponse, source_file_path: "ontology.ttl", user_role: null, is_public: true };
      mount(); fireEvent.click(await screen.findByText("Person"));
      await screen.findByText("A human being");
      fireEvent.click(screen.getByTitle("Copy IRI"));
      await screen.findByText(failure ? "Failed to copy IRI" : "IRI copied to clipboard");
      expect(writeText).toHaveBeenCalledWith("https://example.test/Person");
      expect(requests.every(r => r.method === "GET")).toBe(true);
    } finally {
      if (original) Object.defineProperty(navigator, "clipboard", original);
      else Reflect.deleteProperty(navigator, "clipboard");
    }
  });

  it("offers authentication from a public ontology without leaving the viewer first", async () => {
    vi.stubEnv("NEXT_PUBLIC_ZITADEL_CONFIGURED", "true");
    projectResponse = { ...projectResponse, source_file_path: "ontology.ttl", user_role: null, is_public: true };
    mount(); await screen.findByText("Person");
    fireEvent.click(await screen.findByRole("button", { name: "Sign in to edit" }));
    expect(boundary.signIn).toHaveBeenCalledWith("zitadel");
    expect(requests.every(r => r.method === "GET")).toBe(true);
  });

  it.each([
    ["property", "propertyIri", "ObjectProperty"],
    ["individual", "individualIri", "NamedIndividual"],
  ])("restores a %s URL into its real tab and source-derived detail", async (entityType, param, owlType) => {
    const target = "https://example.test/Linked";
    sourceContent = originalSource + '\n<https://example.test/Linked> a <http://www.w3.org/2002/07/owl#' + owlType + '> ;\n<http://www.w3.org/2000/01/rdf-schema#label> "Linked entity"@en ;\n<http://www.w3.org/2000/01/rdf-schema#comment> "Linked entity description"@en .';
    searchResults = [{ iri: target, label: "Linked entity", entity_type: entityType, property_kind: "object" }];
    projectResponse = { ...projectResponse, source_file_path: "ontology.ttl", user_role: null, is_public: true };
    const view = mount();
    await waitFor(() => expect(requests.some(r => r.path.endsWith("/ontology/tree") && r.search === "?branch=main")).toBe(true));
    await act(async () => { fireEvent.mouseEnter(screen.getByRole("button", { name: "Source" })); });
    boundary.search = new URLSearchParams({ [param]: target });
    view.rerender(<ViewerPage />);
    await screen.findByText("Linked entity description");
    expect(useSelectionStore.getState()).toMatchObject({ iri: target, type: entityType, mode: "viewer" });
    expect(requests.some(r => r.path.endsWith("/ontology/search") && new URLSearchParams(r.search).get("entity_types") === entityType)).toBe(true);
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
  });

  it("keeps the private-project Sign In action in optional mode with a provider", async () => {
    vi.stubEnv("NEXT_PUBLIC_AUTH_MODE", "optional"); vi.stubEnv("NEXT_PUBLIC_ZITADEL_CONFIGURED", "true");
    projectStatus = 403; mount();
    await screen.findByRole("heading", { name: "This is a private project. Sign in to request access." });
    fireEvent.click(screen.getByRole("button", { name: "Sign In" }));
    expect(boundary.signIn).toHaveBeenCalledWith("zitadel");
  });

  it.each([
    ["optional", "false"],
    ["disabled", "false"],
    ["disabled", "true"],
  ])("explains unavailable sign-in on a private-project denial in %s mode (provider flag %s)", async (mode, configured) => {
    vi.stubEnv("NEXT_PUBLIC_AUTH_MODE", mode); vi.stubEnv("NEXT_PUBLIC_ZITADEL_CONFIGURED", configured);
    projectStatus = 403; mount();
    await screen.findByRole("heading", { name: "This is a private project" });
    expect(screen.queryByText(/Sign in to request access/)).toBeNull();
    expect(screen.getByText("Sign-in is unavailable in this configuration, so private projects can't be opened here.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /sign in/i })).toBeNull();
    expect(screen.getByRole("link", { name: "Back to Projects" }).getAttribute("href")).toBe("/");
    expect(boundary.signIn).not.toHaveBeenCalled();
  });

  it.each([
    ["optional", "false"],
    ["disabled", "true"],
  ])("replaces the viewer's Sign in to edit action with a read-only note in %s mode (provider flag %s)", async (mode, configured) => {
    vi.stubEnv("NEXT_PUBLIC_AUTH_MODE", mode); vi.stubEnv("NEXT_PUBLIC_ZITADEL_CONFIGURED", configured);
    projectResponse = { ...projectResponse, source_file_path: "ontology.ttl", user_role: null, is_public: true };
    mount(); await screen.findByText("Person");
    expect(screen.queryByRole("button", { name: /sign in/i })).toBeNull();
    expect(screen.getByTestId("viewer-sign-in-unavailable").textContent).toBe("Read-only — sign-in is unavailable in this configuration");
    expect(screen.getByTestId("viewer-sign-in-unavailable").getAttribute("title")).toBe("Sign-in is unavailable in this configuration.");
    expect(boundary.signIn).not.toHaveBeenCalled();
  });

  it.each([
    ["standard", "Properties"], ["standard", "Individuals"],
    ["developer", "Properties"], ["developer", "Individuals"],
  ] as const)("starts the %s %s list over when the session changes to someone else", async (mode, tab) => {
    boundary.session = { data: { accessToken: "first-token", user: { id: "first", email: "first@example.test" } }, status: "authenticated" };
    projectResponse = { ...projectResponse, source_file_path: "ontology.ttl", git_ontology_path: "ontology.ttl" };
    searchResults = [{ iri: "https://example.test/Entry", label: "First reader's entry", entity_type: tab === "Properties" ? "property" : "individual", property_kind: "object" }];
    useEditorModeStore.getState().setEditorMode(mode);
    const view = mount(); await screen.findByText("Person");
    fireEvent.click(screen.getByRole("button", { name: tab }));
    await screen.findByText("First reader's entry");

    const answer = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (input, init) =>
      String(input).includes("/ontology/search") ? json({ detail: "Search unavailable" }, 400) : answer(input, init));
    boundary.session = { data: { accessToken: "second-token", user: { id: "second", email: "second@example.test" } }, status: "authenticated" };
    view.rerender(<ViewerPage />);
    expect(screen.queryByText("First reader's entry")).toBeNull();
    expect(await screen.findByText("Search unavailable")).toBeDefined();
    expect(screen.queryByText("First reader's entry")).toBeNull();
  });

  // Disabled-mode anonymous roles must not expose settings or import actions.
  it("offers a tokenless owner no settings links in disabled mode", async () => {
    vi.stubEnv("NEXT_PUBLIC_AUTH_MODE", "disabled");
    const view = mount();
    await screen.findByRole("heading", { name: "No Ontology File" });
    expect(screen.queryByTitle("Project settings")).toBeNull();
    expect(screen.queryByRole("link", { name: "Go to Settings" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Import a new project" })).toBeNull();
    view.unmount(); client.clear();
    projectResponse = { ...projectResponse, source_file_path: "ontology.ttl" };
    mount(); await screen.findByText("Person");
    expect(screen.queryByTitle("Project settings")).toBeNull();
  });

  it.each([
    { when: "the class list fails to load", status: 503, shown: null },
    { when: "one class loads", status: 200, shown: "1 class" },
  ])("counts classes only when it knows how many there are: $when", async ({ status, shown }) => {
    authenticate(); projectResponse = { ...projectResponse, source_file_path: "ontology.ttl", git_ontology_path: "ontology.ttl" };
    useEditorModeStore.getState().setEditorMode("standard"); treeStatus = status;
    mount();
    if (status === 200) await screen.findByRole("treeitem", { name: /Person/ });
    else await screen.findByText("Tree unavailable", undefined, { timeout: 8000 });
    expect(screen.queryByText(/^\d+ class(es)?$/)?.textContent ?? null).toBe(shown);
  }, 15_000);
});
