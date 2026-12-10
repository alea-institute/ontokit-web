import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { ApiError } from "@/lib/api/client";
import { projectApi, type Project } from "@/lib/api/projects";

const mockFetch = vi.fn();
global.fetch = mockFetch;

function mockOk(data: unknown) {
  mockFetch.mockResolvedValueOnce({
    ok: true,
    text: () => Promise.resolve(JSON.stringify(data)),
  });
}

function mockError(status: number, statusText: string, body: string) {
  mockFetch.mockResolvedValueOnce({
    ok: false,
    status,
    statusText,
    text: () => Promise.resolve(body),
  });
}

describe("projectApi", () => {
  beforeEach(() => {
    mockFetch.mockReset();
  });

  // --- list ---

  describe("list", () => {
    it("calls GET /api/v1/projects with default params", async () => {
      const response = { items: [], total: 0, unfiltered_total: 0, skip: 0, limit: 20 };
      mockOk(response);

      const result = await projectApi.list();
      expect(result).toEqual(response);

      const [url, options] = mockFetch.mock.calls[0];
      expect(options.method).toBe("GET");
      expect(url).toContain("/api/v1/projects");
      expect(url).toContain("skip=0");
      expect(url).toContain("limit=20");
    });

    it("passes filter and search params", async () => {
      mockOk({ items: [], total: 0, unfiltered_total: 0, skip: 0, limit: 10 });

      await projectApi.list(5, 10, "public", undefined, "test");

      const [url] = mockFetch.mock.calls[0];
      expect(url).toContain("skip=5");
      expect(url).toContain("limit=10");
      expect(url).toContain("filter=public");
      expect(url).toContain("search=test");
    });

    it("passes bounded demo discovery filters", async () => {
      mockOk({ items: [], total: 0, unfiltered_total: 0, skip: 0, limit: 1 });

      await projectApi.list(0, 1, "public", undefined, undefined, {
        isDemo: true,
        demoSourceProjectId: "folio-live",
      });

      const [url] = mockFetch.mock.calls[0];
      expect(url).toContain("is_demo=true");
      expect(url).toContain("demo_source_project_id=folio-live");
    });

    it("passes Authorization header when token provided", async () => {
      mockOk({ items: [], total: 0, unfiltered_total: 0, skip: 0, limit: 20 });

      await projectApi.list(0, 20, undefined, "my-token");

      const [, options] = mockFetch.mock.calls[0];
      const headers = options.headers;
      expect(headers.get("Authorization")).toBe("Bearer my-token");
    });

    it("omits Authorization header when no token", async () => {
      mockOk({ items: [], total: 0, unfiltered_total: 0, skip: 0, limit: 20 });

      await projectApi.list();

      const [, options] = mockFetch.mock.calls[0];
      const headers = options.headers;
      expect(headers.has("Authorization")).toBe(false);
    });

    it("omits search param when empty string", async () => {
      mockOk({ items: [], total: 0, unfiltered_total: 0, skip: 0, limit: 20 });

      await projectApi.list(0, 20, undefined, undefined, "");

      const [url] = mockFetch.mock.calls[0];
      expect(url).not.toContain("search=");
    });

    it("throws ApiError on failure after retrying", async () => {
      // 500 errors trigger retries (up to 3 attempts), so mock all 3
      mockError(500, "Internal Server Error", "Server error");
      mockError(500, "Internal Server Error", "Server error");
      mockError(500, "Internal Server Error", "Server error");

      await expect(projectApi.list()).rejects.toThrow(ApiError);
      expect(mockFetch).toHaveBeenCalledTimes(3);
    });
  });

  // --- get ---

  describe("get", () => {
    it("calls GET /api/v1/projects/:id", async () => {
      const project = { id: "p1", name: "Test" };
      mockOk(project);

      const result = await projectApi.get("p1", "tok");
      expect(result).toEqual(project);

      const [url, options] = mockFetch.mock.calls[0];
      expect(url).toContain("/api/v1/projects/p1");
      expect(options.method).toBe("GET");
      expect(options.headers.get("Authorization")).toBe("Bearer tok");
    });

    it("omits auth header without token", async () => {
      mockOk({ id: "p1" });

      await projectApi.get("p1");

      const [, options] = mockFetch.mock.calls[0];
      expect(options.headers.has("Authorization")).toBe(false);
    });

    it("accepts explicit null demo metadata from the API", async () => {
      const project: Project = {
        id: "p1",
        name: "Ordinary project",
        is_public: true,
        owner_id: "owner-1",
        created_at: "2026-08-24T12:00:00Z",
        member_count: 0,
        is_demo: false,
        demo_source_project_id: null,
        demo_repository_full_name: null,
      };
      mockOk(project);

      const result = await projectApi.get(project.id);
      const sourceHref = result.demo_source_project_id
        ? `/projects/${result.demo_source_project_id}`
        : null;
      const displayName = result.demo_repository_full_name ?? result.name;

      expect(result.demo_source_project_id).toBeNull();
      expect(result.demo_repository_full_name).toBeNull();
      expect(sourceHref).toBeNull();
      expect(displayName).toBe("Ordinary project");
    });
  });

  // --- create ---

  describe("create", () => {
    it("calls POST /api/v1/projects with body and auth", async () => {
      const project = { id: "p1", name: "New" };
      mockOk(project);

      const result = await projectApi.create({ name: "New" }, "tok");
      expect(result).toEqual(project);

      const [url, options] = mockFetch.mock.calls[0];
      expect(url).toContain("/api/v1/projects");
      expect(options.method).toBe("POST");
      expect(JSON.parse(options.body)).toEqual({ name: "New" });
      expect(options.headers.get("Authorization")).toBe("Bearer tok");
    });

  });

  // --- update ---

  describe("update", () => {
    it("calls PATCH /api/v1/projects/:id", async () => {
      const updated = { id: "p1", name: "Updated" };
      mockOk(updated);

      const result = await projectApi.update("p1", { name: "Updated" }, "tok");
      expect(result).toEqual(updated);

      const [url, options] = mockFetch.mock.calls[0];
      expect(url).toContain("/api/v1/projects/p1");
      expect(options.method).toBe("PATCH");
      expect(JSON.parse(options.body)).toEqual({ name: "Updated" });
    });
  });

  // --- delete ---

  describe("delete", () => {
    it("calls DELETE /api/v1/projects/:id with auth", async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        text: () => Promise.resolve(""),
      });

      await projectApi.delete("p1", "tok");

      const [url, options] = mockFetch.mock.calls[0];
      expect(url).toContain("/api/v1/projects/p1");
      expect(options.method).toBe("DELETE");
      expect(options.headers.get("Authorization")).toBe("Bearer tok");
    });
  });

  // --- import ---

  describe("import", () => {
    it("calls POST /api/v1/projects/import with FormData", async () => {
      const importResp = { id: "p1", name: "Imported", file_path: "/tmp/ont.ttl" };
      mockOk(importResp);

      const file = new File(["content"], "ontology.ttl", { type: "text/turtle" });
      const result = await projectApi.import(
        { file, is_public: true, name: "My Ont" },
        "tok"
      );
      expect(result).toEqual(importResp);

      const [url, options] = mockFetch.mock.calls[0];
      expect(url).toContain("/api/v1/projects/import");
      expect(options.method).toBe("POST");
      expect(options.body).toBeInstanceOf(FormData);

      const formData = options.body as FormData;
      const fileEntry = formData.get("file") as File;
      expect(fileEntry).toBeInstanceOf(File);
      expect(fileEntry.name).toBe("ontology.ttl");
      expect(fileEntry.type).toBe("text/turtle");
      expect(formData.get("is_public")).toBe("true");
      expect(formData.get("name")).toBe("My Ont");
      expect(options.headers.get("Authorization")).toBe("Bearer tok");
    });

    describe.each(["fetch", "XHR"] as const)("%s receipts", (transport) => {
      afterEach(() => {
        vi.restoreAllMocks();
      });

      function mockResponse(body: string, status = 200, statusText = "OK") {
        if (transport === "fetch") {
          mockFetch.mockResolvedValueOnce({
            ok: status >= 200 && status < 300,
            status,
            statusText,
            text: () => Promise.resolve(body),
          });
          return;
        }

        const xhr = XMLHttpRequest.prototype;
        vi.spyOn(xhr, "status", "get").mockReturnValue(status);
        vi.spyOn(xhr, "statusText", "get").mockReturnValue(statusText);
        vi.spyOn(xhr, "responseText", "get").mockReturnValue(body);
        vi.spyOn(xhr, "send").mockImplementation(function (this: XMLHttpRequest) {
          this.upload.dispatchEvent(new ProgressEvent("load"));
          this.dispatchEvent(new ProgressEvent("load"));
        });
      }

      function importProject(onProgress = vi.fn()) {
        const file = new File(["content"], "ontology.ttl", { type: "text/turtle" });
        return projectApi.import(
          { file, is_public: true },
          "tok",
          transport === "XHR" ? onProgress : undefined,
        );
      }

      it.each([
        ["an empty body", ""],
        ["malformed JSON", "{"],
        ["a null payload", "null"],
        ["a missing project ID", "{}"],
        ["a non-string project ID", '{"id":42}'],
        ["an empty project ID", '{"id":""}'],
        ["a whitespace-only project ID", '{"id":"  "}'],
      ])("rejects %s with an ApiError", async (_scenario, body) => {
        mockResponse(body);

        const result = importProject();
        await expect(result).rejects.toThrow(ApiError);
        await expect(result).rejects.toThrow(/project ID/i);
      });

      it("returns the receipt intact and reports progress when requested", async () => {
        const receipt = { id: "p1", name: "Imported", file_path: "/tmp/ont.ttl" };
        mockResponse(JSON.stringify(receipt), 201, "Created");
        const onProgress = vi.fn();

        await expect(importProject(onProgress)).resolves.toEqual(receipt);
        if (transport === "XHR") {
          expect(onProgress).toHaveBeenCalledWith({
            loaded: 100,
            total: 100,
            percentage: 100,
            phase: "processing",
          });
        }
      });

      it("preserves an HTTP error from the upload", async () => {
        mockResponse("Unsupported ontology format", 415, "Unsupported Media Type");

        await expect(importProject()).rejects.toMatchObject({
          name: "ApiError",
          status: 415,
          message: "Unsupported ontology format",
        });
      });
    });
  });

  // --- scanGitHubRepoFiles ---

  describe("scanGitHubRepoFiles", () => {
    it("calls GET with owner, repo, and ref params", async () => {
      mockOk({ items: [], total: 0 });

      await projectApi.scanGitHubRepoFiles("myorg", "myrepo", "tok", "main");

      const [url, options] = mockFetch.mock.calls[0];
      expect(url).toContain("/api/v1/projects/github/scan-files");
      expect(url).toContain("owner=myorg");
      expect(url).toContain("repo=myrepo");
      expect(url).toContain("ref=main");
      expect(options.headers.get("Authorization")).toBe("Bearer tok");
    });
  });

  // --- createFromGitHub ---

  describe("createFromGitHub", () => {
    it("calls POST /api/v1/projects/from-github", async () => {
      mockOk({ id: "p2", name: "GH Project" });

      await projectApi.createFromGitHub(
        {
          repo_owner: "org",
          repo_name: "repo",
          ontology_file_path: "ont.owl",
          is_public: false,
        },
        "tok"
      );

      const [url, options] = mockFetch.mock.calls[0];
      expect(url).toContain("/api/v1/projects/from-github");
      expect(options.method).toBe("POST");
      expect(JSON.parse(options.body).repo_owner).toBe("org");
    });
  });

  // --- listMembers ---

  describe("listMembers", () => {
    it("calls GET /api/v1/projects/:id/members", async () => {
      mockOk({ items: [], total: 0 });

      await projectApi.listMembers("p1", "tok");

      const [url] = mockFetch.mock.calls[0];
      expect(url).toContain("/api/v1/projects/p1/members");
    });
  });

  // --- addMember ---

  describe("addMember", () => {
    it("calls POST with member data", async () => {
      const member = { id: "m1", project_id: "p1", user_id: "u1", role: "editor" };
      mockOk(member);

      const result = await projectApi.addMember("p1", { user_id: "u1", role: "editor" }, "tok");
      expect(result).toEqual(member);

      const [url, options] = mockFetch.mock.calls[0];
      expect(url).toContain("/api/v1/projects/p1/members");
      expect(options.method).toBe("POST");
    });
  });

  // --- updateMember ---

  describe("updateMember", () => {
    it("calls PATCH /api/v1/projects/:id/members/:userId", async () => {
      mockOk({ id: "m1", role: "admin" });

      await projectApi.updateMember("p1", "u1", { role: "admin" }, "tok");

      const [url, options] = mockFetch.mock.calls[0];
      expect(url).toContain("/api/v1/projects/p1/members/u1");
      expect(options.method).toBe("PATCH");
    });
  });

  // --- removeMember ---

  describe("removeMember", () => {
    it("calls DELETE /api/v1/projects/:id/members/:userId", async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        text: () => Promise.resolve(""),
      });

      await projectApi.removeMember("p1", "u1", "tok");

      const [url, options] = mockFetch.mock.calls[0];
      expect(url).toContain("/api/v1/projects/p1/members/u1");
      expect(options.method).toBe("DELETE");
    });
  });

  // --- transferOwnership ---

  describe("transferOwnership", () => {
    it("calls POST with force param", async () => {
      mockOk({ items: [], total: 0 });

      await projectApi.transferOwnership("p1", { new_owner_id: "u2" }, "tok", true);

      const [url, options] = mockFetch.mock.calls[0];
      expect(url).toContain("/api/v1/projects/p1/transfer-ownership");
      expect(url).toContain("force=true");
      expect(options.method).toBe("POST");
    });

    it("omits force when not provided", async () => {
      mockOk({ items: [], total: 0 });

      await projectApi.transferOwnership("p1", { new_owner_id: "u2" }, "tok");

      const [url] = mockFetch.mock.calls[0];
      expect(url).not.toContain("force=true");
    });
  });
});
