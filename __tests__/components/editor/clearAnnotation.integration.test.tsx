import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { TooltipProvider } from "@radix-ui/react-tooltip";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PropertyDetailPanel } from "@/components/editor/PropertyDetailPanel";
import { IndividualDetailPanel } from "@/components/editor/IndividualDetailPanel";
import type { ClassUpdatePayload, OWLClassDetail } from "@/lib/api/client";
import { useAutoSave } from "@/lib/hooks/useAutoSave";
import { updateClassInTurtle } from "@/lib/ontology/turtleClassUpdater";
import { updateIndividualInTurtle } from "@/lib/ontology/turtleIndividualUpdater";
import { updatePropertyInTurtle } from "@/lib/ontology/turtlePropertyUpdater";
import { useDraftStore } from "@/lib/stores/draftStore";

// The panels, extractor, autosave hooks and Turtle writers all run for real.
vi.mock("@/lib/context/ToastContext", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }) }));
vi.mock("@/lib/hooks/useIriLabels", () => ({ useIriLabels: () => ({}) }));

const HEADER = `@prefix ex: <http://example.org/ont#> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix skos: <http://www.w3.org/2004/02/skos/core#> .
`;
const BODY = `;
    rdfs:label "Thing"@en ;
    skos:altLabel "Wrong name"@en ;
    skos:example "Kept"@en .
`;

beforeEach(() => { localStorage.clear(); useDraftStore.setState({ drafts: {} }); });
afterEach(cleanup);

describe.each([
  {
    kind: "property",
    source: `${HEADER}ex:p a owl:ObjectProperty ${BODY}`,
    panel: (source: string, onSaved: (next: string) => void) => (
      <PropertyDetailPanel projectId="p1" branch="main" propertyIri="http://example.org/ont#p" sourceContent={source} canEdit
        onUpdateProperty={async (iri, data) => onSaved(updatePropertyInTurtle(source, iri, data))} />
    ),
  },
  {
    kind: "individual",
    source: `${HEADER}ex:i a owl:NamedIndividual ${BODY}`,
    panel: (source: string, onSaved: (next: string) => void) => (
      <IndividualDetailPanel projectId="p1" branch="main" individualIri="http://example.org/ont#i" sourceContent={source} canEdit
        onUpdateIndividual={async (iri, data) => onSaved(updateIndividualInTurtle(source, iri, data))} />
    ),
  },
])("clearing a predicate's only value on the $kind form", ({ source, panel }) => {
  it("removes it from the source and leaves the others", async () => {
    const onSaved = vi.fn();
    const view = render(<TooltipProvider>{panel(source, onSaved)}</TooltipProvider>);
    fireEvent.change(await screen.findByDisplayValue("Wrong name"), { target: { value: "" } });
    fireEvent.blur(screen.getByDisplayValue("Thing"));
    view.unmount();
    await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
    expect(onSaved.mock.calls[0][0]).not.toContain("skos:altLabel");
    expect(onSaved.mock.calls[0][0]).toContain('skos:example "Kept"@en');
  });
});

it("removes a class annotation whose only value was cleared, and nothing the form never loaded", async () => {
  const altLabel = "http://www.w3.org/2004/02/skos/core#altLabel";
  const example = "http://www.w3.org/2004/02/skos/core#example";
  const iri = "http://example.org/ont#C";
  const source = `${HEADER}ex:C a owl:Class ${BODY}`;
  let saved = "";
  const classDetail = {
    iri, labels: [{ value: "Thing", lang: "en" }], comments: [], parent_iris: [], parent_labels: {}, deprecated: false,
    annotations: [{ property_iri: altLabel, property_label: "altLabel", values: [{ value: "Wrong name", lang: "en" }] }],
  } as unknown as OWLClassDetail;
  const { result } = renderHook(() => useAutoSave({
    projectId: "p1", branch: "main", classIri: iri, classDetail, canEdit: true,
    onUpdateClass: async (target: string, data: ClassUpdatePayload) => { saved = updateClassInTurtle(source, target, data); },
  }));
  const blank = { value: "", lang: "en" };
  act(() => {
    result.current.editStateRef.current = {
      labels: classDetail.labels, comments: [], parentIris: [], parentLabels: {}, relationships: [],
      annotations: [{ property_iri: altLabel, values: [blank] }, { property_iri: example, values: [blank] }],
    };
    result.current.triggerSave();
  });
  await act(async () => { await result.current.flushToGit("manual"); });
  expect(saved).not.toContain("skos:altLabel");
  expect(saved).toContain('skos:example "Kept"@en');
});
