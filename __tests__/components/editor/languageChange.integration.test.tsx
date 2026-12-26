import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TooltipProvider } from "@radix-ui/react-tooltip";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ClassDetailPanel } from "@/components/editor/ClassDetailPanel";
import { IndividualDetailPanel } from "@/components/editor/IndividualDetailPanel";
import { PropertyDetailPanel } from "@/components/editor/PropertyDetailPanel";
import { projectOntologyApi, type OWLClassDetail } from "@/lib/api/client";
import { draftKey, useDraftStore } from "@/lib/stores/draftStore";

// The panels, the language picker, and the save hooks all run for real.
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
  Element.prototype.scrollIntoView = vi.fn();
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  vi.spyOn(projectOntologyApi, "getClassDetail").mockResolvedValue({
    iri: THING, labels: [{ value: "Forum", lang: "en" }], comments: [{ value: "Note.", lang: "en" }], parent_iris: [], parent_labels: {}, annotations: [],
    deprecated: false, equivalent_iris: [], disjoint_iris: [], child_count: 0, instance_count: 0, is_defined: true,
  } as OWLClassDetail);
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it.each(Object.keys(panels))("saves a %s whose label and comment only change language", async (kind) => {
  render(<QueryClientProvider client={new QueryClient()}><TooltipProvider>{panels[kind]}</TooltipProvider></QueryClientProvider>);
  await screen.findByDisplayValue("Forum");
  const draft = () => useDraftStore.getState().getDraft(draftKey("p", "main", THING));
  for (const [text, field] of [["Forum", "labels"], ["Note.", "comments"]] as const) {
    const row = screen.getByDisplayValue(text).parentElement!;
    fireEvent.click([...row.querySelectorAll("button")].find((button) => button.getAttribute("aria-haspopup") === "listbox")!);
    fireEvent.click(await screen.findByRole("option", { name: /^\S* ?French(?! \()/ }));
    await waitFor(() => expect(draft()?.[field][0]).toEqual({ value: text, lang: "fr" }));
  }
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(saved).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
    labels: [{ value: "Forum", lang: "fr" }], comments: [{ value: "Note.", lang: "fr" }],
  })));
});
