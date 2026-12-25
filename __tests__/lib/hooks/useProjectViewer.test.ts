import { describe, expect, it, vi, beforeEach } from "vitest";
import { renderHook, waitFor, act } from "@testing-library/react";
import type { Project } from "@/lib/api/projects";

// --- Mocks ---

const mockUseProject = vi.fn();
const mockDerivePermissions = vi.fn();

vi.mock("@/lib/hooks/useProject", () => ({
  useProject: (...args: unknown[]) => mockUseProject(...args),
  derivePermissions: (...args: unknown[]) => mockDerivePermissions(...args),
}));

vi.mock("@/lib/hooks/useOntologyTree", () => ({
  useOntologyTree: vi.fn().mockReturnValue({
    nodes: [],
    totalClasses: 0,
    isLoading: false,
    error: null,
    selectedIri: null,
    loadRootClasses: vi.fn(),
    expandNode: vi.fn(),
    collapseNode: vi.fn(),
    selectNode: vi.fn(),
    navigateToNode: vi.fn(),
    addOptimisticNode: vi.fn(),
    removeOptimisticNode: vi.fn(),
    updateNodeLabel: vi.fn(),
    collapseAll: vi.fn(),
    collapseOneLevel: vi.fn(),
    expandOneLevel: vi.fn(),
    expandAllFully: vi.fn(),
    hasExpandableNodes: false,
    hasExpandedNodes: false,
    isExpandingAll: false,
    reparentOptimistic: vi.fn(),
    rollbackReparent: vi.fn(),
  }),
}));

vi.mock("@/lib/hooks/useCollaborationStatus", () => ({
  useCollaborationStatus: vi.fn().mockReturnValue({
    status: "disconnected",
    endpoint: "",
    purpose: "",
  }),
}));

// Mock the new React Query hooks used by useProjectViewer
const mockUseOpenPRCount = vi.fn();
const mockUseLintSummary = vi.fn();
const mockUseNormalizationStatus = vi.fn();
const mockUsePendingSuggestionCount = vi.fn();

vi.mock("@/lib/hooks/useOpenPRCount", () => ({
  useOpenPRCount: (...args: unknown[]) => mockUseOpenPRCount(...args),
}));

vi.mock("@/lib/hooks/useLintSummary", () => ({
  useLintSummary: (...args: unknown[]) => mockUseLintSummary(...args),
}));

vi.mock("@/lib/hooks/useNormalizationStatus", () => ({
  useNormalizationStatus: (...args: unknown[]) => mockUseNormalizationStatus(...args),
}));

vi.mock("@/lib/hooks/usePendingSuggestionCount", () => ({
  usePendingSuggestionCount: (...args: unknown[]) => mockUsePendingSuggestionCount(...args),
}));

vi.mock("@/lib/api/revisions", () => ({
  revisionsApi: {
    getFileAtVersion: vi.fn().mockResolvedValue({
      project_id: "p1",
      version: "main",
      revision: "revision-1",
      filename: "ontology.ttl",
      content: "@prefix ex: <http://example.org/> .\nex:A a owl:Class .",
    }),
  },
}));

import { useProjectViewer } from "@/lib/hooks/useProjectViewer";
import { revisionsApi, type RevisionFileResponse } from "@/lib/api/revisions";
import { useOntologyTree } from "@/lib/hooks/useOntologyTree";

function makeProject(overrides?: Partial<Project>): Project {
  return {
    id: "p1",
    name: "Test Ontology",
    is_public: true,
    owner_id: "u1",
    created_at: "2025-01-01T00:00:00Z",
    member_count: 1,
    source_file_path: "ontology.ttl",
    git_ontology_path: "ontology.ttl",
    user_role: "editor",
    ...overrides,
  } as Project;
}

function defaultPermissions(overrides?: Record<string, unknown>) {
  return {
    canManage: false,
    canEdit: true,
    canSuggest: true,
    isSuggester: false,
    isSuggestionMode: false,
    hasValidAccess: true,
    hasOntology: true,
    hasExplicitRole: true,
    ...overrides,
  };
}

