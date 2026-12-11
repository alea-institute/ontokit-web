import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { viewerState, sessionState, routeState } = vi.hoisted(() => ({
  routeState: { compare: true, changes: true },
  viewerState: {
    canSuggest: true,
  },
  sessionState: {
    data: null as { accessToken?: string } | null,
    status: "unauthenticated" as "loading" | "authenticated" | "unauthenticated",
  },
}));

vi.mock("next-auth/react", () => ({
  useSession: () => sessionState,
  signIn: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useParams: () => ({ id: "proj-1" }),
  usePathname: () => "/projects/proj-1",
  useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/lib/hooks/useProject", () => ({
  useProject: () => ({
    project: { id: "proj-1", name: "Public ontology", source_file_path: "ontology.ttl" },
    isLoading: false,
    error: null,
    errorKind: null,
  }),
  derivePermissions: () => ({ canManage: false, hasOntology: true }),
}));

vi.mock("@/lib/hooks/useRouteCapabilities", () => ({
  useRouteCapabilities: () => routeState,
}));

vi.mock("@/lib/hooks/useTrustCapabilities", () => ({
  useTrustCapabilities: () => ({
    capabilities: {
      tier: "reviewer",
      can_suggest: true,
      can_mint_entities: true,
    },
  }),
}));

vi.mock("@/lib/hooks/useProjectViewer", () => ({
  useProjectViewer: () => ({
    project: { name: "Public ontology" },
    canManage: false,
    canSuggest: viewerState.canSuggest,
    hasValidAccess: false,
    nodes: [],
    totalClasses: 1,
    isTreeLoading: false,
    treeError: null,
    selectedIri: null,
    expandNode: vi.fn(),
    collapseNode: vi.fn(),
    selectNode: vi.fn(),
    navigateToNode: vi.fn(),
    collapseAll: vi.fn(),
    collapseOneLevel: vi.fn(),
    expandOneLevel: vi.fn(),
    expandAllFully: vi.fn(),
    hasExpandableNodes: false,
    hasExpandedNodes: false,
    isExpandingAll: false,
    selectedNodeFallback: null,
    sourceContent: "",
    setSourceContent: vi.fn(),
    isLoadingSource: false,
    sourceError: null,
    isPreloading: false,
    loadSourceContent: vi.fn(),
    sourceIriIndex: new Map(),
  }),
}));

vi.mock("@/lib/context/BranchContext", () => ({
  BranchProvider: ({ children }: { children: React.ReactNode }) => children,
  useBranch: () => ({ defaultBranch: "main", isLoading: false }),
}));

vi.mock("@/lib/context/ToastContext", () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn() }),
}));

vi.mock("@/components/layout/header", () => ({ Header: () => <header /> }));
vi.mock("@/components/editor/ModeSwitcher", () => ({ ModeSwitcher: () => null }));
vi.mock("@/components/editor/ShareButton", () => ({ ShareButton: () => null }));
vi.mock("@/components/projects/demo-project-entry", () => ({
  DemoProjectLink: ({ sourceProjectId }: { sourceProjectId: string }) => (
    <a href={`/projects/${sourceProjectId}-demo`}>Try demo marker</a>
  ),
}));
vi.mock("@/components/editor/standard/StandardEditorLayout", () => ({ StandardEditorLayout: () => null }));
vi.mock("@/components/editor/developer/DeveloperEditorLayout", () => ({ DeveloperEditorLayout: () => null }));
vi.mock("@/lib/stores/editorModeStore", () => ({ useEditorModeStore: () => "standard" }));
vi.mock("@/lib/stores/selectionStore", () => ({ useSelectionStore: () => vi.fn() }));

import ProjectViewerPage from "@/app/projects/[id]/page";

describe("Project viewer capability affordances", () => {
  beforeEach(() => {
    viewerState.canSuggest = true;
    routeState.compare = true;
    routeState.changes = true;
    sessionState.data = null;
    sessionState.status = "unauthenticated";
    vi.stubEnv("NEXT_PUBLIC_AUTH_MODE", "disabled");
  });

  it("renders the editor switcher for an anonymous auth-disabled principal with can_suggest", () => {
    render(<ProjectViewerPage />);

    expect(screen.getByRole("link", { name: "Editor" })).toBeDefined();
    expect(screen.getByRole("link", { name: "Try demo marker" }).getAttribute("href"))
      .toBe("/projects/proj-1-demo");
    expect(screen.queryByText("Sign in to edit")).toBeNull();
  });

  it("does not hide a public viewer behind loading session state when auth is disabled", () => {
    sessionState.status = "loading";

    render(<ProjectViewerPage />);

    expect(screen.getByRole("link", { name: "Try demo marker" })).toBeDefined();
  });

  it("shows the Changes and Compare links when the API has those routes", () => {
    render(<ProjectViewerPage />);

    expect(screen.getAllByRole("link", { name: "Changes" }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole("link", { name: "Compare" }).length).toBeGreaterThan(0);
  });

  it("hides the Changes and Compare links when the API lacks those routes", () => {
    routeState.compare = false;
    routeState.changes = false;

    render(<ProjectViewerPage />);

    expect(screen.queryByRole("link", { name: "Changes" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Compare" })).toBeNull();
  });
});
