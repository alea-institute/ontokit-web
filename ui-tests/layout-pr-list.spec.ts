import { expect, test } from "@playwright/test";
import { projectPath, screenshot, stubApp } from "./fixtures/layout";

test("the pull request list keeps its button and count on one line each", async ({ page, baseURL }, testInfo) => {
  await stubApp(page, baseURL, {
    [`${projectPath}/pull-requests`]: { items: [], total: 12, skip: 0, limit: 20 },
    [`${projectPath}/branches`]: { items: [], current_branch: "main", default_branch: "main", has_github_remote: false },
  });
  await page.goto("/projects/p1/pull-requests");
  const add = page.getByRole("button", { name: "New Pull Request" });
  const count = page.getByText("12 pull requests");
  await expect(add).toBeVisible();
  await expect(count).toBeVisible();
  const { width: full, height } = testInfo.project.use.viewport!;
  for (const width of [full, ...(testInfo.project.name === "phone" ? [320] : [])]) {
    await page.setViewportSize({ width, height });
    await screenshot(page, `pr-list-${width}`);
    for (const target of [add, count]) {
      const text = await target.evaluate((node) => {
        const range = document.createRange();
        range.selectNodeContents(node);
        return { lines: range.getBoundingClientRect().height / parseFloat(getComputedStyle(node).lineHeight), right: node.getBoundingClientRect().right };
      });
      expect(text.lines, `lines at ${width} px`).toBeLessThan(1.5);
      expect(text.right, `right edge at ${width} px`).toBeLessThanOrEqual(width);
    }
  }
});
