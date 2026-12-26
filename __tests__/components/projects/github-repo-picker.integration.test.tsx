import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GitHubRepoPicker } from "@/components/projects/github-repo-picker";

const account = vi.hoisted(() => ({ id: "u1", token: "test-token" }));
vi.mock("next-auth/react", () => ({ useSession: () => ({ data: { user: { id: account.id }, accessToken: account.token }, status: "authenticated" }) }));
const repo = { full_name: "example/ontology", owner: "example", name: "ontology", private: true, default_branch: "main", html_url: "https://github.com/example/ontology" };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
let request: ReturnType<typeof vi.fn>;
let route: (url: URL) => Response | Promise<Response> | undefined;
beforeEach(() => {
  Object.assign(account, { id: "u1", token: "test-token" });
  route = () => undefined;
  request = vi.fn(async (input: string, init: RequestInit) => {
    const url = new URL(input);
    expect(new Headers(init.headers).get("Authorization")).toBe(`Bearer ${account.token}`);
    return (await route(url)) ?? (url.pathname.endsWith("github-token") ? json({ has_token: true }) : json({ items: [repo], total: 1 }));
  });
  vi.stubGlobal("fetch", request);
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const search = (value: string) => fireEvent.change(screen.getByPlaceholderText("Search by name..."), { target: { value } });

describe("GitHub repository picker through the real settings API", () => {
  it("does not claim that no account is connected when the check fails, and checks again on request", async () => {
    let failed = true;
    route = url => failed && url.pathname.endsWith("github-token") ? json({ detail: "Denied" }, 403) : undefined;
    render(<GitHubRepoPicker onSelect={vi.fn()} />);
    expect((await screen.findByRole("alert")).textContent).toBe("Could not check your GitHub account. Denied");
    expect(screen.queryByRole("link", { name: "Go to Settings" })).toBeNull();
    expect(request).toHaveBeenCalledTimes(1);
    failed = false;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(repo.full_name)).toBeDefined();
  });

  it("links to settings without listing repositories when no account is connected", async () => {
    route = url => url.pathname.endsWith("github-token") ? json({ has_token: false }) : undefined;
    const select = vi.fn(); render(<GitHubRepoPicker onSelect={select} />);
    expect((await screen.findByRole("link", { name: "Go to Settings" })).getAttribute("href")).toBe("/settings");
    expect(request).toHaveBeenCalledTimes(1);
    expect(select).not.toHaveBeenCalled();
  });

  it("recovers from an initial list failure by searching and selecting a decoded repository", async () => {
    route = url => url.pathname.endsWith("github-repos") && !url.searchParams.has("q") ? json({ detail: "Denied" }, 403) : undefined;
    const select = vi.fn(); render(<GitHubRepoPicker onSelect={select} />);
    expect((await screen.findByRole("alert")).textContent).toBe("Could not load your repositories. Denied");
    expect(screen.queryByText("No repositories available")).toBeNull();
    search("ontology");
    fireEvent.click(await screen.findByRole("button", { name: /example\/ontology/ }));
    expect(select).toHaveBeenCalledExactlyOnceWith(repo);
  });

  it("names a failed search and recovers on a subsequent query", async () => {
    route = url => url.searchParams.get("q") === "denied" ? json({ detail: "Denied" }, 403) : undefined;
    const select = vi.fn(); render(<GitHubRepoPicker onSelect={select} />);
    await screen.findByText(repo.full_name);
    search("denied");
    expect((await screen.findByRole("alert")).textContent).toBe("Could not load your repositories. Denied");
    expect(screen.queryByText("No repositories found")).toBeNull();
    expect(select).not.toHaveBeenCalled();
    search("ontology");
    expect(await screen.findByText(repo.full_name)).toBeDefined();
  });

  it("debounces rapid queries and omits the search parameter after clearing", async () => {
    render(<GitHubRepoPicker onSelect={vi.fn()} />);
    await screen.findByText(repo.full_name);
    search("ont"); search("ontology");
    await waitFor(() => expect(request.mock.calls.some(([url]) => new URL(url).searchParams.get("q") === "ontology")).toBe(true));
    expect(request.mock.calls.some(([url]) => new URL(url).searchParams.get("q") === "ont")).toBe(false);
    search("");
    await waitFor(() => expect(request.mock.calls.filter(([url]) => new URL(url).pathname.endsWith("github-repos"))).toHaveLength(3));
    expect(new URL(request.mock.calls.at(-1)![0]).searchParams.has("q")).toBe(false);
  });

  it("keeps the newest search on screen when an older one answers last", async () => {
    let answerOld: (response: Response) => void = () => {};
    route = url => {
      const query = url.searchParams.get("q");
      if (query === "ont") return new Promise(resolve => { answerOld = resolve; });
      return query === "court" ? json({ items: [{ ...repo, full_name: "example/court" }], total: 1 }) : undefined;
    };
    render(<GitHubRepoPicker onSelect={vi.fn()} />);
    await screen.findByText(repo.full_name);
    search("ont");
    await waitFor(() => expect(request.mock.calls.at(-1)![0]).toContain("q=ont"));
    search("court");
    expect(await screen.findByText("example/court")).toBeDefined();
    await act(async () => answerOld(json({ items: [repo], total: 1 })));
    expect(screen.getByText("example/court")).toBeDefined();
    expect(screen.queryByText(repo.full_name)).toBeNull();
  });

  it("keeps the search results when the session token refreshes", async () => {
    route = url => url.searchParams.get("q") === "court" ? json({ items: [{ ...repo, full_name: "example/court" }], total: 1 }) : undefined;
    const view = render(<GitHubRepoPicker onSelect={vi.fn()} />);
    await screen.findByText(repo.full_name);
    search("court");
    const row = await screen.findByText("example/court");
    account.token = "refreshed-token";
    view.rerender(<GitHubRepoPicker onSelect={vi.fn()} />);
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
    expect(row.isConnected).toBe(true);
    expect(screen.queryByText(repo.full_name)).toBeNull();
  });

  it("drops the list, the search, and the choice when another account signs in", async () => {
    const onSelect = vi.fn();
    const view = render(<GitHubRepoPicker onSelect={onSelect} />);
    fireEvent.click(await screen.findByText(repo.full_name));
    route = url => url.pathname.endsWith("github-token") ? undefined : new Promise(() => {});
    Object.assign(account, { id: "u2", token: "second-token" });
    view.rerender(<GitHubRepoPicker onSelect={onSelect} />);
    await waitFor(() => expect(screen.queryByText(repo.full_name)).toBeNull());
    expect(onSelect).toHaveBeenLastCalledWith(null);
  });

  it("drops a search on its way when another account signs in after a failed list", async () => {
    route = url => url.pathname.endsWith("github-token") ? undefined : json({ detail: "Refused" }, 403);
    const view = render(<GitHubRepoPicker onSelect={vi.fn()} />);
    await screen.findByRole("alert");
    search("court");
    route = () => undefined;
    Object.assign(account, { id: "u2", token: "second-token" });
    view.rerender(<GitHubRepoPicker onSelect={vi.fn()} />);
    await screen.findByText(repo.full_name);
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 350)); });
    expect(request.mock.calls.some(([url]) => String(url).includes("q=court"))).toBe(false);
    expect((screen.getByPlaceholderText("Search by name...") as HTMLInputElement).value).toBe("");
  });

  it("loads a list that failed once the session token refreshes", async () => {
    route = url => url.pathname.endsWith("github-token") ? undefined : json({ detail: "Expired" }, 401);
    const view = render(<GitHubRepoPicker onSelect={vi.fn()} />);
    await screen.findByRole("alert");
    route = () => undefined;
    account.token = "refreshed-token";
    view.rerender(<GitHubRepoPicker onSelect={vi.fn()} />);
    expect(await screen.findByText(repo.full_name)).toBeDefined();
  });

  it("tells the form when a new search drops the chosen repository", async () => {
    const select = vi.fn(); render(<GitHubRepoPicker onSelect={select} />);
    fireEvent.click(await screen.findByRole("button", { name: /example\/ontology/ }));
    search("court");
    expect(select.mock.calls).toEqual([[repo], [null]]);
    search("courts");
    expect(select).toHaveBeenCalledTimes(2);
  });
});
