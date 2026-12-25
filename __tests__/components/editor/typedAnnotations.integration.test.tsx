import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { TooltipProvider } from "@radix-ui/react-tooltip";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PropertyDetailPanel } from "@/components/editor/PropertyDetailPanel";
import { IndividualDetailPanel } from "@/components/editor/IndividualDetailPanel";
import { updateIndividualInTurtle } from "@/lib/ontology/turtleIndividualUpdater";
import { updatePropertyInTurtle } from "@/lib/ontology/turtlePropertyUpdater";
import { useDraftStore } from "@/lib/stores/draftStore";

// The panels, extractor, autosave hook and Turtle writers all run for real.
vi.mock("@/lib/context/ToastContext", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }) }));
vi.mock("@/lib/hooks/useIriLabels", () => ({ useIriLabels: () => ({}) }));

const HEADER = `@prefix ex: <http://example.org/ont#> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix dcterms: <http://purl.org/dc/terms/> .
@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .
`;
const BODY = `;
    rdfs:label "Thing"@en ;
    dcterms:created "2020-01-01"^^xsd:date .
`;
const XSD_DATE = "http://www.w3.org/2001/XMLSchema#date";

beforeEach(() => { localStorage.clear(); useDraftStore.setState({ drafts: {} }); });
afterEach(cleanup);

const cases = [
  {
    kind: "property",
    source: `${HEADER}ex:p a owl:ObjectProperty ${BODY}`,
    panel: (source: string, onSaved?: (next: string) => void) => (
      <PropertyDetailPanel projectId="p1" branch="main" propertyIri="http://example.org/ont#p" sourceContent={source} canEdit={!!onSaved}
        onUpdateProperty={onSaved && (async (iri, data) => onSaved(updatePropertyInTurtle(source, iri, data)))} />
    ),
  },
  {
    kind: "individual",
    source: `${HEADER}ex:i a owl:NamedIndividual ${BODY}`,
    panel: (source: string, onSaved?: (next: string) => void) => (
      <IndividualDetailPanel projectId="p1" branch="main" individualIri="http://example.org/ont#i" sourceContent={source} canEdit={!!onSaved}
        onUpdateIndividual={onSaved && (async (iri, data) => onSaved(updateIndividualInTurtle(source, iri, data)))} />
    ),
  },
];

describe.each(cases)("typed annotation on the $kind form", ({ source, panel }) => {
  it("shows the value and its datatype to a reader", () => {
    render(<TooltipProvider>{panel(source)}</TooltipProvider>);
    expect(screen.getByText("2020-01-01")).toBeTruthy();
    expect(screen.getByTitle(XSD_DATE).textContent).toBe("Datatype: date");
  });

  it("saves an edit under the same datatype", async () => {
    const onSaved = vi.fn();
    const view = render(<TooltipProvider>{panel(source, onSaved)}</TooltipProvider>);
    const input = await screen.findByDisplayValue("2020-01-01");
    fireEvent.change(input, { target: { value: "2021-12-31" } });
    fireEvent.blur(screen.getByDisplayValue("2021-12-31"));
    view.unmount();
    await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
    expect(onSaved.mock.calls[0][0]).toContain('dcterms:created "2021-12-31"^^xsd:date');
  });
});