describe("useProjectViewer", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    mockUseProject.mockReturnValue({
      project: null,
      isLoading: true,
      error: null,
      errorKind: null,
    });
    mockDerivePermissions.mockReturnValue(defaultPermissions());

    // Default mock return values for React Query hooks
    mockUseOpenPRCount.mockReturnValue({ data: 3 });
    mockUseLintSummary.mockReturnValue({
      data: {
        project_id: "p1",
        last_run: null,
        error_count: 1,
        warning_count: 2,
        info_count: 0,
        total_issues: 3,
      },
    });
    mockUseNormalizationStatus.mockReturnValue({
      data: {
        needs_normalization: false,
        last_run: null,
        last_run_id: null,
        last_check: null,
        preview_report: null,
        checking: false,
        error: null,
      },
    });
    mockUsePendingSuggestionCount.mockReturnValue({ data: 1 });
  });

  it("returns loading state initially", () => {
    const { result } = renderHook(() =>
      useProjectViewer({
        projectId: "p1",
        accessToken: "tok",
        sessionStatus: "authenticated",
        activeBranch: "main",
      })
    );

    expect(result.current.isLoading).toBe(true);
    expect(result.current.project).toBeNull();
  });

  it("propagates project data once loaded", async () => {
    const project = makeProject();
    mockUseProject.mockReturnValue({
      project,
      isLoading: false,
      error: null,
      errorKind: null,
    });

    const { result } = renderHook(() =>
      useProjectViewer({
        projectId: "p1",
        accessToken: "tok",
        sessionStatus: "authenticated",
        activeBranch: "main",
      })
    );

    expect(result.current.project).toBe(project);
    expect(result.current.isLoading).toBe(false);
    expect(result.current.error).toBeNull();
  });

  it("propagates error state", () => {
    mockUseProject.mockReturnValue({
      project: null,
      isLoading: false,
      error: "Not found",
      errorKind: "not-found",
    });

    const { result } = renderHook(() =>
      useProjectViewer({
        projectId: "p1",
        accessToken: "tok",
        sessionStatus: "authenticated",
        activeBranch: "main",
      })
    );

    expect(result.current.error).toBe("Not found");
    expect(result.current.errorKind).toBe("not-found");
  });

  it("passes through permission flags from derivePermissions", () => {
    const project = makeProject();
    mockUseProject.mockReturnValue({
      project,
      isLoading: false,
      error: null,
      errorKind: null,
    });
    mockDerivePermissions.mockReturnValue(
      defaultPermissions({ canManage: true, canEdit: true })
    );

    const { result } = renderHook(() =>
      useProjectViewer({
        projectId: "p1",
        accessToken: "tok",
        sessionStatus: "authenticated",
        activeBranch: "main",
      })
    );

    expect(result.current.canManage).toBe(true);
    expect(result.current.canEdit).toBe(true);
    expect(result.current.hasOntology).toBe(true);
  });

  it("overrides hasValidAccess based on sessionStatus", () => {
    const project = makeProject();
    mockUseProject.mockReturnValue({
      project,
      isLoading: false,
      error: null,
      errorKind: null,
    });
    mockDerivePermissions.mockReturnValue(
      defaultPermissions({ hasValidAccess: true })
    );

    // Unauthenticated session means hasValidAccess should be false
    const { result } = renderHook(() =>
      useProjectViewer({
        projectId: "p1",
        accessToken: undefined,
        sessionStatus: "unauthenticated",
        activeBranch: "main",
      })
    );

    expect(result.current.hasValidAccess).toBe(false);
  });

  it.each([
    ["disabled", true, false],
    ["disabled", false, false],
    ["optional", true, false],
    ["required", true, false],
  ] as const)("in %s mode with derived write access %s reports hasValidAccess %s for a tokenless session", (mode, derived, expected) => {
    vi.stubEnv("NEXT_PUBLIC_AUTH_MODE", mode);
    try {
      mockUseProject.mockReturnValue({ project: makeProject(), isLoading: false, error: null, errorKind: null });
      mockDerivePermissions.mockReturnValue(defaultPermissions({ hasValidAccess: derived }));
      const { result } = renderHook(() =>
        useProjectViewer({ projectId: "p1", accessToken: undefined, sessionStatus: "unauthenticated", activeBranch: "main" })
      );
      expect(result.current.hasValidAccess).toBe(expected);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("returns secondary data (openPRCount, lintSummary) from React Query hooks", () => {
    const project = makeProject();
    mockUseProject.mockReturnValue({
      project,
      isLoading: false,
      error: null,
      errorKind: null,
    });

    const { result } = renderHook(() =>
      useProjectViewer({
        projectId: "p1",
        accessToken: "tok",
        sessionStatus: "authenticated",
        activeBranch: "main",
      })
    );

    expect(result.current.openPRCount).toBe(3);
    expect(result.current.lintSummary).not.toBeNull();
    expect(result.current.lintSummary?.total_issues).toBe(3);

    // Verify hooks were called with correct args
    expect(mockUseOpenPRCount).toHaveBeenCalledWith("p1", "tok");
    expect(mockUseLintSummary).toHaveBeenCalledWith("p1", "tok");
  });

  it("passes normalization status from React Query hook", () => {
    const project = makeProject({ source_file_path: "ont.ttl" });
    mockUseProject.mockReturnValue({
      project,
      isLoading: false,
      error: null,
      errorKind: null,
    });

    const { result } = renderHook(() =>
      useProjectViewer({
        projectId: "p1",
        accessToken: "tok",
        sessionStatus: "authenticated",
        activeBranch: "main",
      })
    );

    expect(result.current.normalizationStatus).not.toBeNull();
    // Verify the hook was called with enabled based on source_file_path
    expect(mockUseNormalizationStatus).toHaveBeenCalledWith(
      "p1",
      "tok",
      { enabled: true },
    );
  });

  it("disables normalization status hook when no source_file_path", () => {
    const project = makeProject({ source_file_path: undefined });
    mockUseProject.mockReturnValue({
      project,
      isLoading: false,
      error: null,
      errorKind: null,
    });
    mockDerivePermissions.mockReturnValue(defaultPermissions({ hasOntology: false }));
    mockUseNormalizationStatus.mockReturnValue({ data: undefined });

    renderHook(() =>
      useProjectViewer({
        projectId: "p1",
        accessToken: "tok",
        sessionStatus: "authenticated",
        activeBranch: "main",
      })
    );

    // Hook should be called with enabled: false (no source_file_path)
    expect(mockUseNormalizationStatus).toHaveBeenCalledWith(
      "p1",
      "tok",
      { enabled: false },
    );
  });

  it("returns pending suggestion count from React Query hook when canEdit", () => {
    const project = makeProject();
    mockUseProject.mockReturnValue({
      project,
      isLoading: false,
      error: null,
      errorKind: null,
    });
    mockDerivePermissions.mockReturnValue(defaultPermissions({ canEdit: true }));

    const { result } = renderHook(() =>
      useProjectViewer({
        projectId: "p1",
        accessToken: "tok",
        sessionStatus: "authenticated",
        activeBranch: "main",
      })
    );

    expect(result.current.pendingSuggestionCount).toBe(1);
    expect(mockUsePendingSuggestionCount).toHaveBeenCalledWith(
      "p1",
      "tok",
      { enabled: true },
    );
  });

  it("disables suggestion count hook when canEdit is false", () => {
    const project = makeProject();
    mockUseProject.mockReturnValue({
      project,
      isLoading: false,
      error: null,
      errorKind: null,
    });
    mockDerivePermissions.mockReturnValue(defaultPermissions({ canEdit: false }));
    mockUsePendingSuggestionCount.mockReturnValue({ data: undefined });

    renderHook(() =>
      useProjectViewer({
        projectId: "p1",
        accessToken: "tok",
        sessionStatus: "authenticated",
        activeBranch: "main",
      })
    );

    expect(mockUsePendingSuggestionCount).toHaveBeenCalledWith(
      "p1",
      "tok",
      { enabled: false },
    );
  });

  it("exposes tree properties from useOntologyTree", () => {
    mockUseProject.mockReturnValue({
      project: makeProject(),
      isLoading: false,
      error: null,
      errorKind: null,
    });

    const { result } = renderHook(() =>
      useProjectViewer({
        projectId: "p1",
        accessToken: "tok",
        sessionStatus: "authenticated",
        activeBranch: "main",
      })
    );

    expect(result.current.nodes).toEqual([]);
    expect(result.current.totalClasses).toBe(0);
    expect(result.current.isTreeLoading).toBe(false);
    expect(result.current.treeError).toBeNull();
  });

  it("exposes collaboration status", () => {
    mockUseProject.mockReturnValue({
      project: makeProject(),
      isLoading: false,
      error: null,
      errorKind: null,
    });

    const { result } = renderHook(() =>
      useProjectViewer({
        projectId: "p1",
        accessToken: "tok",
        sessionStatus: "authenticated",
        activeBranch: "main",
      })
    );

    expect(result.current.connectionStatus).toBe("disconnected");
  });

  it("exposes source state with defaults", () => {
    mockUseProject.mockReturnValue({
      project: makeProject(),
      isLoading: false,
      error: null,
      errorKind: null,
    });

    const { result } = renderHook(() =>
      useProjectViewer({
        projectId: "p1",
        accessToken: "tok",
        sessionStatus: "authenticated",
        activeBranch: "main",
      })
    );

    expect(result.current.sourceContent).toBe("");
    expect(result.current.sourceRevision).toBeNull();
    expect(result.current.isLoadingSource).toBe(false);
    expect(result.current.sourceError).toBeNull();
    expect(result.current.isPreloading).toBe(false);
    expect(result.current.sourceIriIndex.size).toBe(0);
    expect(result.current.isIndexing).toBe(false);
    expect(typeof result.current.loadSourceContent).toBe("function");
    expect(typeof result.current.reloadSourceContent).toBe("function");
    expect(typeof result.current.setSourceSnapshot).toBe("function");
    expect(typeof result.current.resetSourceState).toBe("function");
  });

  it("returns default values when project is null", () => {
    mockUseProject.mockReturnValue({
      project: null,
      isLoading: false,
      error: "Not found",
      errorKind: "not-found",
    });
    // Hooks return undefined data when project is null
    mockUseOpenPRCount.mockReturnValue({ data: undefined });
    mockUseLintSummary.mockReturnValue({ data: undefined });
    mockUseNormalizationStatus.mockReturnValue({ data: undefined });
    mockUsePendingSuggestionCount.mockReturnValue({ data: undefined });

    const { result } = renderHook(() =>
      useProjectViewer({
        projectId: "p1",
        accessToken: "tok",
        sessionStatus: "authenticated",
        activeBranch: "main",
      })
    );

    expect(result.current.openPRCount).toBe(0);
    expect(result.current.lintSummary).toBeNull();
    expect(result.current.normalizationStatus).toBeNull();
    expect(result.current.pendingSuggestionCount).toBe(0);
  });

  // --- loadSourceContent ---

  it("loadSourceContent fetches and sets sourceContent", async () => {
    const project = makeProject();
    mockUseProject.mockReturnValue({
      project,
      isLoading: false,
      error: null,
      errorKind: null,
    });

    const { result } = renderHook(() =>
      useProjectViewer({
        projectId: "p1",
        accessToken: "tok",
        sessionStatus: "authenticated",
        activeBranch: "main",
      })
    );

    await act(async () => {
      await result.current.loadSourceContent();
    });

    expect(revisionsApi.getFileAtVersion).toHaveBeenCalledWith(
      "p1",
      "main",
      "tok",
      "ontology.ttl"
    );
    expect(result.current.sourceContent).toBe(
      "@prefix ex: <http://example.org/> .\nex:A a owl:Class ."
    );
    expect(result.current.sourceRevision).toBe("revision-1");
    expect(result.current.isLoadingSource).toBe(false);
    expect(result.current.sourceError).toBeNull();
  });

  it("reloadSourceContent replaces content and revision from one latest response", async () => {
    mockUseProject.mockReturnValue({
      project: makeProject(),
      isLoading: false,
      error: null,
      errorKind: null,
    });
    const { result } = renderHook(() => useProjectViewer({
      projectId: "p1",
      accessToken: "tok",
      sessionStatus: "authenticated",
      activeBranch: "main",
    }));

    await act(async () => { await result.current.loadSourceContent(); });
    vi.mocked(revisionsApi.getFileAtVersion).mockResolvedValueOnce({
      project_id: "p1",
      version: "main",
      revision: "revision-2",
      filename: "ontology.ttl",
      content: "latest source",
    });

    await act(async () => { await result.current.reloadSourceContent(); });

    expect(result.current.sourceContent).toBe("latest source");
    expect(result.current.sourceRevision).toBe("revision-2");
  });

  it("does not restore a stale in-flight snapshot after source state is reset", async () => {
    mockUseProject.mockReturnValue({
      project: makeProject(),
      isLoading: false,
      error: null,
      errorKind: null,
    });
    let resolveLoad!: (value: RevisionFileResponse) => void;
    vi.mocked(revisionsApi.getFileAtVersion).mockImplementationOnce(
      () => new Promise((resolve) => { resolveLoad = resolve; }),
    );
    const { result } = renderHook(() => useProjectViewer({
      projectId: "p1",
      accessToken: "tok",
      sessionStatus: "authenticated",
      activeBranch: "main",
    }));

    let loadPromise!: Promise<void>;
    act(() => { loadPromise = result.current.loadSourceContent(); });
    act(() => { result.current.resetSourceState(); });
    await act(async () => {
      resolveLoad({
        project_id: "p1",
        version: "main",
        revision: "stale-revision",
        filename: "ontology.ttl",
        content: "stale source",
      });
      await loadPromise;
    });

    expect(result.current.sourceContent).toBe("");
    expect(result.current.sourceRevision).toBeNull();
  });

  it("does not install an authoritative read that completes after switching branches", async () => {
    mockUseProject.mockReturnValue({
      project: makeProject(),
      isLoading: false,
      error: null,
      errorKind: null,
    });
    let resolveLoad!: (value: RevisionFileResponse) => void;
    vi.mocked(revisionsApi.getFileAtVersion).mockImplementationOnce(
      () => new Promise((resolve) => { resolveLoad = resolve; }),
    );
    const { result, rerender } = renderHook(
      ({ branch }) => useProjectViewer({
        projectId: "p1",
        accessToken: "tok",
        sessionStatus: "authenticated",
        activeBranch: branch,
      }),
      { initialProps: { branch: "main" } },
    );

    let loadPromise!: Promise<void>;
    act(() => { loadPromise = result.current.loadSourceContent(); });
    rerender({ branch: "feature" });
    act(() => { result.current.resetSourceState(); });
    await act(async () => {
      resolveLoad({
        project_id: "p1",
        version: "main",
        revision: "main-revision",
        filename: "ontology.ttl",
        content: "main source",
      });
      await loadPromise;
    });

    expect(result.current.sourceContent).toBe("");
    expect(result.current.sourceRevision).toBeNull();
    expect(result.current.isLoadingSource).toBe(false);
  });

  it("ignores a snapshot setter captured before a branch switch", () => {
    mockUseProject.mockReturnValue({
      project: makeProject(),
      isLoading: false,
      error: null,
      errorKind: null,
    });
    const { result, rerender } = renderHook(
      ({ branch }) => useProjectViewer({
        projectId: "p1",
        accessToken: "tok",
        sessionStatus: "authenticated",
        activeBranch: branch,
      }),
      { initialProps: { branch: "main" } },
    );
    const staleSnapshotSetter = result.current.setSourceSnapshot;

    rerender({ branch: "feature" });
    act(() => {
      staleSnapshotSetter("main source", "main-revision");
    });

    expect(result.current.sourceContent).toBe("");
    expect(result.current.sourceRevision).toBeNull();
  });

  it("treats a successfully loaded empty file as ready without refetching", async () => {
    mockUseProject.mockReturnValue({ project: makeProject(), isLoading: false, error: null, errorKind: null });
    vi.mocked(revisionsApi.getFileAtVersion).mockResolvedValueOnce({ project_id: "p1", version: "main", revision: "empty", filename: "ontology.ttl", content: "" });
    const { result } = renderHook(() => useProjectViewer({ projectId: "p1", sessionStatus: "authenticated", activeBranch: "main" }));
    await act(async () => { await result.current.loadSourceContent(); });
    expect(result.current.isSourceReady).toBe(true);
    await act(async () => { await result.current.loadSourceContent(); });
    expect(revisionsApi.getFileAtVersion).toHaveBeenCalledTimes(1);
  });

  it("hides old snapshots immediately when project, branch or file scope changes", async () => {
    mockUseProject.mockReturnValue({ project: makeProject(), isLoading: false, error: null, errorKind: null });
    const { result, rerender } = renderHook(({ projectId, activeBranch }) => useProjectViewer({ projectId, activeBranch, sessionStatus: "authenticated" }), { initialProps: { projectId: "p1", activeBranch: "main" } });
    await act(async () => { await result.current.loadSourceContent(); });
    const oldSetter = result.current.setSourceContent;
    rerender({ projectId: "p1", activeBranch: "feature" });
    expect(result.current.sourceContent).toBe("");
    expect(result.current.isSourceReady).toBe(false);
    act(() => { oldSetter("late main draft"); });
    expect(result.current.sourceContent).toBe("");
    await act(async () => { await result.current.loadSourceContent(); });
    mockUseProject.mockReturnValue({ project: makeProject({ git_ontology_path: "other.ttl" }), isLoading: false, error: null, errorKind: null });
    rerender({ projectId: "p1", activeBranch: "feature" });
    expect(result.current.sourceContent).toBe("");
    expect(result.current.isSourceReady).toBe(false);
    await act(async () => { await result.current.loadSourceContent(); });
    rerender({ projectId: "p2", activeBranch: "feature" });
    expect(result.current.sourceContent).toBe("");
    expect(result.current.isSourceReady).toBe(false);
  });

  it("loads the effective anonymous proposal branch while leaving tree branch ownership intact", async () => {
    mockUseProject.mockReturnValue({ project: makeProject(), isLoading: false, error: null, errorKind: null });
    mockDerivePermissions.mockReturnValue(defaultPermissions({ canEdit: false, canSuggest: false }));
    const { result } = renderHook(() => useProjectViewer({ projectId: "p1", sessionStatus: "unauthenticated", activeBranch: "main", proposalBranch: "suggestions/anonymous" }));
    await act(async () => { await result.current.loadSourceContent(); });
    expect(revisionsApi.getFileAtVersion).toHaveBeenCalledWith("p1", "suggestions/anonymous", undefined, "ontology.ttl");
    expect(result.current.sourceScope).toEqual({ projectId: "p1", branch: "suggestions/anonymous", filePath: "ontology.ttl" });
    expect(vi.mocked(useOntologyTree).mock.lastCall?.[0].branchKey).toBe("main");
  });

  it("tells the tree who is signed in, so it can start over for someone else", () => {
    mockUseProject.mockReturnValue({ project: makeProject(), isLoading: false, error: null, errorKind: null });
    renderHook(() => useProjectViewer({ projectId: "p1", accessToken: "token", userId: "reader", sessionStatus: "authenticated" }));
    expect(vi.mocked(useOntologyTree).mock.lastCall?.[0]).toMatchObject({ accessToken: "token", userId: "reader" });
  });

  it("loadSourceContent sets sourceError on failure", async () => {
    const project = makeProject();
    mockUseProject.mockReturnValue({
      project,
      isLoading: false,
      error: null,
      errorKind: null,
    });
    vi.mocked(revisionsApi.getFileAtVersion).mockRejectedValueOnce(
      new Error("Network error")
    );

    const { result } = renderHook(() =>
      useProjectViewer({
        projectId: "p1",
        accessToken: "tok",
        sessionStatus: "authenticated",
        activeBranch: "main",
      })
    );

    await act(async () => {
      await result.current.loadSourceContent();
    });

    expect(result.current.sourceError).toBe("Network error");
    expect(result.current.sourceContent).toBe("");
    expect(result.current.isLoadingSource).toBe(false);
  });

  it("loadSourceContent is a no-op when sourceContent is already set", async () => {
    const project = makeProject();
    mockUseProject.mockReturnValue({
      project,
      isLoading: false,
      error: null,
      errorKind: null,
    });

    const { result } = renderHook(() =>
      useProjectViewer({
        projectId: "p1",
        accessToken: "tok",
        sessionStatus: "authenticated",
        activeBranch: "main",
      })
    );

    // First call loads content
    await act(async () => {
      await result.current.loadSourceContent();
    });
    expect(revisionsApi.getFileAtVersion).toHaveBeenCalledTimes(1);

    // Second call should be a no-op (sourceContent is already set)
    await act(async () => {
      await result.current.loadSourceContent();
    });
    expect(revisionsApi.getFileAtVersion).toHaveBeenCalledTimes(1);
  });

  it("loadSourceContent in preload mode sets isPreloading instead of isLoadingSource", async () => {
    const project = makeProject();
    mockUseProject.mockReturnValue({
      project,
      isLoading: false,
      error: null,
      errorKind: null,
    });

    // Use a deferred promise so we can observe intermediate state
    let resolveLoad!: (value: RevisionFileResponse) => void;
    vi.mocked(revisionsApi.getFileAtVersion).mockImplementationOnce(
      () => new Promise((resolve) => { resolveLoad = resolve; })
    );

    const { result } = renderHook(() =>
      useProjectViewer({
        projectId: "p1",
        accessToken: "tok",
        sessionStatus: "authenticated",
        activeBranch: "main",
      })
    );

    // Start preload (don't await yet)
    let loadPromise: Promise<void>;
    act(() => {
      loadPromise = result.current.loadSourceContent(true);
    });

    // During loading: isPreloading should be true, isLoadingSource should be false
    await waitFor(() => {
      expect(result.current.isPreloading).toBe(true);
    });
    expect(result.current.isLoadingSource).toBe(false);

    // Resolve the load
    await act(async () => {
      resolveLoad({
        project_id: "p1",
        version: "main",
        revision: "revision-1",
        filename: "ontology.ttl",
        content: "@prefix ex: <http://example.org/> .\nex:A a owl:Class .",
      });
      await loadPromise!;
    });

    expect(result.current.isPreloading).toBe(false);
    expect(result.current.sourceContent).toBe(
      "@prefix ex: <http://example.org/> .\nex:A a owl:Class ."
    );
  });

  it("loadSourceContent in preload mode does not set sourceError on failure", async () => {
    const project = makeProject();
    mockUseProject.mockReturnValue({
      project,
      isLoading: false,
      error: null,
      errorKind: null,
    });
    vi.mocked(revisionsApi.getFileAtVersion).mockRejectedValueOnce(
      new Error("Preload failed")
    );

    const { result } = renderHook(() =>
      useProjectViewer({
        projectId: "p1",
        accessToken: "tok",
        sessionStatus: "authenticated",
        activeBranch: "main",
      })
    );

    await act(async () => {
      await result.current.loadSourceContent(true);
    });

    // Preload errors are silently ignored (sourceError stays null)
    expect(result.current.sourceError).toBeNull();
    expect(result.current.isPreloading).toBe(false);
  });

  // --- selectedNodeFallback ---

  it("selectedNodeFallback returns null when selectedIri is null", () => {
    mockUseProject.mockReturnValue({
      project: makeProject(),
      isLoading: false,
      error: null,
      errorKind: null,
    });

    const { result } = renderHook(() =>
      useProjectViewer({
        projectId: "p1",
        accessToken: "tok",
        sessionStatus: "authenticated",
        activeBranch: "main",
      })
    );

    expect(result.current.selectedNodeFallback).toBeNull();
  });

  it("selectedNodeFallback returns node data for selected root node", () => {
    mockUseProject.mockReturnValue({
      project: makeProject(),
      isLoading: false,
      error: null,
      errorKind: null,
    });

    vi.mocked(useOntologyTree).mockReturnValue({
      nodes: [
        {
          iri: "http://example.org/A",
          label: "Class A",
          children: [],
          isExpanded: false,
          isLoading: false,
          hasChildren: false,
        },
      ],
      totalClasses: 1,
      isLoading: false,
      error: null,
      selectedIri: "http://example.org/A",
      loadRootClasses: vi.fn(),
      expandNode: vi.fn(),
      collapseNode: vi.fn(),
      selectNode: vi.fn(),
      navigateToNode: vi.fn(),
      addOptimisticNode: vi.fn(),
      removeOptimisticNode: vi.fn(),
      updateNodeLabel: vi.fn(),
      collapseAll: vi.fn(),
      collapseOneLevel: vi.fn(),
      expandOneLevel: vi.fn(),
      expandAllFully: vi.fn(),
      hasExpandableNodes: false,
      hasExpandedNodes: false,
      isExpandingAll: false,
      reparentOptimistic: vi.fn(),
      rollbackReparent: vi.fn(),
    });

    const { result } = renderHook(() =>
      useProjectViewer({
        projectId: "p1",
        accessToken: "tok",
        sessionStatus: "authenticated",
        activeBranch: "main",
      })
    );

    expect(result.current.selectedNodeFallback).toEqual({
      iri: "http://example.org/A",
      label: "Class A",
      parentIri: undefined,
      parentLabel: undefined,
    });
  });

  it("selectedNodeFallback returns node data with parent info for nested node", () => {
    mockUseProject.mockReturnValue({
      project: makeProject(),
      isLoading: false,
      error: null,
      errorKind: null,
    });

    vi.mocked(useOntologyTree).mockReturnValue({
      nodes: [
        {
          iri: "http://example.org/Parent",
          label: "Parent Class",
          children: [
            {
              iri: "http://example.org/Child",
              label: "Child Class",
              children: [],
              isExpanded: false,
              isLoading: false,
              hasChildren: false,
            },
          ],
          isExpanded: true,
          isLoading: false,
          hasChildren: true,
        },
      ],
      totalClasses: 2,
      isLoading: false,
      error: null,
      selectedIri: "http://example.org/Child",
      loadRootClasses: vi.fn(),
      expandNode: vi.fn(),
      collapseNode: vi.fn(),
      selectNode: vi.fn(),
      navigateToNode: vi.fn(),
      addOptimisticNode: vi.fn(),
      removeOptimisticNode: vi.fn(),
      updateNodeLabel: vi.fn(),
      collapseAll: vi.fn(),
      collapseOneLevel: vi.fn(),
      expandOneLevel: vi.fn(),
      expandAllFully: vi.fn(),
      hasExpandableNodes: false,
      hasExpandedNodes: true,
      isExpandingAll: false,
      reparentOptimistic: vi.fn(),
      rollbackReparent: vi.fn(),
    });

    const { result } = renderHook(() =>
      useProjectViewer({
        projectId: "p1",
        accessToken: "tok",
        sessionStatus: "authenticated",
        activeBranch: "main",
      })
    );

    expect(result.current.selectedNodeFallback).toEqual({
      iri: "http://example.org/Child",
      label: "Child Class",
      parentIri: "http://example.org/Parent",
      parentLabel: "Parent Class",
    });
  });

  // --- resetSourceState ---

  it("resetSourceState clears paired source content, revision, error, and IRI index", async () => {
    const project = makeProject();
    mockUseProject.mockReturnValue({
      project,
      isLoading: false,
      error: null,
      errorKind: null,
    });

    const { result } = renderHook(() =>
      useProjectViewer({
        projectId: "p1",
        accessToken: "tok",
        sessionStatus: "authenticated",
        activeBranch: "main",
      })
    );

    // Load source content first
    await act(async () => {
      await result.current.loadSourceContent();
    });
    expect(result.current.sourceContent).not.toBe("");
    expect(result.current.sourceRevision).toBe("revision-1");

    // Wait for IRI index to be built
    await waitFor(() => {
      expect(result.current.sourceIriIndex.size).toBeGreaterThan(0);
    });

    // Now reset
    act(() => {
      result.current.resetSourceState();
    });

    expect(result.current.sourceContent).toBe("");
    expect(result.current.sourceRevision).toBeNull();
    expect(result.current.sourceError).toBeNull();
    expect(result.current.sourceIriIndex.size).toBe(0);
  });

  // --- IRI index building ---

  it("rebuilds navigation positions when an anonymous proposal returns to the base branch", async () => {
    mockUseProject.mockReturnValue({ project: makeProject(), isLoading: false, error: null, errorKind: null });
    mockDerivePermissions.mockReturnValue(defaultPermissions({ canEdit: false, canSuggest: false }));
    vi.mocked(revisionsApi.getFileAtVersion)
      .mockResolvedValueOnce({ content: '# Proposal heading\n<urn:A> <urn:p> <urn:x> .', revision: "proposal-1" } as RevisionFileResponse);
    const { result, rerender } = renderHook(({ proposalBranch }: { proposalBranch?: string }) => useProjectViewer({
      projectId: "p1", sessionStatus: "unauthenticated", activeBranch: "main", proposalBranch,
    }), { initialProps: { proposalBranch: "proposal" } as { proposalBranch?: string } });
    await act(async () => { await result.current.loadSourceContent(); });
    await waitFor(() => expect(result.current.sourceIriIndex.get("urn:A")?.line).toBe(2));
    rerender({ proposalBranch: undefined });
    expect(result.current.sourceIriIndex.size).toBe(0);
    vi.mocked(revisionsApi.getFileAtVersion)
      .mockResolvedValueOnce({ content: '<urn:A> <urn:p> <urn:x> .', revision: "main-1" } as RevisionFileResponse);
    await act(async () => { await result.current.loadSourceContent(); });
    await waitFor(() => expect(result.current.sourceIriIndex.get("urn:A")?.line).toBe(1));
  });

  it.each(["scope change", "source reset", "caller invalidation"] as const)(
    "discards an old index build after %s without clearing the replacement build's busy state",
    async (transition) => {
      vi.useFakeTimers();
      mockUseProject.mockReturnValue({ project: makeProject(), isLoading: false, error: null, errorKind: null });
      mockDerivePermissions.mockReturnValue(defaultPermissions({ hasOntology: false }));
      const { result, rerender, unmount } = renderHook(({ activeBranch }) => useProjectViewer({
        projectId: "p1", sessionStatus: "authenticated", activeBranch,
      }), { initialProps: { activeBranch: "main" } });
      const indexSetter = result.current.setSourceIriIndex;
      const oldContent = Array.from({ length: 5001 }, () => "<urn:Old> <urn:p> <urn:x> .").join("\n");
      const newContent = [
        ...Array.from({ length: 10000 }, () => "<urn:Filler> <urn:p> <urn:x> ."),
        "<urn:New> <urn:p> <urn:x> .",
      ].join("\n");

      try {
        act(() => { result.current.setSourceSnapshot(oldContent, "old"); });
        expect(result.current.isIndexing).toBe(true);

        if (transition === "scope change") {
          rerender({ activeBranch: "feature" });
          expect(result.current.isIndexing).toBe(false);
        } else if (transition === "source reset") {
          act(() => { result.current.resetSourceState(); });
          expect(result.current.isIndexing).toBe(false);
        }
        act(() => {
          result.current.setSourceSnapshot(newContent, "new");
          if (transition === "caller invalidation") result.current.setSourceIriIndex(new Map());
        });
        expect(result.current.setSourceIriIndex).toBe(indexSetter);
        expect(result.current.sourceIriIndex.size).toBe(0);
        expect(result.current.isIndexing).toBe(true);

        // Resume the older 5,001-line build while the replacement still has
        // another chunk to process. Its completion must not clear that work.
        await act(async () => { await vi.advanceTimersToNextTimerAsync(); });
        expect(result.current.sourceIriIndex.size).toBe(0);
        expect(result.current.isIndexing).toBe(true);

        await act(async () => { await vi.runAllTimersAsync(); });
        expect(result.current.isIndexing).toBe(false);
        expect(result.current.sourceIriIndex.has("urn:Old")).toBe(false);
        expect(result.current.sourceIriIndex.get("urn:New")?.line).toBe(10001);
      } finally {
        unmount();
        vi.useRealTimers();
      }
    },
  );

  it("rebuilds an empty index when later content adds a navigable subject", async () => {
    mockUseProject.mockReturnValue({ project: makeProject(), isLoading: false, error: null, errorKind: null });
    const { result } = renderHook(() => useProjectViewer({
      projectId: "p1", sessionStatus: "authenticated", activeBranch: "main",
    }));
    await act(async () => { result.current.setSourceContent("# No subjects yet"); });
    expect(result.current.isIndexing).toBe(false);
    expect(result.current.sourceIriIndex.size).toBe(0);

    await act(async () => { result.current.setSourceContent("<urn:A> <urn:p> <urn:x> ."); });
    expect(result.current.isIndexing).toBe(false);
    expect(result.current.sourceIriIndex.get("urn:A")?.line).toBe(1);
  });

  it("builds sourceIriIndex from sourceContent after loading", async () => {
    const project = makeProject();
    mockUseProject.mockReturnValue({
      project,
      isLoading: false,
      error: null,
      errorKind: null,
    });

    const { result } = renderHook(() =>
      useProjectViewer({
        projectId: "p1",
        accessToken: "tok",
        sessionStatus: "authenticated",
        activeBranch: "main",
      })
    );

    // Load source
    await act(async () => {
      await result.current.loadSourceContent();
    });

    // Wait for indexing to complete
    await waitFor(() => {
      expect(result.current.isIndexing).toBe(false);
      expect(result.current.sourceIriIndex.size).toBeGreaterThan(0);
    });

    // The mock content is "@prefix ex: <http://example.org/> .\nex:A a owl:Class ."
    // Should produce an entry for http://example.org/A
    expect(result.current.sourceIriIndex.has("http://example.org/A")).toBe(true);
    const entry = result.current.sourceIriIndex.get("http://example.org/A");
    expect(entry).toBeDefined();
    expect(entry!.line).toBe(2); // ex:A is on line 2
  });

  // --- Background preload ---

  it("background preload fires after 2 seconds when hasOntology is true", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });

    const project = makeProject();
    mockUseProject.mockReturnValue({
      project,
      isLoading: false,
      error: null,
      errorKind: null,
    });
    mockDerivePermissions.mockReturnValue(defaultPermissions({ hasOntology: true }));

    renderHook(() =>
      useProjectViewer({
        projectId: "p1",
        accessToken: "tok",
        sessionStatus: "authenticated",
        activeBranch: "main",
      })
    );

    // Initially no source loaded via preload
    expect(revisionsApi.getFileAtVersion).not.toHaveBeenCalled();

    // Advance past the 2s preload timer
    await act(async () => {
      vi.advanceTimersByTime(2100);
    });

    // The preload should have triggered getFileAtVersion
    expect(revisionsApi.getFileAtVersion).toHaveBeenCalled();

    vi.useRealTimers();
  });

  it("background preload does not fire when hasOntology is false", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });

    const project = makeProject({ source_file_path: undefined });
    mockUseProject.mockReturnValue({
      project,
      isLoading: false,
      error: null,
      errorKind: null,
    });
    mockDerivePermissions.mockReturnValue(defaultPermissions({ hasOntology: false }));

    renderHook(() =>
      useProjectViewer({
        projectId: "p1",
        accessToken: "tok",
        sessionStatus: "authenticated",
        activeBranch: "main",
      })
    );

    await act(async () => {
      vi.advanceTimersByTime(3000);
    });

    expect(revisionsApi.getFileAtVersion).not.toHaveBeenCalled();

    vi.useRealTimers();
  });
});
