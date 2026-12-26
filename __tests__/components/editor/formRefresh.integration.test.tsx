import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { TooltipProvider } from "@radix-ui/react-tooltip";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PropertyDetailPanel } from "@/components/editor/PropertyDetailPanel";
import { IndividualDetailPanel } from "@/components/editor/IndividualDetailPanel";
import { updateIndividualInTurtle } from "@/lib/ontology/turtleIndividualUpdater";
import { updatePropertyInTurtle } from "@/lib/ontology/turtlePropertyUpdater";
import { useDraftStore } from "@/lib/stores/draftStore";
import { saveOpenForms } from "@/lib/editor/openForms";

// The panels, extractor, autosave hook and Turtle writers all run for real.
vi.mock("@/lib/context/ToastContext", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }) }));
vi.mock("@/lib/hooks/useIriLabels", () => ({ useIriLabels: () => ({}) }));

const HEADER = `@prefix ex: <http://example.org/ont#> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
`;
const body = (label: string, comment: string) => `;\n    rdfs:label "${label}"@en ;\n    rdfs:comment "${comment}"@en .\n`;

beforeEach(() => { localStorage.clear(); useDraftStore.setState({ drafts: {} }); });
afterEach(cleanup);

describe.each([
  {
    kind: "property",
    write: (label: string, comment: string) => `${HEADER}ex:p a owl:ObjectProperty ${body(label, comment)}`,
    panel: (source: string, onSaved: (next: string) => void) => (
      <PropertyDetailPanel projectId="p1" branch="main" propertyIri="http://example.org/ont#p" sourceContent={source} canEdit
        onUpdateProperty={async (iri, data) => onSaved(updatePropertyInTurtle(source, iri, data))} />
    ),
  },
  {
    kind: "individual",
    write: (label: string, comment: string) => `${HEADER}ex:i a owl:NamedIndividual ${body(label, comment)}`,
    panel: (source: string, onSaved: (next: string) => void) => (
      <IndividualDetailPanel projectId="p1" branch="main" individualIri="http://example.org/ont#i" sourceContent={source} canEdit
        onUpdateIndividual={async (iri, data) => onSaved(updateIndividualInTurtle(source, iri, data))} />
    ),
  },
])("an open $kind form whose entity changes elsewhere", ({ write, panel }) => {
  const mount = (source: string) => {
    const onSaved = vi.fn();
    const wrap = (next: string) => <TooltipProvider>{panel(next, onSaved)}</TooltipProvider>;
    const view = render(wrap(source));
    return { onSaved, change: (next: string) => view.rerender(wrap(next)), leave: view.unmount };
  };
  const edit = (from: string, to: string) => {
    const field = screen.getByDisplayValue(from);
    fireEvent.change(field, { target: { value: to } });
    fireEvent.blur(field);
  };

  it("shows the change and keeps it on the next save", async () => {
    const { onSaved, change, leave } = mount(write("Thing", "Old comment"));
    await screen.findByDisplayValue("Old comment");
    change(write("Thing", "New comment"));
    await screen.findByDisplayValue("New comment");

    edit("Thing", "Renamed");
    leave();
    await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
    expect(onSaved.mock.calls[0][0]).toBe(write("Renamed", "New comment"));
  });

  it("keeps an edit that is waiting to be saved, and takes in the rest", async () => {
    const { onSaved, change, leave } = mount(write("Thing", "Old comment"));
    await screen.findByDisplayValue("Old comment");
    edit("Thing", "Renamed");
    change(write("Someone else's name", "New comment"));
    await screen.findByDisplayValue("New comment");
    expect(screen.getByDisplayValue("Renamed")).toBeDefined();

    leave();
    await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
    expect(onSaved.mock.calls[0][0]).toBe(write("Renamed", "New comment"));
  });

  it("saves the change with a waiting edit before the form shows it", async () => {
    const { onSaved, change } = mount(write("Thing", "Old comment"));
    await screen.findByDisplayValue("Old comment");
    edit("Thing", "Renamed");
    // The first write after the change comes before the form renders it.
    let shown: boolean | undefined;
    const stop = useDraftStore.subscribe(({ drafts }) => {
      if (shown !== undefined) return;
      shown = screen.queryByDisplayValue("New comment") !== null;
      expect(Object.values(drafts)).toMatchObject([{ comments: [{ value: "New comment" }, {}], base: { comments: [{ value: "New comment" }, {}] } }]);
      void saveOpenForms();
    });
    change(write("Thing", "New comment"));
    stop();
    expect(shown).toBe(false);
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(onSaved.mock.calls[0][0]).toBe(write("Renamed", "New comment"));
  });

  it.each([
    ["restores and then saves an edit the browser closed on", "Thing", "Old comment"],
    ["restores such an edit without undoing what others saved since", "Someone else's name", "New comment"],
  ])("%s", async (_, label, comment) => {
    const source = write("Thing", "Old comment");
    const first = mount(source);
    await screen.findByDisplayValue("Old comment");
    edit("Thing", "Renamed");
    await waitFor(() => expect(Object.keys(useDraftStore.getState().drafts)).toHaveLength(1));
    const drafts = structuredClone(useDraftStore.getState().drafts);
    first.leave();
    await waitFor(() => expect(first.onSaved).toHaveBeenCalledOnce());
    useDraftStore.setState({ drafts }); // A closed browser never ran that save.

    const { onSaved, leave } = mount(write(label, comment));
    await screen.findByDisplayValue("Renamed");
    await screen.findByDisplayValue(comment);
    leave();
    await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
    expect(onSaved.mock.calls[0][0]).toBe(write("Renamed", comment));
  });

  it("takes in another person's note while the author edits a different one", async () => {
    const note = (name: string, value: string) => `;\n    ex:${name} "${value}"@en `;
    const file = (...notes: string[]) => write("Thing", "Comment").replace(/\.\n$/, `${notes.join("")}.\n`);
    const { onSaved, change, leave } = mount(file(note("scope", "Mine"), note("source", "Theirs")));
    await screen.findByDisplayValue("Mine");
    edit("Mine", "Mine, edited");
    change(file(note("scope", "Mine"), note("source", "Theirs, edited"), note("usage", "New")));
    await screen.findByDisplayValue("Theirs, edited");
    await screen.findByDisplayValue("New");
    leave();
    await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
    for (const text of ['ex:scope "Mine, edited"@en', 'ex:source "Theirs, edited"@en', 'ex:usage "New"@en']) {
      expect(onSaved.mock.calls[0][0]).toContain(text);
    }
  });

  it("keeps text still being typed", async () => {
    const { change } = mount(write("Thing", "Old comment"));
    fireEvent.change(await screen.findByDisplayValue("Old comment"), { target: { value: "Half a sent" } });
    change(write("Thing", "New comment"));
    await waitFor(() => expect(screen.getByDisplayValue("Half a sent")).toBeDefined());
    expect(screen.queryByDisplayValue("New comment")).toBeNull();
  });
});
