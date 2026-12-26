import { expect, test } from "@playwright/test";
import { screenshot, sidewaysScroll, stubApp } from "./fixtures/layout";

const at = "2026-10-20T12:00:00Z";
const card = (n: number) => ({
  card_id: `c${n}`, repo_full_name: "org/repo", pr_number: n, title: `Tighten the tenant definition ${n}`, author_kind: "counterpart", author_github_login: "samreed",
  read_only: false, state: "open", head_sha: "a".repeat(40), mergeable_state: "clean", checks_rollup: "success", brief_status: "ready", brief_truncated: false,
  brief_what: "Changes a definition.", brief_why: "It was vague.", brief_decisions: [], brief_links: [], truncated_note: null, brewing_since: null, ready_at: at,
  pr_url: `https://github.com/org/repo/pull/${n}`, diff_url: `https://github.com/org/repo/pull/${n}/files`, readiness: { ready: true, reason: null }, actions: [],
  other_reviewer: { has_approved: false, has_pending_intent: false }, stale: false, parked: false, qa_thread: [], created_at: at, updated_at: at, updated_at_github: at,
});

test("the review queue's filter fits the screen with every count", async ({ page, baseURL }, testInfo) => {
  await stubApp(page, baseURL, {
    "/api/v1/pr-party/me": { is_reviewer: true, degraded: false, github_login: "patquill", credential: { expires_at: null, last_validated_at: at, last_error: null, expired: false, expires_soon: false }, generation_token: { expires_at: null, last_error: null } },
    "/api/v1/pr-party/queue": { generated_at: at, cards: Array.from({ length: 12 }, (_, i) => card(i + 1)) },
    "/api/v1/pr-party/settings": { merge_default: "dashboard", ntfy_topic: null, ntfy_base_url: "https://ntfy.sh" },
  });
  await page.goto("/pr-party");
  const done = page.getByRole("button", { name: /^Done/ });
  await expect(done).toBeVisible();
  const { width: full, height } = testInfo.project.use.viewport!;
  for (const width of [full, ...(testInfo.project.name === "phone" ? [320] : [])]) {
    await page.setViewportSize({ width, height });
    await screenshot(page, `queue-${width}`);
    expect(await sidewaysScroll(page), `sideways scroll at ${width} px`).toBe(0);
    const box = (await done.boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(width);
  }
});
