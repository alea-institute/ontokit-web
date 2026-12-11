import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { createDemoEditor } from "../lib/compare/fixtureEditor";

/**
 * Browsing the relationship graph on a phone: the canvas is the main surface,
 * the graph's controls sit in a sheet a thumb can reach, and the desktop
 * layout keeps its toolbar and key in place.
 */

const prefix = "/api/v1/projects/compare-demo";
const ns = "https://folio.example/";
const demo = createDemoEditor();
const classCount = demo.nodes.filter((node) => node.kind === "class").length;
const roots = demo.children(null, "base");
const reads: Record<string, unknown> = {
  [prefix]: {
    id: "compare-demo", name: "Lease vocabulary", description: "A synthetic ontology for local interface checks.",
    is_public: true, owner_id: "fixture-owner", user_role: null, member_count: 1, source_file_path: "ontology.ttl",
    created_at: "2026-10-20T12:00:00Z", updated_at: "2026-10-20T12:00:00Z",
  },
  [`${prefix}/ontology/tree`]: { nodes: roots.map((node) => ({ ...node, deprecated: false })), total_classes: classCount },
  [`${prefix}/branches`]: {
    items: [{ name: "main", is_current: true, is_default: true, commit_hash: "example-base" }],
    current_branch: "main", default_branch: "main",
  },
  [`${prefix}/suggestions/capabilities`]: { tier: "anonymous", can_mint_entities: false, accepted_count: 0, promotion_threshold: 3 },
  [`${prefix}/pull-requests`]: { items: [], total: 0 },
  [`${prefix}/lint/status`]: null,
  [`${prefix}/llm/status`]: { configured: false },
  [`${prefix}/suggestions/pending`]: { items: [] },
  [`${prefix}/normalization/status`]: { needs_normalization: false },
  [`${prefix}/revisions/file`]: { content: `@prefix : <${ns}> .`, revision: "example-base", filename: "ontology.ttl" },
  [`${prefix}/remote-sync`]: { enabled: false },
  [`${prefix}/translation/config`]: { enabled: false, source_language: "en", language_tags: [] },
  [`${prefix}/translation/palette`]: { languages: [] },
  [`${prefix}/translation/state`]: { items: [] },
  [`${prefix}/lint/issues`]: { items: [], total: 0 },
  [`${prefix}/analytics/changed-entities`]: { truncated: false, items: [] },
};

async function stubEditor(page: Page, baseURL: string | undefined) {
  await page.route("**/*", (route) => new URL(route.request().url()).origin === baseURL
    ? route.continue()
    : route.abort("blockedbyclient"));
  await page.route("**/api/auth/session", (route) => route.fulfill({ json: {} }));
  await page.route("**/api/v1/**", (route) => {
    const url = new URL(route.request().url());
    const { pathname } = url;
    if (route.request().method() !== "GET") return route.fulfill({ status: 404, json: { detail: "Read-only fixture." } });
    if (Object.hasOwn(reads, pathname)) return route.fulfill({ json: reads[pathname] });
    if (pathname === `${prefix}/ontology/classes/graph`) {
      const graph = demo.graph(url.searchParams.get("class_iri") ?? "", "base");
      return graph ? route.fulfill({ json: graph }) : route.fulfill({ status: 404, json: { detail: "Class not found." } });
    }
    const entity = /\/ontology\/classes\/([^/]+)$/.exec(pathname);
    if (entity) {
      const detail = demo.classDetail(decodeURIComponent(entity[1]), "base");
      return detail ? route.fulfill({ json: detail }) : route.fulfill({ status: 404, json: { detail: "Class not found." } });
    }
    const entityRead = /\/entities\/([^/]+)\/(references|similar)$|\/analytics\/entity\/([^/]+)\/history$/.exec(pathname);
    if (entityRead) {
      const iri = decodeURIComponent(entityRead[1] ?? entityRead[3]);
      if (entityRead[2] === "references") return route.fulfill({ json: { target_iri: iri, total: 0, groups: [] } });
      if (entityRead[2] === "similar") return route.fulfill({ json: [] });
      return route.fulfill({ json: { entity_iri: iri, events: [], total: 0 } });
    }
    const tree = /\/ontology\/tree\/([^/]+)\/(ancestors|children)$/.exec(pathname);
    if (tree) {
      const iri = decodeURIComponent(tree[1]);
      const nodes = tree[2] === "ancestors" ? demo.ancestors(iri, "base") : demo.children(iri, "base");
      return route.fulfill({ json: { nodes: nodes.map((node) => ({ ...node, deprecated: false })), total_classes: classCount } });
    }
    return route.fulfill({ status: 404, json: { detail: "No synthetic response for this endpoint." } });
  });
}

