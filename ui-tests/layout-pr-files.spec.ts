import { expect, test } from "@playwright/test";
import { projectPath, screenshot, sidewaysScroll, stubApp, user } from "./fixtures/layout";

const at = "2026-10-20T12:00:00Z";
const pr = `${projectPath}/pull-requests/1`;
const path = "ontology/modules/leases/commercial/a-rather-long-file-name-for-lease-terms.ttl";
const oldPath = "ontology/archive/modules/leases/commercial/another-rather-long-file-name.ttl";
const patch = [
  "@@ -1,2 +1,3 @@",
  " :Lease a owl:Class ;",
  '-    rdfs:label "Lease"@en ;',
  '+    rdfs:label "Lease agreement"@en ;',
  '+    rdfs:comment "An agreement under which a landlord conveys the right to use property to a tenant for a stated period in return for rent, for as long as both parties keep to it."@en ;',
].join("\n");

test("a changed file shows its whole name, and its line colors reach the end of a long line", async ({ page, baseURL }, testInfo) => {
  await stubApp(page, baseURL, {
    [pr]: {
      id: "x1", project_id: "p1", pr_number: 1, title: "Add lease terms", source_branch: "lease-terms", target_branch: "main",
      status: "open", author_id: "u1", author: user, github_sync_status: "not_configured", created_at: at,
      review_count: 0, approval_count: 0, comment_count: 0, commits_ahead: 1, can_merge: true,
    },
    [`${pr}/reviews`]: { items: [], total: 0 },
    [`${pr}/comments`]: { items: [], total: 0 },
    [`${pr}/diff`]: { files: [{ path, old_path: oldPath, change_type: "renamed", additions: 1200, deletions: 1, patch }], total_additions: 1200, total_deletions: 1, files_changed: 1 },
  });
  await page.goto("/projects/p1/pull-requests/1");
  await page.getByRole("button", { name: "Files Changed" }).click();
  const added = page.getByText("rdfs:comment", { exact: false });
  await expect(added).toBeVisible();
  await screenshot(page, `pr-files-${testInfo.project.name}`);
  expect(await sidewaysScroll(page)).toBe(0);

  // The header holds both names in full, clear of the change type and the counts.
  const header = page.getByRole("button", { name: new RegExp("a-rather-long-file-name") });
  const kind = (await header.getByText("renamed", { exact: true }).boundingBox())!;
  for (const text of [header.getByText(path), header.getByText(`renamed from ${oldPath}`)]) {
    const [box, hidden] = [(await text.boundingBox())!, await text.evaluate((element) => (element as HTMLElement).scrollWidth - (element as HTMLElement).offsetWidth)];
    expect(hidden).toBeLessThanOrEqual(0);
    expect(box.x + box.width <= kind.x || box.y + box.height <= kind.y, "the name clears the change type").toBe(true);
    // Not a sliver: a name gets most of the row.
    expect(box.width).toBeGreaterThan(200);
  }

  // Scrolled to the end of the long line, every line's tint still fills the view.
  const scroller = page.locator("pre", { has: added }).locator("xpath=ancestor-or-self::*[contains(@class,'overflow-x-auto')][1]");
  const reach = await scroller.evaluate((element) => {
    element.scrollLeft = element.scrollWidth;
    const right = element.getBoundingClientRect().right;
    return [...element.querySelectorAll(".font-mono")].map((line) => Math.round(right - line.getBoundingClientRect().right));
  });
  await screenshot(page, `pr-files-scrolled-${testInfo.project.name}`);
  expect(Math.max(...reach)).toBeLessThanOrEqual(1);
});
