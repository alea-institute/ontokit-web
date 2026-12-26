import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TooltipProvider } from "@radix-ui/react-tooltip";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ClassDetailPanel } from "@/components/editor/ClassDetailPanel";
import { IndividualDetailPanel } from "@/components/editor/IndividualDetailPanel";
import { PropertyDetailPanel } from "@/components/editor/PropertyDetailPanel";
import { projectOntologyApi, type OWLClassDetail } from "@/lib/api/client";
import { useDraftStore } from "@/lib/stores/draftStore";

// The panels and the save hooks all run for real.
vi.mock("@/lib/context/ToastContext", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }) }));
vi.mock("@/lib/hooks/useIriLabels", () => ({ useIriLabels: () => ({}) }));

const THING = "http://example.org/ont#thing";
const source = (type: string) => `@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
<${THING}> a owl:${type} ; rdfs:label "Forum"@en ; rdfs:comment "Note."@en .
`;
const saved = vi.fn();
const save = async (_iri: string, data: unknown) => { saved(data); };
const panels: Record<string, ReactNode> = {
  class: <ClassDetailPanel projectId="p" branch="main" classIri={THING} accessToken="t" canEdit onUpdateClass={save} />,
  property: <PropertyDetailPanel projectId="p" branch="main" propertyIri={THING} sourceContent={source("ObjectProperty")} canEdit onUpdateProperty={save} />,
  individual: <IndividualDetailPanel projectId="p" branch="main" individualIri={THING} sourceContent={source("NamedIndividual")} canEdit onUpdateIndividual={save} />,
};

beforeEach(() => {
  saved.mockClear(); localStorage.clear(); useDraftStore.setState({ drafts: {} });
  vi.spyOn(projectOntologyApi, "getClassDetail").mockResolvedValue({
    iri: THING, labels: [{ value: "Forum", lang: "en" }], comments: [{ value: "Note.", lang: "en" }], parent_iris: [], parent_labels: {}, annotations: [],
    deprecated: false, equivalent_iris: [], disjoint_iris: [], child_count: 0, instance_count: 0, is_defined: true,
  } as OWLClassDetail);
});
afterEach(cleanup);

it.each(Object.keys(panels))("lets the author save a %s edit that came back after a reload", async (kind) => {
  const mount = () => render(<QueryClientProvider client={new QueryClient()}><TooltipProvider>{panels[kind]}</TooltipProvider></QueryClientProvider>);
  const page = mount();
  const label = await screen.findByDisplayValue("Forum");
  const saveButton = () => screen.getByRole<HTMLButtonElement>("button", { name: "Save" });
  expect(saveButton().disabled).toBe(true);
  fireEvent.change(label, { target: { value: "Court" } });
  fireEvent.blur(screen.getByDisplayValue("Court"));
  // A reload drops the page without the save that leaving a form makes.
  const drafts = useDraftStore.getState().drafts;
  useDraftStore.setState({ drafts: {} });
  page.unmount();
  useDraftStore.setState({ drafts });

  mount();
  await screen.findByDisplayValue("Court");
  expect(screen.getByRole("status").textContent).toContain("Draft saved");
  fireEvent.click(saveButton());
  await waitFor(() => expect(saved).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ labels: [{ value: "Court", lang: "en" }] })));
});
