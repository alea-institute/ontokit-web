import { expect, test, type Locator } from "@playwright/test";
import { project as demoProject } from "./fixtures/demo-polish";

/** The Health and History panels sit beside the tree on a desktop and take the whole width on a phone. */
const project = { ...demoProject, id: "panels-phone", name: "Contract vocabulary", user_role: "owner", is_public: true };
const prefix = `/api/v1/projects/${project.id}`;
const person = "https://ex.example/Person";
const reads: Record<string, unknown> = {
  [prefix]: project,
  [`${prefix}/ontology/tree`]: { nodes: [{ iri: person, label: "Person", child_count: 0 }], total_classes: 1 },
  [`${prefix}/ontology/classes/${encodeURIComponent(person)}`]: {
    iri: person, labels: [{ value: "Person", lang: "en" }], comments: [], deprecated: false, parent_iris: [], parent_labels: {},
    equivalent_iris: [], disjoint_iris: [], child_count: 0, instance_count: 0, is_defined: true, annotations: [],
  },
  [`${prefix}/suggestions/capabilities`]: { tier: "contributor", can_mint_entities: true, accepted_count: 0, promotion_threshold: 3 },
  [`${prefix}/llm/status`]: { configured: false },
  [`${prefix}/branches`]: { items: [{ name: "main", is_current: true, is_default: true }], current_branch: "main", default_branch: "main" },
  [`${prefix}/normalization/status`]: { needs_normalization: false },
  [`${prefix}/revisions/file`]: { content: `<${person}> a <http://www.w3.org/2002/07/owl#Class> .`, revision: "r1", filename: "ontology.ttl" },
  [`${prefix}/remote-sync`]: { enabled: false },
  [`${prefix}/translation/config`]: { enabled: false, source_language: "en", language_tags: [] },
  [`${prefix}/translation/palette`]: { languages: [] },
  [`${prefix}/revisions`]: {
    commits: [{ hash: "abc1def", short_hash: "abc1de", message: "Add the lease terms", author_name: "Ada Owner", author_email: "ada@example.test", timestamp: "2026-10-20T12:00:00Z", parent_hashes: [], is_merge: false }],
    total: 1, refs: {},
  },
  [`${prefix}/lint/status`]: { project_id: project.id, last_run: { id: "r", status: "completed", started_at: "2026-10-20T12:00:00Z", completed_at: "2026-10-20T12:00:00Z" }, total_issues: 1, error_count: 0, warning_count: 1, info_count: 0 },
  [`${prefix}/lint/config`]: { lint_level: null, enabled_rules: [], effective_rules: [] },
  [`${prefix}/ontology/tree/${encodeURIComponent(person)}/ancestors`]: { nodes: [], total_classes: 1 },
  [`${prefix}/lint/issues`]: { items: [{ id: "i1", project_id: project.id, run_id: "r", issue_type: "warning", rule_id: "missing-comment", message: "Missing comment", subject_iri: person, subject_type: "class", details: null, created_at: "2026-10-20T12:00:00Z" }], total: 1 },
};

test.beforeEach(async ({ page, baseURL }) => {
  await page.route("**/*", (route) => new URL(route.request().url()).origin === new URL(baseURL!).origin
    ? route.continue()
    : route.abort("blockedbyclient"));
  await page.route("**/api/auth/session", (route) => route.fulfill({
    json: { user: { id: project.owner_id }, accessToken: "fixture", expires: "2099-01-01T00:00:00Z" },
  }));
  await page.route("**/api/v1/**", (route) => {
    const { pathname } = new URL(route.request().url());
    return route.fulfill({ json: reads[pathname] ?? { items: [], total: 0 } });
  });
  await page.goto(`/projects/${project.id}/editor`);
  await expect(page.getByText("Person", { exact: true }).first()).toBeVisible();
});

async function edges(locator: Locator) {
  const box = (await locator.boundingBox())!;
  return { left: Math.round(box.x), right: Math.round(box.x + box.width) };
}

test("revision history stays on screen", async ({ page }) => {
  const { width } = page.viewportSize()!;
  await page.locator("button:has(svg.lucide-history), button:has(svg.lucide-rotate-ccw-clock)").first().click();
  const commit = page.getByRole("button", { name: /Add the lease terms/ });
  await expect(commit).toBeVisible();
  for (const part of [page.getByRole("heading", { name: "Revision History" }), commit]) {
    const { left, right } = await edges(part);
    expect(left).toBeGreaterThanOrEqual(0);
    expect(right).toBeLessThanOrEqual(width);
  }
});

test("health covers the tree on a phone and steps aside for the entity it opens", async ({ page, isMobile }) => {
  const { width } = page.viewportSize()!;
  await page.locator("button:has(svg.lucide-activity)").first().click();
  const heading = page.getByRole("heading", { name: "Health Check" });
  await expect(heading).toBeVisible();
  // Both sides of the panel, through the header row that spans it.
  const { left, right } = await edges(heading.locator("xpath=ancestor::*[contains(@class,'border-b')][1]"));
  expect(right).toBe(width);
  if (isMobile) expect(left).toBeLessThanOrEqual(1);
  else expect(left).toBeGreaterThan(width / 2);

  await page.getByText("missing-comment").locator("xpath=following::button[1]").click();
  if (isMobile) await expect(heading).toBeHidden();
  else await expect(heading).toBeVisible();
  const title = page.getByRole("heading", { name: "Person" }).first();
  await expect(title).toBeVisible();
  expect((await edges(title)).right).toBeLessThanOrEqual(width);
});
