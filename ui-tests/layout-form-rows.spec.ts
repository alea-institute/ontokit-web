import { expect, test } from "@playwright/test";
import { projectPath, screenshot, stubApp } from "./fixtures/layout";

const iri = "http://example.org/onto#Court";
const branch = { name: "main", is_current: true, is_default: true, commit_hash: "c".repeat(40), commit_message: "Start", commit_date: "2026-10-20T12:00:00Z", commits_ahead: 0, commits_behind: 0, can_delete: false, has_open_pr: false, has_delete_permission: false };
const source = `@prefix : <http://example.org/onto#> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
<http://example.org/onto> a owl:Ontology .
:hasParty a owl:ObjectProperty ; rdfs:label "has party"@en ; rdfs:comment "Joins a contract and a party."@en .
:Court a owl:Class ; rdfs:label "Court"@en ; rdfs:comment ${Array.from({ length: 2 }, (_, i) => `"Comment ${i}"@en`).join(", ")} .
`;
const found = (entityIri: string, label: string, entity_type: string) => ({ results: [{ iri: entityIri, label, entity_type, deprecated: false }], total: 1 });
const reads = {
  [`${projectPath}/ontology/search`]: found("http://example.org/onto#hasParty", "has party", "property"),
  [`${projectPath}/branches`]: { items: [branch], current_branch: "main", default_branch: "main", has_github_remote: false },
  [`${projectPath}/ontology/tree`]: { nodes: [{ iri, label: "Court", child_count: 0, deprecated: false }], total_classes: 1 },
  [`${projectPath}/revisions/file`]: { project_id: "p1", version: "main", filename: "ontology.ttl", content: source },
  [`${projectPath}/ontology/classes/${encodeURIComponent(iri)}`]: {
    iri, labels: [{ value: "Court", lang: "en" }], comments: Array.from({ length: 2 }, (_, i) => ({ value: `Comment ${i}`, lang: "en" })),
    deprecated: false, parent_iris: [], parent_labels: {}, equivalent_iris: [], disjoint_iris: [], child_count: 0, instance_count: 0, is_defined: true, annotations: [],
  },
};
test("each form row keeps its language and remove buttons on screen in a narrow window", async ({ page, baseURL }, testInfo) => {
  await stubApp(page, baseURL, reads);
  await page.goto("/projects/p1/editor");
  const widths = testInfo.project.name === "phone" ? [390, 320] : [900, 780];
  for (const { tab, row, field } of [
    { tab: "Classes", row: "Court", field: /^Primary label/ },
    { tab: "Properties", row: "has party", field: /^Label \(/ },
  ]) {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.getByRole("button", { name: tab, exact: true }).click();
    await page.getByRole("treeitem", { name: row }).click();
    await expect(page.getByRole("textbox", { name: field }).first()).toBeVisible();
    for (const width of widths) {
      await page.setViewportSize({ width, height: 900 });
      await screenshot(page, `rows-${tab}-${width}`);
      const cut = await page.getByRole("main").getByRole("button", { name: /language|^Remove/i }).evaluateAll((buttons) =>
        buttons.filter((button) => button.getBoundingClientRect().right > window.innerWidth).map((button) => button.getAttribute("aria-label")));
      expect(cut, `${tab} at ${width} px`).toEqual([]);
    }
  }
});
