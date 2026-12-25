import { expect, test } from "@playwright/test";
import { project as demoProject } from "./fixtures/demo-polish";

// A signed-in visitor with a pending join request sees the header's widest row of controls.
const project = { ...demoProject, id: "dashboard-phone", name: "Contract vocabulary", description: "Terms for contracts and leases.", user_role: null, is_public: true };
const prefix = `/api/v1/projects/${project.id}`;

test("the project header keeps its title and buttons apart and on screen at phone width", async ({ page, baseURL }) => {
  await page.route("**/*", (route) => new URL(route.request().url()).origin === new URL(baseURL!).origin
    ? route.continue()
    : route.abort("blockedbyclient"));
  await page.route("**/api/auth/session", (route) => route.fulfill({
    json: { user: { id: "visitor" }, accessToken: "fixture", expires: "2099-01-01T00:00:00Z" },
  }));
  await page.route("**/api/v1/**", (route) => {
    const { pathname } = new URL(route.request().url());
    if (pathname === prefix) return route.fulfill({ json: project });
    if (pathname === `${prefix}/join-requests/mine`) {
      return route.fulfill({ json: { has_pending_request: true, request: { id: "join", project_id: project.id, user_id: "visitor", message: "I can contribute", status: "pending", created_at: "2026-01-01T00:00:00Z" } } });
    }
    return route.fulfill({ json: { items: [], total: 0 } });
  });

  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto(`/projects/${project.id}/dashboard`);
  const withdraw = page.getByRole("button", { name: "Withdraw" });
  await expect(withdraw).toBeVisible();

  const title = (await page.getByRole("heading", { level: 1, name: project.name }).boundingBox())!;
  for (const control of [page.getByRole("main").getByRole("link", { name: "Open Editor" }), withdraw]) {
    const box = (await control.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(360);
    const overlaps = box.x < title.x + title.width && title.x < box.x + box.width
      && box.y < title.y + title.height && title.y < box.y + box.height;
    expect(overlaps).toBe(false);
  }
});
