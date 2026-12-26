import { expect, test } from "@playwright/test";
import { projectPath, screenshot, stubApp } from "./fixtures/layout";

const counts = [0, 2, 4, 8];

test("each day's bar is as tall as its share of the busiest day", async ({ page, baseURL }, testInfo) => {
  await stubApp(page, baseURL, {
    [`${projectPath}/analytics/activity`]: {
      daily_counts: counts.map((count, day) => ({ date: `2026-10-1${day}`, count })),
      total_events: 14, top_editors: [],
    },
    [`${projectPath}/analytics/hot-entities`]: [],
    [`${projectPath}/analytics/contributors`]: [],
  });
  await page.goto("/projects/p1/analytics");
  await expect(page.getByText("14 total edits")).toBeVisible();
  await screenshot(page, `analytics-${testInfo.project.name}`);

  const heights = await page.getByTestId("activity-bar").evaluateAll((bars) => bars.map((bar) => bar.getBoundingClientRect().height));
  const chart = (await page.getByTestId("activity-chart").boundingBox())!.height;
  expect(heights).toHaveLength(counts.length);
  expect(heights[3]).toBeCloseTo(chart, 0);
  expect(heights[2]).toBeCloseTo(chart / 2, 0);
  expect(heights[1]).toBeCloseTo(chart / 4, 0);
  // A day without edits keeps a baseline mark, clearly lower than a day with one.
  expect(heights[0]).toBeGreaterThan(0);
  expect(heights[0]).toBeLessThan(heights[1] / 4);
});