async function screenshot(page: Page, name: string) {
  const dir = process.env.GRAPH_PHONE_SCREENSHOT_DIR;
  if (!dir) return;
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page.screenshot({ path: join(dir, `${name}.png`), animations: "disabled", style: "nextjs-portal { display: none; }" });
}

async function openGraph(page: Page) {
  await page.goto("/projects/compare-demo/editor?branch=main");
  await page.getByRole("treeitem", { name: "Legal concept" }).click();
  await page.getByRole("button", { name: "Show relationship graph" }).click();
  const canvas = page.getByRole("group", { name: /^Graph of / });
  await expect(canvas).toBeVisible();
  return canvas;
}

/** The share of the viewport's height the canvas fills, as the page first shows it. */
async function canvasShare(page: Page) {
  return page.getByRole("group", { name: /^Graph of / }).evaluate((element) => {
    const box = element.getBoundingClientRect();
    const visible = Math.max(0, Math.min(box.bottom, window.innerHeight) - Math.max(box.top, 0));
    return { share: visible / window.innerHeight, height: Math.round(visible), scrollWidth: document.documentElement.scrollWidth, width: window.innerWidth };
  });
}

test("the graph is the main surface on a phone, with its options in a sheet", async ({ page, baseURL }, testInfo) => {
  const phone = testInfo.project.name === "phone";
  await stubEditor(page, baseURL);
  await openGraph(page);
  await page.waitForTimeout(500);
  const measured = await canvasShare(page);
  testInfo.annotations.push({ type: "canvas", description: JSON.stringify(measured) });
  console.log("canvas", testInfo.project.name, JSON.stringify(measured));
  await screenshot(page, `graph-${testInfo.project.name}-${process.env.GRAPH_PHONE_SHOT_TAG ?? "after"}`);
  // No sideways scrolling at either width.
  expect(measured.scrollWidth).toBeLessThanOrEqual(measured.width);

  const toggle = page.getByRole("button", { name: /^Graph options/ });
  const siblings = page.getByRole("switch", { name: /^Siblings/ });
  if (!phone) {
    // Desktop keeps the toolbar above the canvas and the key below it.
    await expect(toggle).toBeHidden();
    await expect(siblings).toBeVisible();
    await expect(page.getByRole("group", { name: "Key" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Back to details" })).toBeVisible();
    return;
  }

  // At least two thirds of the screen is canvas while browsing.
  expect(measured.share).toBeGreaterThanOrEqual(2 / 3);
  // The graph sits mid-canvas: no blank band above it while the children hang below the focus.
  const gaps = await page.getByRole("group", { name: /^Graph of / }).evaluate((canvas) => {
    const frame = canvas.getBoundingClientRect();
    const nodes = [...canvas.querySelectorAll<HTMLElement>(".react-flow__node:not(.react-flow__node-band)")].map((node) => node.getBoundingClientRect());
    return { above: Math.min(...nodes.map((box) => box.top)) - frame.top, below: frame.bottom - Math.max(...nodes.map((box) => box.bottom)), height: frame.height };
  });
  console.log("gaps", JSON.stringify(gaps));
  expect(Math.abs(gaps.above - gaps.below)).toBeLessThan(gaps.height / 10);
  // The bar's Details button reads as a place, not "back".
  await expect(page.getByRole("button", { name: "Details", exact: true }).locator("svg.lucide-info")).toHaveCount(1);
  // The options wait closed; the bar says so and is thumb-sized.
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(siblings).toBeHidden();
  const sizes = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>("[data-testid='graph-controls'] button, .react-flow__controls-button")]
    .filter((element) => element.offsetParent !== null)
    .map((element) => { const box = element.getBoundingClientRect(); return Math.min(box.width, box.height); }));
  expect(sizes.length).toBeGreaterThanOrEqual(5);
  for (const size of sizes) expect(size).toBeGreaterThanOrEqual(44);

  // The toggle opens the sheet; the toolbar and the key are inside, every control thumb-sized.
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(siblings).toBeVisible();
  await expect(page.getByRole("group", { name: "Key" })).toBeVisible();
  for (const control of [siblings, page.getByRole("switch", { name: /^Children/ }), page.getByRole("button", { name: "Reset graph" })]) {
    const box = await control.boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
  }
  await screenshot(page, "graph-phone-options-open");
  // Tab moves from the toggle into the sheet (Siblings is off here: this class has none).
  await toggle.focus();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("switch", { name: /^Children/ })).toBeFocused();
  // Escape closes it and hands focus back to the toggle.
  await page.keyboard.press("Escape");
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(toggle).toBeFocused();

  // Details leaves the graph. (Keyboard: the dev server's own badge covers that corner.)
  await page.getByRole("button", { name: "Details", exact: true }).press("Enter");
  await expect(page.getByRole("group", { name: /^Graph of / })).toHaveCount(0);
});
