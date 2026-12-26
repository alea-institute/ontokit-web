import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { OrphanDialog } from "@/components/review/OrphanDialog";
import { projectOntologyApi, type OWLClassDetail } from "@/lib/api/client";
import type { OrphanPrompt } from "@/lib/hooks/useReviewSession";

const iri = (name: string) => `http://example.test/${name}`;
const orphan = (name: string) => ({
  iri: iri(name), label: name, change_ids: [], added_in_draft: false, descendant_count: 0, surviving_parents: [], suggested_parents: [],
});

it("does not offer a class below one of the classes being moved", async () => {
  const parents: Record<string, string[]> = { Lizard: [], Snake: [], Gecko: ["Lizard"], "House gecko": ["Gecko"], Viper: ["Snake"], Reptile: [] };
  vi.spyOn(projectOntologyApi, "searchEntities").mockResolvedValue({
    results: ["House gecko", "Viper", "Reptile"].map((name) => ({ iri: iri(name), label: name, entity_type: "class", deprecated: false })), total: 3,
  });
  const lookUp = vi.spyOn(projectOntologyApi, "getClassDetail").mockImplementation(async (_project, target) => {
    const name = Object.keys(parents).find((known) => iri(known) === target)!;
    return { parent_iris: parents[name].map(iri), child_count: Object.values(parents).filter((above) => above.includes(name)).length } as OWLClassDetail;
  });
  const session = {
    orphanPrompt: { guard: "accept", kind: "single", decision: "accepted", orphans: [orphan("Lizard"), orphan("Snake")] } as OrphanPrompt,
    resolveOrphans: vi.fn(), cancelOrphans: vi.fn(), busy: false,
  };
  render(<OrphanDialog session={session} projectId="p" accessToken="t" branch="draft" />);
  await userEvent.click(screen.getByRole("button", { name: "Choose another class" }));
  await userEvent.type(screen.getByPlaceholderText("Search for a class..."), "e");

  const allowed = await screen.findByRole("button", { name: /Reptile/ });
  expect(allowed.hasAttribute("disabled")).toBe(false);
  for (const name of [/House gecko/, /Viper/]) {
    const blocked = screen.getByRole("button", { name });
    expect(blocked.hasAttribute("disabled")).toBe(true);
    expect(blocked.textContent).toContain("Sits below a class being moved, so it cannot be the new parent");
  }
  // Each class is read once, whichever moved class asks for it.
  expect(new Set(lookUp.mock.calls.map(([, target]) => target)).size).toBe(lookUp.mock.calls.length);
});
