import { join } from "node:path";
import type { Page } from "@playwright/test";

export const user = { id: "u1", name: "Pat Quill", email: "pat@example.org" };
export const project = {
  id: "p1", name: "Lease vocabulary", description: "Terms for leases.", is_public: true,
  owner_id: "u1", owner: user, member_count: 1, user_role: "owner", source_file_path: "ontology.ttl",
  created_at: "2026-10-20T12:00:00Z", updated_at: "2026-10-20T12:00:00Z",
};
export const projectPath = "/api/v1/projects/p1";

/** Signs a member in and answers each GET from `reads`, by path. Everything else gets a 404. */
export async function stubApp(page: Page, baseURL: string | undefined, reads: Record<string, unknown>) {
  const answers: Record<string, unknown> = {
    [projectPath]: project,
    "/api/v1/notifications": { items: [], total: 0, unread_count: 0 },
    ...reads,
  };
  await page.route("**/*", (route) => new URL(route.request().url()).origin === baseURL
    ? route.continue()
    : route.abort("blockedbyclient"));
  await page.route("**/api/auth/session", (route) => route.fulfill({ json: { user, accessToken: "layout-token", expires: "2099-01-01T00:00:00Z" } }));
  await page.route("**/api/v1/**", (route) => {
    const { pathname } = new URL(route.request().url());
    return route.request().method() === "GET" && Object.hasOwn(answers, pathname)
      ? route.fulfill({ json: answers[pathname] })
      : route.fulfill({ status: 404, json: { detail: "No synthetic response for this endpoint." } });
  });
}

/** How far the page scrolls sideways, in CSS pixels. */
export const sidewaysScroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

/** Writes a screenshot when LAYOUT_SCREENSHOT_DIR names a folder. */
export async function screenshot(page: Page, name: string) {
  const dir = process.env.LAYOUT_SCREENSHOT_DIR;
  if (!dir) return;
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page.screenshot({ path: join(dir, `${name}-${process.env.LAYOUT_SHOT_TAG ?? "after"}.png`), animations: "disabled", style: "nextjs-portal { display: none; }" });
}
