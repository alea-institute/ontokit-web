import { expect, test } from "@playwright/test";
import { projectPath, screenshot, sidewaysScroll, stubApp } from "./fixtures/layout";

const at = "2026-10-20T12:00:00Z";
const reads = {
  [`${projectPath}/members`]: { items: [{ id: "m1", project_id: "p1", user_id: "u1", role: "owner", user: { id: "u1", name: "Pat Quill" }, created_at: at }], total: 1 },
  [`${projectPath}/normalization/status`]: { needs_normalization: true, last_run: null, last_run_id: null, last_check: at, preview_report: null, checking: false, error: null },
  [`${projectPath}/ontology/index-status`]: { project_id: "p1", branch: "main", status: "ready", entity_count: 11, commit_hash: "c".repeat(40), error_message: null, indexed_at: at },
  [`${projectPath}/join-requests`]: {
    items: [{
      id: "j1", project_id: "p1", user_id: "u7", status: "pending", created_at: at,
      user: { id: "u7", name: "Jordan Alexandria Whitfield", email: "jordan.whitfield@longdomain.example.org" },
      message: "I would like to help with the lease terms and the court vocabulary.",
    }],
    total: 1,
  },
  [`${projectPath}/embeddings/config`]: { provider: "local", model_name: "all-MiniLM-L6-v2", api_key_set: false, dimensions: 384, auto_embed_on_save: false },
  [`${projectPath}/embeddings/status`]: { total_entities: 11, embedded_entities: 5, coverage_percent: 45, provider: "local", model_name: "all-MiniLM-L6-v2", job_in_progress: false },
};
const buttons = ["Add", "Preview Changes", "Run Normalization", "Rebuild Index", "Approve", "Decline", "Save Configuration", "Generate Embeddings", "Delete Project"];

test("project settings fits the screen, with every button label on one line", async ({ page, baseURL }, testInfo) => {
  await stubApp(page, baseURL, reads);
  await page.goto("/projects/p1/settings");
  await expect(page.getByText("Jordan Alexandria Whitfield")).toBeVisible();
  await expect(page.getByRole("button", { name: "Generate Embeddings" })).toBeVisible();
  for (const [name, id] of [["normalization", "normalization"], ["join", "join-requests"]]) {
    await page.locator(`#${id}`).scrollIntoViewIfNeeded();
    await screenshot(page, `settings-${name}-${testInfo.project.name}`);
  }

  expect(await sidewaysScroll(page)).toBe(0);
  for (const name of buttons) {
    const label = await page.getByRole("button", { name, exact: true }).evaluate((button) => {
      const text = document.createRange();
      text.selectNodeContents(button);
      return { lines: text.getBoundingClientRect().height / parseFloat(getComputedStyle(button).lineHeight), right: button.getBoundingClientRect().right };
    });
    expect(label.lines, `lines of "${name}"`).toBeLessThan(1.5);
    expect(label.right, `right edge of "${name}"`).toBeLessThanOrEqual(testInfo.project.use.viewport!.width);
  }

  // A join request's words get the width of its card, not a sliver beside the buttons.
  const card = page.getByText("Jordan Alexandria Whitfield").locator("xpath=ancestor::*[contains(@class,'rounded-lg')][1]");
  const share = await card.evaluate((element) => element.querySelector("p")!.getBoundingClientRect().width / element.getBoundingClientRect().width);
  expect(share).toBeGreaterThan(0.6);
  const email = await page.getByText("(jordan.whitfield@longdomain.example.org)").boundingBox();
  const frame = await card.boundingBox();
  expect(email!.x + email!.width).toBeLessThanOrEqual(frame!.x + frame!.width);
});
