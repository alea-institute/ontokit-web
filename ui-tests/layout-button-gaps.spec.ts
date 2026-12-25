import { expect, test, type Locator } from "@playwright/test";
import { projectPath, screenshot, stubApp } from "./fixtures/layout";

const branch = { name: "main", is_current: true, is_default: true, commit_hash: "c".repeat(40), commit_message: "Start", commit_date: "2026-10-20T12:00:00Z", commits_ahead: 0, commits_behind: 0, can_delete: false, has_open_pr: false, has_delete_permission: false };
const branches = { items: [branch], current_branch: "main", default_branch: "main", has_github_remote: false };

/** The clear space between two buttons, sideways or downward, whichever is larger. */
async function gap(a: Locator, b: Locator) {
  const [p, q] = [await a.boundingBox(), await b.boundingBox()];
  if (!p || !q) return -1; // The page is redrawing; the caller asks again.
  return Math.max(q.x - (p.x + p.width), p.x - (q.x + q.width), q.y - (p.y + p.height), p.y - (q.y + q.height));
}

test("a dialog's buttons stand apart", async ({ page, baseURL }, testInfo) => {
  const iri = "http://example.org/onto#Court";
  await stubApp(page, baseURL, {
    [`${projectPath}/branches`]: branches,
    [`${projectPath}/suggestions/capabilities`]: { tier: "reviewer", can_suggest: true, can_mint_entities: true, promotion_threshold: 3, accepted_count: 0, auto_accept_enabled: false, auto_accept_quiet_days: 7, verification_required: false },
    [`${projectPath}/ontology/tree`]: { nodes: [{ iri, label: "Court", child_count: 0, deprecated: false }], total_classes: 1 },
    [`${projectPath}/revisions/file`]: { project_id: "p1", version: "main", filename: "ontology.ttl", content: "@prefix : <http://example.org/onto#> .\n@prefix owl: <http://www.w3.org/2002/07/owl#> .\n:Court a owl:Class .\n" },
  });
  await page.goto("/projects/p1/editor");
  await page.getByRole("button", { name: "Add entity" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await screenshot(page, `gap-dialog-${testInfo.project.name}`);
  const cancel = dialog.getByRole("button", { name: "Cancel" });
  await expect.poll(() => gap(cancel, dialog.locator("button[type=submit]")), { timeout: 5000 }).toBeCloseTo(8, 0);
});

test("the translation buttons stand apart before a preview", async ({ page, baseURL }, testInfo) => {
  await stubApp(page, baseURL, {
    [`${projectPath}/branches`]: branches,
    [`${projectPath}/translation/coverage`]: { branch: "main", total_entities: 4, languages: [{ language: "fr", verified: 1, provisional: 1, pending: 1, missing: 1, total: 4 }] },
  });
  await page.goto("/projects/p1/translations");
  const preview = page.getByRole("button", { name: "Preview cost" });
  await expect(preview).toBeVisible();
  await screenshot(page, `gap-translations-${testInfo.project.name}`);
  await expect.poll(() => gap(preview, page.getByRole("button", { name: "Confirm backfill" })), { timeout: 5000 }).toBeGreaterThanOrEqual(8);
});
